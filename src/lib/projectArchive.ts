import type { DubbingProject } from '../types/dubbing';
import { collectProjectMediaIds, loadMediaBlob, saveMediaBlob } from './audioStore.ts';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export interface ArchiveManifest {
  format: 'haraka-archive';
  version: 1;
  exportedAt: string;
  projectId: string;
  projectTitle: string;
  mimeTypes: Record<string, string>;
  includesVideo: boolean;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Minimal zero-dependency ZIP writer using STORE (method 0) so archives open
 * natively in Finder, Explorer, 7-Zip, unzip, and round-trip losslessly.
 */
export function buildZip(entries: readonly ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const size = data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // method: STORE
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date (2022-01-01)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory file header
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cv.setUint16(10, 0, true); // method: STORE
    cv.setUint16(12, 0, true); // mod time
    cv.setUint16(14, 0x5421, true); // mod date
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // local header offset
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

/**
 * Minimal zero-dependency ZIP reader supporting STORE entries created by
 * `buildZip` (or `zip -0`). Validates signatures and CRC-32 checksums.
 */
export function parseZip(bytes: Uint8Array): ZipEntry[] {
  if (bytes.length < 22) {
    throw new Error('Plik archiwum jest zbyt krótki lub uszkodzony.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate EOCD scanning backwards (max comment length = 65535)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Nie znaleziono nagłówka archiwum ZIP.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      throw new Error('Uszkodzony katalog centralny archiwum ZIP.');
    }
    const method = view.getUint16(cdOffset + 10, true);
    const expectedCrc = view.getUint32(cdOffset + 16, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);

    if (method !== 0) {
      throw new Error('Obsługiwane są tylko archiwa ZIP bez kompresji (STORE) utworzone przez Haraka Studio.');
    }
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('Uszkodzony nagłówek pliku w archiwum ZIP.');
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > bytes.length) {
      throw new Error('Archiwum ZIP jest ucięte.');
    }

    const name = textDecoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    const data = bytes.slice(dataStart, dataStart + compSize);
    if (crc32(data) !== expectedCrc) {
      throw new Error(`Błąd sumy kontrolnej CRC-32 dla pliku „${name}”.`);
    }

    entries.push({ name, data });
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

const MAX_AUTO_VIDEO_BYTES = 60 * 1024 * 1024; // 60 MB

export async function exportProjectArchive(
  project: DubbingProject,
  options: { includeVideo?: boolean } = {}
): Promise<{ blob: Blob; includedFiles: number; skippedVideo: boolean; totalBytes: number }> {
  const mediaIds = collectProjectMediaIds(project);
  const videoId = project.video?.videoId;
  const mimeTypes: Record<string, string> = {};
  const entries: ZipEntry[] = [];
  let includedFiles = 0;
  let skippedVideo = false;
  let totalBytes = 0;

  for (const id of mediaIds) {
    const blob = await loadMediaBlob(id);
    if (!blob) continue;
    if (id === videoId && options.includeVideo === false) {
      skippedVideo = true;
      continue;
    }
    if (id === videoId && options.includeVideo === undefined && blob.size > MAX_AUTO_VIDEO_BYTES) {
      skippedVideo = true;
      continue;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    entries.push({ name: `media/${id}`, data: bytes });
    mimeTypes[id] = blob.type || 'application/octet-stream';
    includedFiles += 1;
    totalBytes += bytes.length;
  }

  const manifest: ArchiveManifest = {
    format: 'haraka-archive',
    version: 1,
    exportedAt: new Date().toISOString(),
    projectId: project.id,
    projectTitle: project.title,
    mimeTypes,
    includesVideo: !skippedVideo && Boolean(videoId && mimeTypes[videoId]),
  };

  entries.unshift(
    { name: 'manifest.json', data: textEncoder.encode(JSON.stringify(manifest, null, 2)) },
    { name: 'project.json', data: textEncoder.encode(JSON.stringify(project, null, 2)) }
  );

  const zipBytes = buildZip(entries);
  return {
    blob: new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' }),
    includedFiles,
    skippedVideo,
    totalBytes: zipBytes.length,
  };
}

export async function importProjectArchive(
  file: Blob
): Promise<{ project: DubbingProject; restoredMedia: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = parseZip(bytes);
  const map = new Map(entries.map((e) => [e.name, e.data]));

  const projectBytes = map.get('project.json');
  if (!projectBytes) {
    throw new Error('W archiwum ZIP brakuje pliku project.json.');
  }

  const project = JSON.parse(textDecoder.decode(projectBytes)) as DubbingProject;
  if (!project || !project.id || !Array.isArray(project.cues) || !Array.isArray(project.characters)) {
    throw new Error('Plik project.json ma nieprawidłową strukturę projektu Haraka Studio.');
  }

  let mimeTypes: Record<string, string> = {};
  const manifestBytes = map.get('manifest.json');
  if (manifestBytes) {
    try {
      const manifest = JSON.parse(textDecoder.decode(manifestBytes)) as Partial<ArchiveManifest>;
      if (manifest.mimeTypes && typeof manifest.mimeTypes === 'object') {
        mimeTypes = manifest.mimeTypes;
      }
    } catch {
      /* ignore optional manifest error */
    }
  }

  let restoredMedia = 0;
  for (const entry of entries) {
    if (!entry.name.startsWith('media/')) continue;
    const mediaId = entry.name.slice('media/'.length);
    if (!mediaId) continue;
    const mime = mimeTypes[mediaId] ?? 'application/octet-stream';
    await saveMediaBlob(mediaId, new Blob([entry.data as unknown as BlobPart], { type: mime }));
    restoredMedia += 1;
  }

  return { project, restoredMedia };
}

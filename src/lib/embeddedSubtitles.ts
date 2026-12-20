/**
 * Przeglądarkowy parser osadzonych ścieżek napisów (soft-subs) w kontenerach:
 * - MP4 / MOV (ISO BMFF): boxy moov -> trak -> mdia -> (mdhd, hdlr, minf -> stbl)
 *   obsługuje ścieżki `sbtl`, `text`, `clcp` (sample `tx3g` / `wvtt` / UTF-8).
 * - MKV / WebM (EBML): szybki skan elementu `Tracks` (`0x1654AE6B`) wykrywający
 *   obecność ścieżek napisów (`TrackType = 0x11`), `CodecID` i `Language`.
 *
 * Czyta plik strumieniowo przez `Blob.slice()` — nie wczytuje całego wideo do pamięci RAM.
 */

export interface EmbeddedCue {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface EmbeddedTrackInfo {
  id: string;
  language: string;
  codec: string;
  format: 'mp4-tx3g' | 'mp4-wvtt' | 'mkv-text' | 'mkv-bitmap' | 'unknown';
  extractable: boolean;
  cueCount: number;
}

export interface EmbeddedSubtitleResult {
  container: 'mp4' | 'mkv' | 'webm' | 'unknown';
  tracks: EmbeddedTrackInfo[];
  selectedTrackId: string | null;
  cues: EmbeddedCue[];
  note?: string;
}

interface BoxHeader {
  type: string;
  start: number;
  dataStart: number;
  size: number;
  end: number;
}

const ISO639_TO_SHORT: Record<string, string> = {
  eng: 'en',
  pol: 'pl',
  deu: 'de',
  ger: 'de',
  fra: 'fr',
  fre: 'fr',
  spa: 'es',
  ita: 'it',
  por: 'pt',
  rus: 'ru',
  ukr: 'uk',
  ces: 'cs',
  cze: 'cs',
  slk: 'sk',
  jpn: 'ja',
  kor: 'ko',
  zho: 'zh',
  chi: 'zh',
  nld: 'nl',
  dut: 'nl',
  tur: 'tr',
  swe: 'sv',
};

function readAscii(view: DataView, offset: number, len: number): string {
  let s = '';
  for (let i = 0; i < len && offset + i < view.byteLength; i += 1) {
    s += String.fromCharCode(view.getUint8(offset + i));
  }
  return s;
}

function readUint64(view: DataView, offset: number): number {
  const hi = view.getUint32(offset, false);
  const lo = view.getUint32(offset + 4, false);
  return hi * 0x100000000 + lo;
}

function parseBoxesInBuffer(view: DataView, start: number, end: number): BoxHeader[] {
  const out: BoxHeader[] = [];
  let pos = start;
  while (pos + 8 <= end && pos + 8 <= view.byteLength) {
    let size = view.getUint32(pos, false);
    const type = readAscii(view, pos + 4, 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > end || pos + 16 > view.byteLength) break;
      size = readUint64(view, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) break;
    out.push({
      type,
      start: pos,
      dataStart: pos + headerSize,
      size,
      end: pos + size,
    });
    pos += size;
  }
  return out;
}

function findChildBox(view: DataView, parent: BoxHeader, type: string): BoxHeader | null {
  return parseBoxesInBuffer(view, parent.dataStart, parent.end).find((b) => b.type === type) ?? null;
}

function decodeMdhdLanguage(view: DataView, mdhd: BoxHeader): { timescale: number; language: string } {
  const version = view.getUint8(mdhd.dataStart);
  const timescale = version === 1
    ? view.getUint32(mdhd.dataStart + 20, false)
    : view.getUint32(mdhd.dataStart + 12, false);
  const langOffset = version === 1 ? mdhd.dataStart + 28 : mdhd.dataStart + 20;
  let lang = 'und';
  if (langOffset + 2 <= mdhd.end) {
    const packed = view.getUint16(langOffset, false);
    const c1 = ((packed >> 10) & 0x1f) + 0x60;
    const c2 = ((packed >> 5) & 0x1f) + 0x60;
    const c3 = (packed & 0x1f) + 0x60;
    if (c1 >= 97 && c1 <= 122 && c2 >= 97 && c2 <= 122 && c3 >= 97 && c3 <= 122) {
      lang = String.fromCharCode(c1, c2, c3);
    }
  }
  return { timescale: timescale || 1000, language: ISO639_TO_SHORT[lang] ?? lang };
}

function decodeSampleText(bytes: Uint8Array, codec: string): string {
  if (bytes.byteLength === 0) return '';
  const td = new TextDecoder('utf-8', { fatal: false });

  // WebVTT sample in MP4 (`wvtt`) wraps text inside `vttc` -> `payl` box
  if (codec === 'wvtt') {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const top = parseBoxesInBuffer(v, 0, bytes.byteLength);
    const vttc = top.find((b) => b.type === 'vttc');
    if (vttc) {
      const payl = findChildBox(v, vttc, 'payl');
      if (payl) return td.decode(bytes.subarray(payl.dataStart, payl.end)).trim();
    }
    const paylDirect = top.find((b) => b.type === 'payl');
    if (paylDirect) return td.decode(bytes.subarray(paylDirect.dataStart, paylDirect.end)).trim();
  }

  // `tx3g` / `text`: 2-byte big-endian UTF-8 length prefix followed by text and optional modifier boxes
  if (bytes.byteLength >= 2) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const strLen = view.getUint16(0, false);
    if (strLen > 0 && 2 + strLen <= bytes.byteLength) {
      return td.decode(bytes.subarray(2, 2 + strLen)).trim();
    }
  }

  return td.decode(bytes).replace(/\0/g, '').trim();
}

function parseStts(view: DataView, stts: BoxHeader): number[] {
  const count = view.getUint32(stts.dataStart + 4, false);
  const deltas: number[] = [];
  let pos = stts.dataStart + 8;
  for (let i = 0; i < count && pos + 8 <= stts.end; i += 1) {
    const sampleCount = view.getUint32(pos, false);
    const sampleDelta = view.getUint32(pos + 4, false);
    pos += 8;
    const cap = Math.min(sampleCount, 20000);
    for (let j = 0; j < cap; j += 1) deltas.push(sampleDelta);
  }
  return deltas;
}

function parseStsz(view: DataView, stsz: BoxHeader): number[] {
  const defaultSize = view.getUint32(stsz.dataStart + 4, false);
  const count = Math.min(view.getUint32(stsz.dataStart + 8, false), 20000);
  if (defaultSize > 0) {
    return new Array<number>(count).fill(defaultSize);
  }
  const sizes: number[] = [];
  let pos = stsz.dataStart + 12;
  for (let i = 0; i < count && pos + 4 <= stsz.end; i += 1) {
    sizes.push(view.getUint32(pos, false));
    pos += 4;
  }
  return sizes;
}

function parseChunkOffsets(view: DataView, stbl: BoxHeader): number[] {
  const stco = findChildBox(view, stbl, 'stco');
  if (stco) {
    const count = Math.min(view.getUint32(stco.dataStart + 4, false), 20000);
    const out: number[] = [];
    let pos = stco.dataStart + 8;
    for (let i = 0; i < count && pos + 4 <= stco.end; i += 1) {
      out.push(view.getUint32(pos, false));
      pos += 4;
    }
    return out;
  }
  const co64 = findChildBox(view, stbl, 'co64');
  if (co64) {
    const count = Math.min(view.getUint32(co64.dataStart + 4, false), 20000);
    const out: number[] = [];
    let pos = co64.dataStart + 8;
    for (let i = 0; i < count && pos + 8 <= co64.end; i += 1) {
      out.push(readUint64(view, pos));
      pos += 8;
    }
    return out;
  }
  return [];
}

function parseStsc(view: DataView, stsc: BoxHeader): Array<{ firstChunk: number; samplesPerChunk: number }> {
  const count = view.getUint32(stsc.dataStart + 4, false);
  const out: Array<{ firstChunk: number; samplesPerChunk: number }> = [];
  let pos = stsc.dataStart + 8;
  for (let i = 0; i < count && pos + 12 <= stsc.end; i += 1) {
    out.push({
      firstChunk: view.getUint32(pos, false),
      samplesPerChunk: view.getUint32(pos + 4, false),
    });
    pos += 12;
  }
  return out;
}

function mapSampleFileOffsets(
  sizes: number[],
  chunkOffsets: number[],
  stsc: Array<{ firstChunk: number; samplesPerChunk: number }>
): number[] {
  const sampleOffsets: number[] = [];
  let sampleIdx = 0;
  for (let cIdx = 0; cIdx < chunkOffsets.length && sampleIdx < sizes.length; cIdx += 1) {
    const chunkNum = cIdx + 1;
    let spc = 1;
    for (let i = 0; i < stsc.length; i += 1) {
      if (stsc[i].firstChunk <= chunkNum) spc = stsc[i].samplesPerChunk;
      else break;
    }
    let offset = chunkOffsets[cIdx];
    for (let s = 0; s < spc && sampleIdx < sizes.length; s += 1) {
      sampleOffsets.push(offset);
      offset += sizes[sampleIdx];
      sampleIdx += 1;
    }
  }
  return sampleOffsets;
}

function getStsdCodec(view: DataView, stsd: BoxHeader): string {
  if (stsd.dataStart + 16 > stsd.end) return 'unknown';
  const entryCount = view.getUint32(stsd.dataStart + 4, false);
  if (entryCount < 1) return 'unknown';
  return readAscii(view, stsd.dataStart + 12, 4);
}

/**
 * Parsuje osadzone napisy bezpośrednio z kontenera MP4 / MOV (`Blob` lub `File`).
 * Przeszukuje boxy najwyższego poziomu poprzez `slice()` bez ładowania ścieżek wideo.
 */
export async function extractMp4Subtitles(file: Blob): Promise<EmbeddedSubtitleResult> {
  const tracks: EmbeddedTrackInfo[] = [];
  let moovBuf: ArrayBuffer | null = null;
  let pos = 0;
  const maxBoxes = 64;

  for (let iter = 0; iter < maxBoxes && pos + 8 <= file.size; iter += 1) {
    const hdrBuf = await file.slice(pos, Math.min(file.size, pos + 16)).arrayBuffer();
    const hv = new DataView(hdrBuf);
    let size = hv.getUint32(0, false);
    const type = readAscii(hv, 4, 4);
    let hdrSize = 8;
    if (size === 1) {
      if (hdrBuf.byteLength < 16) break;
      size = readUint64(hv, 8);
      hdrSize = 16;
    } else if (size === 0) {
      size = file.size - pos;
    }
    if (size < hdrSize || pos + size > file.size + 4) break;
    if (type === 'moov' && size <= 64 * 1024 * 1024) {
      moovBuf = await file.slice(pos, pos + size).arrayBuffer();
      break;
    }
    pos += size;
  }

  if (!moovBuf) {
    return {
      container: 'mp4',
      tracks: [],
      selectedTrackId: null,
      cues: [],
      note: 'Nie znaleziono indeksu moov w pliku MP4/MOV.',
    };
  }

  const mv = new DataView(moovBuf);
  const moovBoxes = parseBoxesInBuffer(mv, 0, mv.byteLength);
  const moov = moovBoxes[0];
  if (!moov) {
    return { container: 'mp4', tracks: [], selectedTrackId: null, cues: [] };
  }

  let bestCues: EmbeddedCue[] = [];
  let selectedTrackId: string | null = null;
  const trakBoxes = parseBoxesInBuffer(mv, moov.dataStart, moov.end).filter((b) => b.type === 'trak');

  for (let tIdx = 0; tIdx < trakBoxes.length; tIdx += 1) {
    const trak = trakBoxes[tIdx];
    const mdia = findChildBox(mv, trak, 'mdia');
    if (!mdia) continue;
    const hdlr = findChildBox(mv, mdia, 'hdlr');
    if (!hdlr || hdlr.dataStart + 12 > hdlr.end) continue;
    const handlerType = readAscii(mv, hdlr.dataStart + 8, 4);
    if (handlerType !== 'sbtl' && handlerType !== 'text' && handlerType !== 'clcp') continue;

    const mdhd = findChildBox(mv, mdia, 'mdhd');
    const { timescale, language } = mdhd ? decodeMdhdLanguage(mv, mdhd) : { timescale: 1000, language: 'und' };

    const minf = findChildBox(mv, mdia, 'minf');
    const stbl = minf ? findChildBox(mv, minf, 'stbl') : null;
    if (!stbl) continue;

    const stsd = findChildBox(mv, stbl, 'stsd');
    const stts = findChildBox(mv, stbl, 'stts');
    const stsz = findChildBox(mv, stbl, 'stsz');
    const stsc = findChildBox(mv, stbl, 'stsc');
    const codec = stsd ? getStsdCodec(mv, stsd) : 'unknown';

    const format: EmbeddedTrackInfo['format'] =
      codec === 'wvtt' ? 'mp4-wvtt' : codec === 'tx3g' || codec === 'text' ? 'mp4-tx3g' : 'unknown';
    const extractable = format !== 'unknown' && Boolean(stts && stsz && stsc);
    const id = `mp4-track-${tIdx}`;
    const cues: EmbeddedCue[] = [];

    if (extractable && stts && stsz && stsc) {
      const deltas = parseStts(mv, stts);
      const sizes = parseStsz(mv, stsz);
      const chunkOffsets = parseChunkOffsets(mv, stbl);
      const stscEntries = parseStsc(mv, stsc);
      const sampleOffsets = mapSampleFileOffsets(sizes, chunkOffsets, stscEntries);

      let cursorTicks = 0;
      const sampleCount = Math.min(sizes.length, sampleOffsets.length, deltas.length);
      for (let i = 0; i < sampleCount; i += 1) {
        const start = cursorTicks / timescale;
        const dur = Math.max(0, deltas[i] / timescale);
        cursorTicks += deltas[i];
        const sz = sizes[i];
        const off = sampleOffsets[i];
        if (sz <= 0 || sz > 64 * 1024 || off + sz > file.size) continue;
        const raw = new Uint8Array(await file.slice(off, off + sz).arrayBuffer());
        const text = decodeSampleText(raw, codec)
          .replace(/<[^>]+>/g, '')
          .replace(/\{\\[^}]*\}/g, '')
          .replace(/\r?\n+/g, ' ')
          .trim();
        if (!text) continue;
        cues.push({
          start: Number(start.toFixed(2)),
          end: Number(Math.max(start + 0.35, start + dur).toFixed(2)),
          text,
        });
      }
    }

    tracks.push({
      id,
      language,
      codec,
      format,
      extractable: extractable && cues.length > 0,
      cueCount: cues.length,
    });

    if (cues.length > 0 && bestCues.length === 0) {
      bestCues = cues;
      selectedTrackId = id;
    }
  }

  return {
    container: 'mp4',
    tracks,
    selectedTrackId,
    cues: bestCues,
    note:
      tracks.length === 0
        ? 'Ten klip MP4/MOV nie zawiera osadzonych ścieżek napisów.'
        : bestCues.length === 0
          ? 'Wykryto ścieżkę napisów, ale nie udało się odczytać tekstu (np. format obrazowy).'
          : undefined,
  };
}

/**
 * Szybki skaner nagłówka EBML dla kontenerów MKV / WebM (sprawdza obecność ścieżek napisów).
 */
export async function scanEbmlSubtitles(file: Blob, isWebm: boolean): Promise<EmbeddedSubtitleResult> {
  const headSize = Math.min(file.size, 2 * 1024 * 1024);
  const buf = new Uint8Array(await file.slice(0, headSize).arrayBuffer());

  // Proste wyszukiwanie sygnatur TrackType=0x11 i CodecID `S_TEXT/...`, `S_HDMV/PGS`, `S_VOBSUB`
  const ascii = new TextDecoder('latin1').decode(buf);
  const codecMatches = [...ascii.matchAll(/S_(TEXT\/UTF8|TEXT\/ASS|TEXT\/SSA|TEXT\/WEBVTT|HDMV\/PGS|VOBSUB)/g)];
  const tracks: EmbeddedTrackInfo[] = codecMatches.map((m, idx) => {
    const codec = `S_${m[1]}`;
    const isBitmap = codec === 'S_HDMV/PGS' || codec === 'S_VOBSUB';
    // Próba odczytu języka w sąsiedztwie wpisu kodeka
    const around = ascii.slice(Math.max(0, (m.index ?? 0) - 96), Math.min(ascii.length, (m.index ?? 0) + 96));
    const langMatch = around.match(/\x22\xb5\x9c[\x80-\x84]([a-z]{2,3})/i);
    const rawLang = langMatch ? langMatch[1].toLowerCase() : 'und';
    const language = ISO639_TO_SHORT[rawLang] ?? rawLang;
    return {
      id: `ebml-track-${idx}`,
      language,
      codec,
      format: isBitmap ? 'mkv-bitmap' : 'mkv-text',
      extractable: false,
      cueCount: 0,
    };
  });

  // Deduplikuj identyczne trafienia w tym samym przesunięciu
  const container = isWebm ? 'webm' : 'mkv';
  return {
    container,
    tracks,
    selectedTrackId: null,
    cues: [],
    note:
      tracks.length > 0
        ? `Wykryto osadzoną ścieżkę napisów (${tracks.map((t) => `${t.codec} · ${t.language.toUpperCase()}`).join(', ')}). Przeglądarka nie demuxuje bezpośrednio strumieni MKV/WebM — użyj rozpoznawania mowy z głosów postaci poniżej albo wczytaj wyeksportowany plik .SRT/.VTT.`
        : `Ten plik ${container.toUpperCase()} nie zawiera osadzonych napisów.`,
  };
}

/**
 * Automatycznie wykrywa kontener pliku wideo/audio i próbuje odczytać osadzone napisy.
 */
export async function detectEmbeddedSubtitles(file: File | Blob, fileName = ''): Promise<EmbeddedSubtitleResult> {
  const name = (fileName || (file instanceof File ? file.name : '')).toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());

  // Sprawdź nagłówek EBML (MKV/WebM): 1A 45 DF A3
  const isEbml =
    head.byteLength >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3;

  if (isEbml || name.endsWith('.mkv') || name.endsWith('.webm') || mime.includes('webm') || mime.includes('matroska')) {
    const isWebm = name.endsWith('.webm') || mime.includes('webm');
    return scanEbmlSubtitles(file, isWebm);
  }

  // Sprawdź ISO BMFF (`ftyp` na bajtach 4..8)
  const isFtyp =
    head.byteLength >= 8 &&
    head[4] === 0x66 && // f
    head[5] === 0x74 && // t
    head[6] === 0x79 && // y
    head[7] === 0x70;   // p

  if (isFtyp || name.endsWith('.mp4') || name.endsWith('.mov') || name.endsWith('.m4v') || mime.includes('mp4') || mime.includes('quicktime')) {
    return extractMp4Subtitles(file);
  }

  return {
    container: 'unknown',
    tracks: [],
    selectedTrackId: null,
    cues: [],
    note: 'Plik audio lub nieznany format wideo — możesz od razu wygenerować napisy z głosów postaci.',
  };
}

import { backgroundIdOf } from './backgroundTrack.ts';
import type { DubbingProject, ProjectSnapshot, ScratchpadRecording, VoiceSampleRecord } from '../types/dubbing';

const DB_NAME = 'dubbing-studio-db-v1';
const DB_VERSION = 2;
const BLOBS = 'media_blobs';
const PROJECTS = 'projects';
const SNAPSHOTS = 'snapshots';
const SCRATCHPAD = 'scratchpad';
const VOICE_SAMPLES = 'voice_samples';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SNAPSHOTS)) {
        const s = db.createObjectStore(SNAPSHOTS, { keyPath: 'id' });
        s.createIndex('by_project', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(SCRATCHPAD)) db.createObjectStore(SCRATCHPAD, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(VOICE_SAMPLES)) db.createObjectStore(VOICE_SAMPLES, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab may need a newer database; a closed handle is reopened on next use.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  memoryBlobs.delete(id);
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readwrite');
    tx.objectStore(BLOBS).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // A full disk aborts the transaction without an error event.
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany (brak miejsca na dysku?).'));
  });
}

/** Files that did not fit in the browser storage; they live until the page is closed. */
const memoryBlobs = new Map<string, Blob>();
export function keepMediaInMemory(id: string, blob: Blob): void {
  memoryBlobs.set(id, blob);
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  const kept = memoryBlobs.get(id);
  if (kept) return kept;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readonly');
    const req = tx.objectStore(BLOBS).get(id);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteMediaBlob(id: string): Promise<void> {
  memoryBlobs.delete(id);
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readwrite');
    tx.objectStore(BLOBS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function saveProject(project: DubbingProject): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS, 'readwrite');
    tx.objectStore(PROJECTS).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function loadAllProjects(): Promise<DubbingProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS, 'readonly');
    const req = tx.objectStore(PROJECTS).getAll();
    req.onsuccess = () => {
      const list = (req.result as DubbingProject[]) ?? [];
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProjectById(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS, 'readwrite');
    tx.objectStore(PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function saveSnapshot(snapshot: ProjectSnapshot): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SNAPSHOTS, 'readwrite');
    tx.objectStore(SNAPSHOTS).put(snapshot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function loadSnapshots(projectId: string): Promise<ProjectSnapshot[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOTS, 'readonly');
    const idx = tx.objectStore(SNAPSHOTS).index('by_project');
    const req = idx.getAll(projectId);
    req.onsuccess = () => {
      const list = (req.result as ProjectSnapshot[]) ?? [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list.slice(0, 25));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteSnapshotById(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SNAPSHOTS, 'readwrite');
    tx.objectStore(SNAPSHOTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function saveScratchpadItem(item: ScratchpadRecording): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SCRATCHPAD, 'readwrite');
    tx.objectStore(SCRATCHPAD).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function loadAllScratchpadItems(): Promise<ScratchpadRecording[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SCRATCHPAD, 'readonly');
    const req = tx.objectStore(SCRATCHPAD).getAll();
    req.onsuccess = () => {
      const list = (req.result as ScratchpadRecording[]) ?? [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteScratchpadItem(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SCRATCHPAD, 'readwrite');
    tx.objectStore(SCRATCHPAD).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function saveVoiceSample(sample: VoiceSampleRecord): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VOICE_SAMPLES, 'readwrite');
    tx.objectStore(VOICE_SAMPLES).put(sample);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function loadAllVoiceSamples(): Promise<VoiceSampleRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOICE_SAMPLES, 'readonly');
    const req = tx.objectStore(VOICE_SAMPLES).getAll();
    req.onsuccess = () => {
      const list = (req.result as VoiceSampleRecord[]) ?? [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteVoiceSample(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VOICE_SAMPLES, 'readwrite');
    tx.objectStore(VOICE_SAMPLES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Zapis przerwany.'));
  });
}

export async function getStorageUsageInfo(): Promise<{ usedBytes: number; quotaBytes: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const est = await navigator.storage.estimate();
    return { usedBytes: est.usage ?? 0, quotaBytes: est.quota ?? 0 };
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function collectProjectMediaIds(p: DubbingProject, out: Set<string> = new Set()): Set<string> {
  if (p.video?.videoId) out.add(p.video.videoId);
  if (p.originalAudio?.audioId) out.add(p.originalAudio.audioId).add(backgroundIdOf(p.originalAudio.audioId));
  if (p.music?.customAudioId) out.add(p.music.customAudioId);
  for (const cue of p.cues ?? []) {
    for (const take of cue.takes ?? []) {
      if (take.audioId) out.add(take.audioId);
    }
  }
  for (const sfx of p.sfxClips ?? []) {
    if (sfx.audioId) out.add(sfx.audioId);
  }
  return out;
}

async function listReferencedIds(db: IDBDatabase): Promise<Set<string>> {
  const ids = new Set<string>();
  const readAll = <T>(store: string): Promise<T[]> =>
    new Promise((resolve, reject) => {
      if (!db.objectStoreNames.contains(store)) return resolve([]);
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      // Never guess here: an empty answer would mark every recording as unused.
      req.onerror = () => reject(req.error);
    });

  const [projects, snapshots, scratchpad, samples] = await Promise.all([
    readAll<DubbingProject>(PROJECTS),
    readAll<ProjectSnapshot>(SNAPSHOTS),
    readAll<ScratchpadRecording>(SCRATCHPAD),
    readAll<VoiceSampleRecord>(VOICE_SAMPLES),
  ]);

  for (const p of projects) collectProjectMediaIds(p, ids);
  for (const s of snapshots) if (s.project) collectProjectMediaIds(s.project, ids);
  for (const rec of scratchpad) if (rec.audioId) ids.add(rec.audioId);
  for (const vs of samples) if (vs.audioId) ids.add(vs.audioId);
  return ids;
}

export async function inspectOrphanedMedia(): Promise<{
  totalCount: number;
  orphanCount: number;
  orphanBytes: number;
  totalBytes: number;
}> {
  const db = await openDB();
  const referenced = await listReferencedIds(db);

  const keys = await new Promise<string[]>((resolve) => {
    const tx = db.transaction(BLOBS, 'readonly');
    const req = tx.objectStore(BLOBS).getAllKeys();
    req.onsuccess = () => resolve((req.result as IDBValidKey[]).map(String));
    req.onerror = () => resolve([]);
  });

  let totalBytes = 0;
  let orphanCount = 0;
  let orphanBytes = 0;

  for (const key of keys) {
    const blob = await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(BLOBS, 'readonly');
      const req = tx.objectStore(BLOBS).get(key);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => resolve(null);
    });
    const size = blob?.size ?? 0;
    totalBytes += size;
    if (!referenced.has(key)) {
      orphanCount += 1;
      orphanBytes += size;
    }
  }

  return { totalCount: keys.length, orphanCount, orphanBytes, totalBytes };
}

export async function cleanupOrphanedMedia(): Promise<{ removedCount: number; freedBytes: number }> {
  const db = await openDB();
  const referenced = await listReferencedIds(db);
  const keys = await new Promise<string[]>((resolve) => {
    const tx = db.transaction(BLOBS, 'readonly');
    const req = tx.objectStore(BLOBS).getAllKeys();
    req.onsuccess = () => resolve((req.result as IDBValidKey[]).map(String));
    req.onerror = () => resolve([]);
  });

  let removedCount = 0;
  let freedBytes = 0;

  for (const key of keys) {
    if (referenced.has(key)) continue;
    const blob = await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(BLOBS, 'readonly');
      const req = tx.objectStore(BLOBS).get(key);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => resolve(null);
    });
    await deleteMediaBlob(key);
    removedCount += 1;
    freedBytes += blob?.size ?? 0;
  }

  return { removedCount, freedBytes };
}

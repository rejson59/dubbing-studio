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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readwrite');
    tx.objectStore(BLOBS).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readonly');
    const req = tx.objectStore(BLOBS).get(id);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteMediaBlob(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOBS, 'readwrite');
    tx.objectStore(BLOBS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveProject(project: DubbingProject): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS, 'readwrite');
    tx.objectStore(PROJECTS).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
  });
}

export async function saveSnapshot(snapshot: ProjectSnapshot): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SNAPSHOTS, 'readwrite');
    tx.objectStore(SNAPSHOTS).put(snapshot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
  });
}

export async function saveScratchpadItem(item: ScratchpadRecording): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SCRATCHPAD, 'readwrite');
    tx.objectStore(SCRATCHPAD).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
  });
}

export async function saveVoiceSample(sample: VoiceSampleRecord): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VOICE_SAMPLES, 'readwrite');
    tx.objectStore(VOICE_SAMPLES).put(sample);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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

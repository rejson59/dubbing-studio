/** The file function takes at most 25 MB at once, so bigger films travel in parts and are put together again. */
export const PART_BYTES = 20 * 1024 * 1024;
/** Bigger files stay on the computer that added them: the storage is shared by everything the crew keeps. */
export const MAX_ROOM_FILE_BYTES = 300 * 1024 * 1024;
export const MAX_ROOM_FILE_MB = MAX_ROOM_FILE_BYTES / 1024 / 1024;

/** What to tell the actor when a film is too big to send to the room. */
export function localOnlyFilmNotice(
  fileName: string,
  youtubeLabel?: string | null
): { text: string; tone: 'info' | 'warn' } {
  if (youtubeLabel) {
    return {
      tone: 'info',
      text: `Wgrano ${fileName}. Pełna jakość zostaje u Ciebie (plik ma ponad ${MAX_ROOM_FILE_MB} MB). Ekipa zobaczy „${youtubeLabel}” z YouTube — możesz normalnie dubbingować.`,
    };
  }
  return {
    tone: 'warn',
    text: `Wgrano ${fileName}. Plik ma ponad ${MAX_ROOM_FILE_MB} MB, więc zostaje na tym komputerze — możesz na nim pracować. Żeby ekipa widziała obraz, wgraj lżejszą kopię (720p/1080p) albo ten sam odcinek z YouTube.`,
  };
}

const PART = /^(.+)\.part-(\d+)-of-(\d+)$/;

const partId = (id: string, index: number, count: number) => `${id}.part-${index + 1}-of-${count}`;

/** One entry for a small file, several for a big one. */
export function partsForUpload(id: string, blob: Blob, partBytes = PART_BYTES): Array<{ id: string; blob: Blob }> {
  if (blob.size <= partBytes) return [{ id, blob }];
  const count = Math.ceil(blob.size / partBytes);
  return Array.from({ length: count }, (_, i) => ({ id: partId(id, i, count), blob: blob.slice(i * partBytes, (i + 1) * partBytes, blob.type) }));
}

/** Ids of all parts of a file in the right order, or null when the room has none or only some of them. */
export function partsInRoom(id: string, roomIds: Iterable<string>): string[] | null {
  const have = new Set(roomIds);
  for (const other of have) {
    const m = PART.exec(other);
    if (m?.[1] !== id) continue;
    const all = Array.from({ length: Number(m[3]) }, (_, i) => partId(id, i, Number(m[3])));
    if (all.every((p) => have.has(p))) return all;
  }
  return null;
}

/** Shows a file sent in parts as one item. A file with missing parts is left out, so it gets sent again. */
export function joinParts<T extends { id: string; size_bytes: number }>(items: readonly T[]): T[] {
  const byId = new Map(items.map((m) => [m.id, m]));
  const out: T[] = [];
  const done = new Set<string>();
  for (const item of items) {
    const id = PART.exec(item.id)?.[1];
    if (!id) out.push(item);
    else if (!done.has(id)) {
      done.add(id);
      const parts = partsInRoom(id, byId.keys());
      if (parts && !byId.has(id)) out.push({ ...item, id, size_bytes: parts.reduce((sum, p) => sum + (byId.get(p)?.size_bytes ?? 0), 0) });
    }
  }
  return out;
}

/**
 * True when the copy on this device holds another file than the room keeps under this id. Browsers used to
 * save one file under many ids. A film may be bigger here, because the crew can get its light copy.
 */
export function isWrongCopy(localSize: number, id: string, room: ReadonlyArray<{ id: string; kind: string; size_bytes: number }>): boolean {
  const own = room.find((m) => m.id === id);
  if (!own || own.size_bytes === localSize) return false;
  return own.kind !== 'original' || localSize < own.size_bytes || room.some((m) => m.id !== id && m.size_bytes === localSize);
}

/** The room keeps films without their type, and phones refuse to play such a file. */
export function asFilm(blob: Blob): Blob {
  return blob.type.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
}

/** Runs `work` for every item, at most `limit` at a time, starting in the given order. */
export async function eachLimited<T>(items: readonly T[], limit: number, work: (item: T) => Promise<unknown>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    while (queue.length > 0) await work(queue.shift()!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

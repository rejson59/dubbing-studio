import type { DubbingProject } from '../types/dubbing.ts';
import { isUntouchedProject } from './projectChanges.ts';

const KEY = 'haraka_room_project_ids_v1';
/** Older projects may be leftovers the crew has deleted; those are sent only with "Udostępnij ekipie". */
const SHARED_SINCE = Date.UTC(2026, 11, 23);

function read(roomId: string): Set<string> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string[]>;
    return new Set(all[roomId] ?? []);
  } catch {
    return new Set();
  }
}

export function rememberRoomProjects(roomId: string, ids: readonly string[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string[]>;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [roomId]: [...new Set([...(all[roomId] ?? []), ...ids])].slice(-500) }));
  } catch {
    /* storage full or blocked */
  }
}

/** Projects the crew has never had. One that was in the room and is gone was deleted on purpose. */
export function selectUnshared(stored: readonly DubbingProject[], roomIds: Iterable<string>, seen: ReadonlySet<string>): DubbingProject[] {
  const inRoom = new Set(roomIds);
  return stored.filter((p) => !inRoom.has(p.id) && !seen.has(p.id) && (p.createdAt || 0) >= SHARED_SINCE && !isUntouchedProject(p));
}

export function missingInRoom(roomId: string, stored: readonly DubbingProject[], roomIds: readonly string[]): DubbingProject[] {
  rememberRoomProjects(roomId, roomIds);
  return selectUnshared(stored, roomIds, read(roomId));
}

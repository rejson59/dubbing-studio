import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { CollabSession, DubbingProject } from '../types/dubbing';
import {
  fetchRoomProjectForSync,
  mergeIncomingCloudProject,
  saveCollabRoomProject,
  saveRoomProjectToLibrary,
  type RoomChannelHandle,
} from '../lib/collabClient';
import { buildProjectPatch, isUntouchedProject } from '../lib/projectChanges';
import { RoomSyncQueue, type RoomSyncStatus } from '../lib/roomSyncQueue';

const UNSYNCED_KEY = 'haraka_unsynced_projects_v1';

function readUnsynced(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(UNSYNCED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeUnsynced(ids: Set<string>): void {
  try {
    if (ids.size > 0) localStorage.setItem(UNSYNCED_KEY, JSON.stringify([...ids]));
    else localStorage.removeItem(UNSYNCED_KEY);
  } catch {
    /* storage full or blocked */
  }
}

interface Options {
  session: CollabSession | null;
  /** Local projects are loaded and the room token has been accepted. */
  ready: boolean;
  project: DubbingProject;
  projectRef: MutableRefObject<DubbingProject>;
  sessionRef: MutableRefObject<CollabSession | null>;
  channelRef: MutableRefObject<RoomChannelHandle | null>;
  setProject: (next: DubbingProject) => void;
  onRemoteMerged: () => void;
}

/**
 * Keeps the open project in sync with its own entry in the room library.
 * Each episode is synced separately, so two people can work on different episodes at once.
 */
export function useRoomProjectSync(options: Options) {
  const { session, ready, project, projectRef, sessionRef, channelRef, setProject, onRemoteMerged } = options;
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const queueRef = useRef<RoomSyncQueue | null>(null);
  /** Newest `updatedAt` per project that did not come from an edit on this device. */
  const baselineRef = useRef(new Map<string, number>());
  const lastBroadcastRef = useRef(new Map<string, number>());
  const broadcastTimerRef = useRef<number | null>(null);
  const roomHeadIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ setProject, onRemoteMerged });
  callbacksRef.current = { setProject, onRemoteMerged };

  /** Merge a copy from the room. Ignored when it belongs to a different project. */
  const receiveRemote = useCallback(
    (remote: DubbingProject): boolean => {
      const local = projectRef.current;
      if (!remote || remote.id !== local.id) return false;
      const hasUnqueuedEdit = (local.updatedAt || 0) > (baselineRef.current.get(local.id) ?? Infinity);
      const merged = mergeIncomingCloudProject(local, remote);
      // An edit made just before this message arrived must still be sent.
      if (hasUnqueuedEdit) queueRef.current?.enqueue(merged);
      baselineRef.current.set(merged.id, Math.max(baselineRef.current.get(merged.id) ?? 0, merged.updatedAt || 0));
      callbacksRef.current.setProject(merged);
      callbacksRef.current.onRemoteMerged();
      return true;
    },
    [projectRef]
  );

  useEffect(() => {
    if (!ready || !session) {
      setSyncStatus('idle');
      return;
    }
    const queue = new RoomSyncQueue({
      load: (id) => fetchRoomProjectForSync(session, id),
      save: async (candidate, expected) => {
        const res = await saveRoomProjectToLibrary(session, candidate, expected);
        if (res.ok) {
          // The room "head" is what newcomers open. Only its own episode or the director may move it.
          const isHead = roomHeadIdRef.current === null || roomHeadIdRef.current === candidate.id;
          if (isHead || sessionRef.current?.isDirector) {
            roomHeadIdRef.current = candidate.id;
            void saveCollabRoomProject(session.roomId, session.token, candidate, null, session.nickname).catch(() => {});
          }
        }
        return res;
      },
      merge: mergeIncomingCloudProject,
      onRemote: receiveRemote,
      onStatus: (status, error) => {
        setSyncStatus(status);
        setSyncError(status === 'error' ? (error ?? 'Błąd synchronizacji') : null);
      },
      onPendingChange: (ids) => {
        const pending = new Set(ids);
        const stored = readUnsynced();
        // Keep ids of projects that are not open now; they are retried when opened again.
        for (const id of baselineRef.current.keys()) if (!pending.has(id)) stored.delete(id);
        for (const id of pending) stored.add(id);
        writeUnsynced(stored);
      },
    });
    queueRef.current = queue;

    const retryNow = () => void queue.flush();
    const warnBeforeLeaving = (e: BeforeUnloadEvent) => {
      if (!queue.hasPending()) return;
      void queue.flush();
      e.preventDefault();
    };
    window.addEventListener('online', retryNow);
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => {
      window.removeEventListener('online', retryNow);
      window.removeEventListener('beforeunload', warnBeforeLeaving);
      queue.stop();
      queueRef.current = null;
    };
  }, [ready, session?.roomId, session?.token, receiveRemote, sessionRef]);

  // On opening a project: pull its cloud copy, then push edits that never reached the room.
  useEffect(() => {
    const queue = queueRef.current;
    if (!ready || !session || !queue) return;
    let alive = true;
    const openedId = project.id;
    baselineRef.current.set(openedId, projectRef.current.updatedAt || 0);
    lastBroadcastRef.current.set(openedId, projectRef.current.updatedAt || 0);
    const hadUnsynced = readUnsynced().has(openedId);
    fetchRoomProjectForSync(session, openedId)
      .then((cloud) => {
        if (!alive || projectRef.current.id !== openedId) return;
        const localTs = projectRef.current.updatedAt || 0;
        if (cloud.project) {
          queue.setVersion(openedId, cloud.version);
          receiveRemote(cloud.project);
        }
        const localIsNewer = Boolean(cloud.project) && localTs > (cloud.project?.updatedAt || 0);
        if (hadUnsynced || localIsNewer) queue.enqueue(projectRef.current);
        // Not in the room at all: it is sent with the first edit, so do not claim it is saved there.
        else if (!queue.hasPending()) setSyncStatus(cloud.project ? 'synced' : 'idle');
      })
      .catch(() => {
        if (alive && hadUnsynced) queue.enqueue(projectRef.current);
      });
    return () => {
      alive = false;
    };
  }, [ready, session?.roomId, session?.token, project.id, projectRef, receiveRemote]);

  // Send local edits: a small realtime patch at once, the full project through the queue.
  useEffect(() => {
    const queue = queueRef.current;
    if (!ready || !session || !queue) return;
    const isLocalEdit = (project.updatedAt || 0) > (baselineRef.current.get(project.id) ?? 0);
    if (!isLocalEdit && !queue.hasPending(project.id)) return;
    queue.enqueue(project);
    baselineRef.current.set(project.id, Math.max(baselineRef.current.get(project.id) ?? 0, project.updatedAt || 0));
    if (!isLocalEdit || broadcastTimerRef.current) return;
    broadcastTimerRef.current = window.setTimeout(() => {
      broadcastTimerRef.current = null;
      const current = projectRef.current;
      const since = lastBroadcastRef.current.get(current.id) ?? 0;
      lastBroadcastRef.current.set(current.id, current.updatedAt || 0);
      channelRef.current?.broadcastProject(
        buildProjectPatch(current, since),
        sessionRef.current?.version ?? 1,
        sessionRef.current?.nickname ?? ''
      );
    }, 160);
  }, [project, ready, session?.roomId, session?.token, projectRef, channelRef, sessionRef]);

  useEffect(
    () => () => {
      if (broadcastTimerRef.current) window.clearTimeout(broadcastTimerRef.current);
    },
    []
  );

  const setRoomHead = useCallback((head: DubbingProject | null | undefined) => {
    roomHeadIdRef.current = head?.id && Array.isArray(head.cues) && !isUntouchedProject(head) ? head.id : null;
  }, []);

  const syncNow = useCallback(async (target: DubbingProject): Promise<boolean> => {
    const queue = queueRef.current;
    if (!queue) return false;
    if (!baselineRef.current.has(target.id)) baselineRef.current.set(target.id, target.updatedAt || 0);
    queue.enqueue(target);
    await queue.flush();
    return !queue.hasPending(target.id);
  }, []);

  const forgetProject = useCallback((id: string) => {
    queueRef.current?.forget(id);
    // The next save picks a new episode for newcomers to open.
    if (roomHeadIdRef.current === id) roomHeadIdRef.current = null;
  }, []);

  return { syncStatus, syncError, receiveRemote, setRoomHead, syncNow, forgetProject };
}

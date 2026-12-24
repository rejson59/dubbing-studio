import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DubCue, DubTake, DubbingProject } from '../src/types/dubbing.ts';
import { applyProjectDelta, buildProjectPatch, isUntouchedProject, stampProjectChanges } from '../src/lib/projectChanges.ts';
import { mergeProjectsSmart } from '../src/lib/projectMerge.ts';
import { RoomSyncQueue, type RoomSyncDeps, type RoomSyncStatus } from '../src/lib/roomSyncQueue.ts';

const T0 = 1_000_000;

const take = (id: string, createdAt = T0) => ({ id, label: id, audioId: `aud-${id}`, durationSec: 1, waveform: [], createdAt, source: 'mic' }) as DubTake;
const cue = (id: string, patch: Partial<DubCue> = {}) =>
  ({ id, characterId: 'c1', text: id, startSec: Number(id.replace(/\D/g, '')) || 0, durationSec: 1, takes: [], updatedAt: T0, ...patch }) as unknown as DubCue;
const project = (patch: Partial<DubbingProject> = {}) =>
  ({
    id: 'p1',
    title: 'Odcinek',
    video: {},
    originalAudio: {},
    music: {},
    characters: [],
    cues: [],
    sfxClips: [],
    markers: [],
    createdAt: T0,
    updatedAt: T0,
    ...patch,
  }) as unknown as DubbingProject;

/** A local edit made at a chosen time. */
const edit = (p: DubbingProject, change: (p: DubbingProject) => DubbingProject, at: number) => stampProjectChanges(p, change(p), at);
const ids = (items: Array<{ id: string }>) => items.map((x) => x.id);

describe('merging two copies of a project', () => {
  it('never mixes different projects', () => {
    const local = project({ id: 'a', cues: [cue('q1')] });
    const remote = project({ id: 'b', cues: [cue('q2')], updatedAt: T0 + 99 });
    assert.equal(mergeProjectsSmart(local, remote), local);
  });

  for (const key of ['characters', 'sfxClips', 'markers', 'cues'] as const) {
    it(`does not bring back deleted ${key}`, () => {
      const base = project({ [key]: [cue('q1'), cue('q2')] });
      const mine = edit(base, (p) => ({ ...p, [key]: (p[key] as unknown as DubCue[]).filter((x) => x.id !== 'q1') }), T0 + 10);
      assert.deepEqual(ids(mergeProjectsSmart(mine, base)[key]), ['q2']);
      assert.deepEqual(ids(mergeProjectsSmart(base, mine)[key]), ['q2']);
    });
  }

  it('keeps what this person muted when somebody else edits', () => {
    const sound = (muted: boolean) => ({ muted, solo: false, volume: 1 });
    const make = (muted: boolean, updatedAt: number) =>
      project({
        updatedAt,
        video: { youtubeMuted: muted },
        originalAudio: { ...sound(muted), volume: muted ? 1 : 0.5 },
        music: sound(muted),
        characters: [{ id: 'c1', updatedAt, ...sound(muted) }],
      } as unknown as Partial<DubbingProject>);
    const merged = mergeProjectsSmart(make(true, T0), make(false, T0 + 10));
    assert.deepEqual([merged.originalAudio.muted, merged.music.muted, merged.characters[0].muted, merged.video.youtubeMuted], [true, true, true, true]);
    assert.equal(merged.originalAudio.volume, 0.5);
  });

  it('a new recording removes the old take for everyone', () => {
    const base = project({ cues: [cue('q1', { takes: [take('t1')], activeTakeId: 't1' })] });
    const mine = edit(base, (p) => ({ ...p, cues: [{ ...p.cues[0], takes: [take('t2', T0 + 10)], activeTakeId: 't2' }] }), T0 + 10);
    const seen = mergeProjectsSmart(base, buildProjectPatch(mine, T0));
    assert.deepEqual(ids(seen.cues[0].takes), ['t2']);
    assert.equal(seen.cues[0].activeTakeId, 't2');
  });

  it('does not bring back a deleted take, but keeps one recorded meanwhile', () => {
    const base = project({ cues: [cue('q1', { takes: [take('t1')] })] });
    const mine = edit(base, (p) => ({ ...p, cues: [{ ...p.cues[0], takes: [] }] }), T0 + 10);
    const theirs = edit(base, (p) => ({ ...p, cues: [{ ...p.cues[0], takes: [...p.cues[0].takes, take('t2', T0 + 5)] }] }), T0 + 5);
    assert.deepEqual(ids(mergeProjectsSmart(mine, theirs).cues[0].takes), ['t2']);
  });

  it('spreads an undo of a deletion to the rest of the team', () => {
    const base = project({ cues: [cue('q1', { takes: [take('t1')] })] });
    const deleted = edit(base, (p) => ({ ...p, cues: [] }), T0 + 10);
    const peer = mergeProjectsSmart(base, deleted);
    assert.equal(peer.cues.length, 0);
    const undone = edit(deleted, (p) => applyProjectDelta(p, deleted, base), T0 + 20);
    const merged = mergeProjectsSmart(peer, undone);
    assert.deepEqual(ids(merged.cues), ['q1']);
    assert.deepEqual(ids(merged.cues[0].takes), ['t1']);
  });
});

describe('undo', () => {
  it('reverts only my change and keeps work done by others', () => {
    const before = project({ cues: [cue('q1'), cue('q2')] });
    const after = edit(before, (p) => ({ ...p, cues: [{ ...p.cues[0], text: 'moje' }, p.cues[1]] }), T0 + 1);
    const withPeer = { ...after, cues: [after.cues[0], cue('q2', { text: 'kolegi', updatedAt: T0 + 5 }), cue('q3')] };
    const undone = applyProjectDelta(withPeer, after, before);
    assert.deepEqual(undone.cues.map((c) => c.text), ['q1', 'kolegi', 'q3']);
  });
});

describe('realtime patch', () => {
  it('carries only recent edits and merges without removing the rest', () => {
    const base = project({ cues: [cue('q1'), cue('q2')] });
    const mine = edit(base, (p) => ({ ...p, cues: [{ ...p.cues[0], text: 'nowe' }, p.cues[1]] }), T0 + 10);
    const patch = buildProjectPatch(mine, T0);
    assert.deepEqual(ids(patch.cues), ['q1']);
    assert.deepEqual(mergeProjectsSmart(base, patch).cues.map((c) => c.text), ['nowe', 'q2']);
  });

  it('recognises an empty start project', () => {
    assert.equal(isUntouchedProject(project()), true);
    assert.equal(isUntouchedProject(project({ cues: [cue('q1')] })), false);
  });
});

/** Same rules as `haraka_save_room_project` in the database. */
function fakeRoom(initial?: DubbingProject) {
  const room = { project: initial, version: initial ? 1 : 0, offline: false, saves: 0 };
  const statuses: RoomSyncStatus[] = [];
  const deps: RoomSyncDeps = {
    load: async () => {
      if (room.offline) throw new Error('offline');
      return room.project ? { project: room.project, version: room.version } : {};
    },
    save: async (next, expected) => {
      if (room.offline) throw new Error('offline');
      if (room.project && expected !== room.version) return { ok: false, conflict: true, version: room.version, project: room.project };
      room.project = next;
      room.version += 1;
      room.saves += 1;
      return { ok: true, version: room.version };
    },
    merge: mergeProjectsSmart,
    onRemote: () => {},
    onStatus: (s) => statuses.push(s),
    delayMs: 1,
    retryMs: 5,
  };
  return { room, deps, statuses };
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(check(), 'timed out');
};

describe('room sync queue', () => {
  it('merges on a version conflict, so both edits survive', async () => {
    const base = project({ cues: [cue('q1'), cue('q2')] });
    const { room, deps } = fakeRoom(base);
    const queue = new RoomSyncQueue(deps);
    queue.setVersion('p1', 1);
    room.project = edit(base, (p) => ({ ...p, cues: [p.cues[0], { ...p.cues[1], text: 'kolegi' }] }), T0 + 5);
    room.version = 2;
    queue.enqueue(edit(base, (p) => ({ ...p, cues: [{ ...p.cues[0], text: 'moje' }, p.cues[1]] }), T0 + 6));
    await queue.flush();
    assert.deepEqual(room.project.cues.map((c) => c.text), ['moje', 'kolegi']);
    assert.equal(queue.hasPending(), false);
  });

  it('keeps an edit through a lost connection and sends it later', async () => {
    const { room, deps, statuses } = fakeRoom();
    room.offline = true;
    const queue = new RoomSyncQueue(deps);
    queue.enqueue(project({ title: 'Nowy' }));
    await queue.flush();
    assert.equal(statuses.at(-1), 'error');
    assert.equal(queue.hasPending('p1'), true);
    room.offline = false;
    await until(() => !queue.hasPending());
    assert.equal(room.project?.title, 'Nowy');
    assert.equal(statuses.at(-1), 'synced');
  });

  it('sends an edit made while the previous save is in progress', async () => {
    const { room, deps } = fakeRoom();
    const originalSave = deps.save;
    deps.save = async (p, v) => {
      if (room.saves === 0) queue.enqueue(project({ title: 'Druga', updatedAt: T0 + 2 }));
      return originalSave(p, v);
    };
    const queue = new RoomSyncQueue(deps);
    queue.enqueue(project({ title: 'Pierwsza' }));
    await until(() => room.saves >= 2 && !queue.hasPending());
    assert.equal(room.project?.title, 'Druga');
  });

  it('keeps each project separate', async () => {
    const saved: string[] = [];
    const { deps } = fakeRoom();
    deps.load = async () => ({});
    deps.save = async (p) => {
      saved.push(p.id);
      return { ok: true, version: 1 };
    };
    const queue = new RoomSyncQueue(deps);
    queue.enqueue(project({ id: 'a' }));
    queue.enqueue(project({ id: 'b' }));
    await queue.flush();
    assert.deepEqual(saved.sort(), ['a', 'b']);
  });

  it('stops after the room code was changed', async () => {
    const { deps, statuses } = fakeRoom();
    deps.save = async () => ({ ok: false, unauthorized: true, error: 'Kod zmieniony' });
    const queue = new RoomSyncQueue(deps);
    queue.enqueue(project());
    await queue.flush();
    assert.equal(statuses.at(-1), 'error');
    assert.equal(queue.hasPending(), true);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cueQueueDot, daysUntil, getCueStatus, groupCuesByChapter, isSamePerson } from '../src/lib/cueStatus.ts';
import { buildRestoredProject, diffProjects } from '../src/lib/projectDiff.ts';
import { stampProjectChanges } from '../src/lib/projectChanges.ts';
import { mergeProjectsSmart } from '../src/lib/projectMerge.ts';
import type { DubCue, DubbingProject, TimelineMarker } from '../src/types/dubbing.ts';

const cue = (id: string, startSec: number, patch: Partial<DubCue> = {}) =>
  ({ id, characterId: 'c1', text: id, startSec, durationSec: 1, takes: [], updatedAt: 1, ...patch }) as unknown as DubCue;
const project = (cues: DubCue[]) =>
  ({ id: 'p', title: 'T', video: {}, characters: [{ id: 'c1', name: 'Ivy' }], cues, sfxClips: [], markers: [], createdAt: 1, updatedAt: 1 }) as unknown as DubbingProject;

describe('tasks', () => {
  it('a recorded cue without a decision waits for review', () => {
    assert.equal(getCueStatus(cue('a', 0)), 'todo');
    assert.equal(getCueStatus(cue('a', 0, { takes: [{ id: 't' }] as unknown as DubCue['takes'] })), 'review');
  });
  it('queue lights: red not recorded, yellow unsure, green locked in', () => {
    assert.equal(cueQueueDot('todo'), '#ff4757');
    assert.equal(cueQueueDot('review'), '#f59e0b');
    assert.equal(cueQueueDot('retake'), '#f59e0b');
    assert.equal(cueQueueDot('approved'), '#34d399');
  });
  it('splits the script by chapters', () => {
    const markers = [{ id: 'm', timeSec: 10, label: 'Rozdz. 1' }] as unknown as TimelineMarker[];
    const groups = groupCuesByChapter([cue('a', 1), cue('b', 9.9), cue('c', 20)], markers);
    assert.deepEqual(groups.map((g) => g.cues.map((c) => c.id)), [['a'], ['b', 'c']]);
  });
  it('matches people regardless of case, never by an empty name', () => {
    assert.ok(isSamePerson(' Kuba', 'kuba'));
    assert.ok(!isSamePerson('', ''));
  });
  it('counts days to a deadline', () => {
    const today = new Date(2026, 11, 23, 23, 30);
    assert.equal(daysUntil('2026-12-24', today), 1);
    assert.equal(daysUntil('2026-12-22', today), -1);
    assert.equal(daysUntil('jutro', today), null);
  });
});

describe('episode history', () => {
  it('describes what changed', () => {
    const d = diffProjects(project([cue('a', 0), cue('b', 1)]), project([cue('a', 0, { text: 'nowy' })]));
    assert.equal(d.changedTexts, 1);
    assert.equal(d.removedCues, 1);
  });
  it('restores a deleted cue for the whole team', () => {
    const old = project([cue('a', 0), cue('b', 1)]);
    const now = stampProjectChanges(old, { ...old, cues: [old.cues[0]] }, 100);
    const restored = stampProjectChanges(now, buildRestoredProject(now, old), 200);
    assert.deepEqual(mergeProjectsSmart(now, restored).cues.map((c) => c.id), ['a', 'b']);
  });
});

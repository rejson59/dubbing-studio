import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clearCharacterTakes, countCharacterTakes } from '../src/lib/takes.ts';
import type { DubCue, DubbingProject } from '../src/types/dubbing.ts';

const cue = (partial: Partial<DubCue> & Pick<DubCue, 'id' | 'characterId'>): DubCue =>
  ({
    text: 'Linia',
    startSec: 0,
    durationSec: 1,
    pauseAfterSec: 0,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0,
    fadeOutSec: 0,
    clipGain: 1,
    ...partial,
  }) as DubCue;

const projectOf = (cues: DubCue[]): DubbingProject =>
  ({ id: 'meet-mal', title: 'Poznaj Mal', cues, characters: [] }) as unknown as DubbingProject;

describe('character takes', () => {
  it('counts recordings per role and clears them, leaving locked lines', () => {
    const malTake = { id: 't1', label: 'Dubel', audioId: 'a1', durationSec: 1, waveform: [], createdAt: 1, source: 'mic' as const };
    const soxTake = { id: 't2', label: 'Dubel', audioId: 'a2', durationSec: 1, waveform: [], createdAt: 1, source: 'mic' as const };
    const cues = [
      cue({ id: 'm1', characterId: 'malachi', takes: [malTake], reviewStatus: 'review', activeTakeId: 't1' }),
      cue({ id: 'm2', characterId: 'malachi', takes: [malTake], reviewStatus: 'approved', activeTakeId: 't1' }),
      cue({
        id: 'm3',
        characterId: 'malachi',
        takes: [malTake],
        locked: true,
        reviewStatus: 'approved',
        activeTakeId: 't1',
      }),
      cue({ id: 's1', characterId: 'sox', takes: [soxTake], reviewStatus: 'review', activeTakeId: 't2' }),
      cue({ id: 'm4', characterId: 'malachi' }),
    ];
    assert.deepEqual(countCharacterTakes(cues, 'malachi'), { cues: 3, takes: 3 });

    const { project, removed } = clearCharacterTakes(projectOf(cues), 'malachi');
    assert.equal(removed, 2);
    const mal = project.cues.filter((c) => c.characterId === 'malachi');
    assert.equal(mal[0].takes.length, 0);
    assert.equal(mal[0].reviewStatus, 'todo');
    assert.equal(mal[0].clipGain, 1);
    assert.equal(mal[1].takes.length, 0);
    assert.equal(mal[2].takes.length, 1);
    assert.equal(mal[2].locked, true);
    assert.equal(project.cues.find((c) => c.id === 's1')?.takes.length, 1);
  });
});

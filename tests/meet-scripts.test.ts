import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withMeetScript } from '../src/lib/meetScripts.ts';
import { createPawsShortProject } from '../src/lib/pawsOfPurityTrailerProject.ts';
import { stampProjectChanges } from '../src/lib/projectChanges.ts';
import { mergeProjectsSmart } from '../src/lib/projectMerge.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';

const LENGTH = { 'MEET-IVY': 57.4, 'MEET-MAL': 58.5, 'MEET-RICO': 53.66, 'MEET-SOX': 58.28 } as const;

function oldIvy(): DubbingProject {
  const p = createPawsShortProject('MEET-IVY');
  return { ...p, cues: [4, 8.5, 15, 22, 35, 46].map((startSec, i) => ({ ...p.cues[i], id: `meet-ivy-cue-${i + 1}`, startSec, textAlt: undefined, updatedAt: 1 })), updatedAt: 1 };
}

describe('scripts of the "Meet ..." clips', () => {
  for (const [code, length] of Object.entries(LENGTH)) {
    it(`${code}: in order, without overlaps, inside the film, speakable, with the original words`, () => {
      const { cues, characters } = createPawsShortProject(code as keyof typeof LENGTH);
      cues.forEach((c, i) => {
        const end = c.startSec + c.durationSec;
        assert.ok(c.textAlt);
        assert.ok(characters.some((ch) => ch.id === c.characterId));
        assert.ok(c.durationSec > 0.3 && end <= length, c.text);
        if (cues[i + 1]) assert.ok(end <= cues[i + 1].startSec, `${c.text} overlaps`);
        assert.ok(c.text.length / c.durationSec <= 26, `${c.text}: ${(c.text.length / c.durationSec).toFixed(1)} characters per second`);
      });
    });
  }

  it('replaces the old draft, and the change wins in the room over an old copy', () => {
    const old = oldIvy();
    const next = withMeetScript(old);
    assert.equal(next.cues[0].startSec, 0.1);
    assert.equal(withMeetScript(next), next);
    assert.deepEqual(mergeProjectsSmart(old, next).cues.map((c) => c.id), next.cues.map((c) => c.id));
    assert.deepEqual(mergeProjectsSmart(next, old).cues.map((c) => c.id), next.cues.map((c) => c.id));
  });

  it('never beats what the crew did in the room when a stale copy gets the script later', () => {
    const base = withMeetScript(oldIvy());
    const edited = stampProjectChanges(base, {
      ...base,
      title: 'Nowy tytuł',
      cues: base.cues.slice(1).map((c, i) => (i === 0 ? { ...c, text: 'Poprawka ekipy' } : c)),
    });
    const stale = withMeetScript(oldIvy());
    for (const merged of [mergeProjectsSmart(stale, edited), mergeProjectsSmart(edited, stale)]) {
      assert.equal(merged.title, 'Nowy tytuł');
      assert.equal(merged.cues[0].text, 'Poprawka ekipy');
      assert.equal(merged.cues.length, base.cues.length - 1);
    }
  });

  it('refreshes wording on unrecorded lines, and leaves a recorded one', () => {
    const mal = createPawsShortProject('MEET-MAL');
    const stale = {
      ...mal,
      cues: mal.cues.map((c, i) =>
        i === 0
          ? { ...c, takes: [{ id: 't' }] as never, text: 'Stary dubel' }
          : { ...c, text: 'Stary tekst', updatedAt: 1 },
      ),
    };
    const next = withMeetScript(stale);
    assert.equal(next.cues[0].text, 'Stary dubel');
    assert.equal(next.cues[0].takes.length, 1);
    assert.notEqual(next.cues[2].text, 'Stary tekst');
    assert.equal(next.cues[2].text, 'Jestem zmęczony.');
  });

  it('takes “Shiloh?” off Mal’s first line even when a take is already there', () => {
    const mal = createPawsShortProject('MEET-MAL');
    const stale = {
      ...mal,
      cues: mal.cues.map((c, i) =>
        i === 0
          ? {
              ...c,
              text: 'Shiloh? Gdzie my jesteśmy?',
              textAlt: 'Shiloh? Where are we?',
              startSec: 6.95,
              durationSec: 0.93,
              takes: [{ id: 't' }] as never,
            }
          : c,
      ),
    };
    const next = withMeetScript(stale);
    assert.equal(next.cues[0].text, 'Gdzie my jesteśmy?');
    assert.equal(next.cues[0].textAlt, 'Where are we?');
    assert.equal(next.cues[0].startSec, 7.4);
    assert.equal(next.cues[0].durationSec, 0.8);
    assert.equal(next.cues[0].takes.length, 1);
    assert.equal(next.cues[0].reviewStatus, 'retake');
  });

  it('fills an empty project, but not one that the crew emptied, recorded or moved', () => {
    const sox = { ...createPawsShortProject('MEET-SOX'), cues: [] };
    assert.ok(withMeetScript(sox).cues.length > 10);
    const emptied = { ...sox, deletedCueIds: ['a'] };
    assert.equal(withMeetScript(emptied), emptied);
    const moved = oldIvy();
    moved.cues[1].startSec = 3.4;
    assert.equal(withMeetScript(moved), moved);
    const recorded = oldIvy();
    recorded.cues[0].takes = [{ id: 't', label: 'T', audioId: 'a', durationSec: 1, waveform: [], createdAt: 1, source: 'mic' }] as never;
    const upgraded = withMeetScript(recorded);
    assert.ok(upgraded.cues.length > 10);
    assert.equal(upgraded.cues.filter((c) => c.takes.some((t) => t.id === 't')).length, 1);
  });
});

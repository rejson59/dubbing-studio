import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PAWS_PILOT_CAST,
  PAWS_PILOT_CHAPTERS,
  buildPawsOfPurityPilotData,
  fixPilotSpeakers,
  shouldAutoLoadPawsPilot,
  shouldAutoUpgradePawsPilotTiming,
} from '../src/lib/pawsOfPurityPilotScript.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';
import { computeVisibleVideoTiles, findOverlappingCueIds } from '../src/lib/timelineActions.ts';

describe('Paws of Purity Pilot Polish script', () => {
  it('contains all 8 chapters, full cast, valid chronological timings inside 25:38, and zero same-speaker overlaps', () => {
    const data = buildPawsOfPurityPilotData();
    assert.equal(PAWS_PILOT_CHAPTERS.length, 8);
    assert.equal(PAWS_PILOT_CAST.length, 9);
    assert.equal(data.durationSec, 1538);
    assert.ok(data.cues.length >= 220, `expected >= 220 individual cues, got ${data.cues.length}`);

    const castIds = new Set(data.characters.map((c) => c.id));
    for (const cue of data.cues) {
      assert.ok(castIds.has(cue.characterId), `unknown characterId: ${cue.characterId}`);
      assert.ok(cue.text.trim().length > 0, `empty text in ${cue.id}`);
      assert.ok(cue.startSec >= 15.9, `cue starts before 0:16: ${cue.id} @ ${cue.startSec}`);
      assert.ok(cue.startSec + cue.durationSec <= 1538, `cue exceeds 25:38: ${cue.id}`);
    }

    const overlaps = findOverlappingCueIds(data.cues);
    assert.equal(overlaps.size, 0, `found overlapping cues on same track: ${[...overlaps].join(', ')}`);

    // Verify all 8 chapters are strictly increasing
    for (let i = 1; i < data.markers.length; i += 1) {
      assert.ok(data.markers[i].timeSec > data.markers[i - 1].timeSec);
    }

    // Spot check iconic lines & exact SRT timestamps across start, middle, and ending
    const first = data.cues.find((c) => c.text.includes('Chodź, pogadajmy o tym.'));
    assert.equal(first?.startSec, 16.97);
    assert.equal(first?.textAlt, "Come on, let's talk about this.");

    const ricoIntro = data.cues.find((c) => c.text.includes('O, obudziłeś się.'));
    assert.equal(ricoIntro?.startSec, 207.61);

    const splitRico = data.cues.find((c) => c.text === 'Co chcesz powiedzieć?');
    assert.equal(splitRico?.characterId, 'pop-rico');
    assert.equal(splitRico?.startSec, 279.23);

    const brownsdale = data.cues.find((c) => c.text.includes('Brownsdale'));
    assert.equal(brownsdale?.startSec, 627.27);

    const soxLookout = data.cues.find((c) => c.text === 'SOX, UWAŻAJ!');
    assert.equal(soxLookout?.characterId, 'pop-mylo');
    assert.equal(soxLookout?.startSec, 1131.56);

    const ending = data.cues.find((c) => c.text === 'działają.');
    assert.equal(ending?.characterId, 'pop-mr-howl');
    assert.equal(ending?.startSec, 1495.38);

    assert.equal(data.cues.length, 404);
    assert.ok(data.cues.every((c) => Boolean(c.textAlt && c.textAlt.trim().length > 0)));
    assert.ok(data.cues.some((c) => c.voiceNote === 'Śpiew'));

    // Verify speaker & grammar fixes from full script + SRT audit
    const teaseLine = data.cues.find((c) => c.text.includes('totalnie w twoim typie'));
    assert.equal(teaseLine?.characterId, 'pop-sox');
    const ivyReact = data.cues.find((c) => c.text === 'Wolałabym umrzeć!');
    assert.equal(ivyReact?.characterId, 'pop-ivy');
    assert.ok(data.cues.some((c) => c.characterId === 'pop-sonya' && c.text.includes('Myślałam')));
    assert.ok(data.cues.some((c) => c.characterId === 'pop-ivy' && c.text.includes('samej nie zginąć')));
    assert.ok(data.cues.some((c) => c.characterId === 'pop-ivy' && c.text.includes('nie winiłabym')));

    // Verify auto-load detection for untouched "Postać 1" + Pilot MP4
    const baseProj = {
      video: { fileName: 'Paws of Purity - Pilot_2160p.mp4' },
      cues: [],
      characters: [{ name: 'Postać 1' }],
    } as unknown as DubbingProject;
    assert.equal(shouldAutoLoadPawsPilot(baseProj), true);
    assert.equal(
      shouldAutoLoadPawsPilot({ ...baseProj, cues: [data.cues[0]] } as unknown as DubbingProject),
      false
    );

    // Verify safe auto-upgrade for older pre-SRT Pilot projects without takes
    const oldPopCues = Array.from({ length: 339 }, (_, i) => ({
      id: `pop-cue-${i + 1}`,
      startSec: i === 0 ? 16 : 20 + i,
      durationSec: 1.5,
      takes: [],
    }));
    assert.equal(
      shouldAutoUpgradePawsPilotTiming({ ...baseProj, cues: oldPopCues } as unknown as DubbingProject),
      true
    );
    assert.equal(
      shouldAutoUpgradePawsPilotTiming({
        ...baseProj,
        cues: oldPopCues.map((c, i) => (i === 0 ? { ...c, takes: [{ id: 't1' }] } : c)),
      } as unknown as DubbingProject),
      false
    );
    assert.equal(
      shouldAutoUpgradePawsPilotTiming({ ...baseProj, cues: data.cues } as unknown as DubbingProject),
      false
    );
  });

  it('gives lines to the characters who say them in the film, also in a saved project', () => {
    const { cues, characters } = buildPawsOfPurityPilotData();
    const who = (start: string) => cues.find((c) => c.textAlt?.startsWith(start))?.characterId;
    assert.equal(who('We all get a restart here in the dark'), 'pop-rico');
    assert.equal(who("Sorry. Sorry. I didn't mean to scare you"), 'pop-ivy');
    assert.equal(who("You're a Sinner, old man"), 'pop-sonya');
    assert.equal(who("What's church boy doing"), 'pop-malachi');
    assert.equal(who("I guess. I haven't been the best"), 'pop-sox');
    assert.equal(who('No thanks to you!'), 'pop-mylo');
    assert.equal(who('You think I wanted to?'), 'pop-malachi');

    const line = (n: number) => cues.find((c) => c.id === `pop-cue-${n}`)!;
    const old = {
      characters: characters.filter((c) => c.id !== 'pop-sonya'),
      cues: [
        { ...line(100), characterId: 'pop-sox', text: 'Przepraszam, przepraszam. Nie chciałem cię wystraszyć.' },
        { ...line(101), characterId: 'pop-ivy', text: 'Nasza wersja' },
        { ...line(390), characterId: 'pop-shiloh' },
      ],
    } as unknown as DubbingProject;
    const fixed = fixPilotSpeakers(old);
    assert.deepEqual(fixed.cues.map((c) => c.characterId), ['pop-ivy', 'pop-sonya', 'pop-shiloh']);
    assert.match(fixed.cues[0].text, /chciałam/);
    assert.equal(fixed.cues[1].text, 'Nasza wersja');
    assert.ok(fixed.characters.some((c) => c.id === 'pop-sonya'));
    assert.equal(fixPilotSpeakers(fixed), fixed);
  });

  it('computes razor-sharp windowed filmstrip tiles without DOM explosion on 25-min timelines', () => {
    const tiles = computeVisibleVideoTiles(73824, 10, 480, 1280, 86);
    assert.ok(tiles.length > 10 && tiles.length < 25, `expected compact viewport window, got ${tiles.length}`);
    for (const t of tiles) {
      assert.ok(t.widthPx > 0 && t.widthPx <= 86);
      assert.ok(t.thumbIndex >= 0 && t.thumbIndex < 10);
    }
  });
});

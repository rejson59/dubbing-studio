import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { pluralizePl, PLURAL, withCountPl } from '../src/lib/pluralizePl.ts';
import {
  clamp,
  computeCps,
  estimatePolishDuration,
  formatClock,
  formatSrtTime,
  formatTimecode,
  getCueEffectiveDuration,
  placeTakes,
  snapTime,
  withTake,
} from '../src/lib/timecode.ts';
import {
  LUFS_TARGET,
  YOUTUBE_LUFS,
  gainDbForTarget,
  measureIntegratedLufs,
  measurePeakDb,
  normalizeLoudnessInPlace,
  resolveMasterLufs,
} from '../src/lib/loudness.ts';
import {
  buildDuckCurve,
  dbToGain,
  mixMusicIntoChannels,
  normalizeIntervals,
} from '../src/lib/ducking.ts';
import { STUDIO_COMMANDS, normalizePl, searchCommands } from '../src/lib/commandPalette.ts';
import { SHORTCUTS, filterShortcuts } from '../src/lib/shortcuts.ts';

describe('pluralizePl', () => {
  it('handles Polish grammatical plural rules accurately', () => {
    assert.equal(pluralizePl(1, PLURAL.kwestia), 'kwestia');
    assert.equal(pluralizePl(2, PLURAL.kwestia), 'kwestie');
    assert.equal(pluralizePl(4, PLURAL.kwestia), 'kwestie');
    assert.equal(pluralizePl(5, PLURAL.kwestia), 'kwestii');
    assert.equal(pluralizePl(12, PLURAL.kwestia), 'kwestii');
    assert.equal(pluralizePl(22, PLURAL.kwestia), 'kwestie');
    assert.equal(pluralizePl(0, PLURAL.dubel), 'dubli');
    assert.equal(withCountPl(3, PLURAL.dubel), '3\u00a0duble');
  });
});

describe('timecode helpers', () => {
  it('formats timecodes, clocks, and SRT timestamps', () => {
    assert.equal(formatTimecode(65.5, 30), '00:01:05:15');
    assert.equal(formatClock(125.4), '2:05');
    assert.equal(formatSrtTime(3661.234, ','), '01:01:01,234');
    assert.equal(formatSrtTime(3661.234, '.'), '01:01:01.234');
    assert.equal(clamp(15, 0, 10), 10);
  });

  it('computes CPS, duration estimate, effective duration, and snapping', () => {
    assert.ok(estimatePolishDuration('To jest przykładowe zdanie do dubbingu.') > 1);
    assert.equal(computeCps('1234567890', 2), 5);
    assert.equal(
      getCueEffectiveDuration({
        durationSec: 4,
        takes: [{ id: 't1', durationSec: 3.5 }],
        activeTakeId: 't1',
        trimStart: 0.5,
        trimEnd: 2.5,
      }),
      2
    );
    assert.equal(snapTime(1.045, true, 0.1, [1.04], 0.1), 1.04);
    assert.equal(snapTime(1.234, false, 0.1), 1.234);
  });
});

describe('loudness (BS.1770 LUFS)', () => {
  it('measures silence as -Infinity and normalizes a sine tone near -14 LUFS', () => {
    const sr = 48000;
    const silence = new Float32Array(sr);
    assert.equal(measureIntegratedLufs(silence, sr), Number.NEGATIVE_INFINITY);
    assert.equal(measurePeakDb([silence]), Number.NEGATIVE_INFINITY);

    const tone = new Float32Array(sr * 2);
    for (let i = 0; i < tone.length; i++) {
      tone[i] = 0.08 * Math.sin((2 * Math.PI * 1000 * i) / sr);
    }
    const before = measureIntegratedLufs(tone, sr);
    assert.ok(Number.isFinite(before) && before < LUFS_TARGET);
    assert.ok(gainDbForTarget(before, LUFS_TARGET) > 0);

    const res = normalizeLoudnessInPlace([tone], sr, LUFS_TARGET);
    assert.ok(res.changed);
    assert.ok(Math.abs(res.after - LUFS_TARGET) < 1.0, `expected near -14 LUFS, got ${res.after}`);
    assert.ok(res.peakDb <= 0);
  });

  it('uses YouTube −14 as overall loudness when the project has no target', () => {
    assert.equal(YOUTUBE_LUFS, -14);
    assert.equal(resolveMasterLufs(undefined), -14);
    assert.equal(resolveMasterLufs(null), -14);
    assert.equal(resolveMasterLufs(-16), -16);
    assert.equal(resolveMasterLufs(-14, null), null);
    assert.equal(resolveMasterLufs(null, -14), -14);
  });

  it('centers a DC offset and still lands near −14 LUFS', () => {
    const sr = 48000;
    const tone = new Float32Array(sr * 2);
    for (let i = 0; i < tone.length; i++) {
      tone[i] = 0.12 + 0.05 * Math.sin((2 * Math.PI * 880 * i) / sr);
    }
    const res = normalizeLoudnessInPlace([tone], sr, YOUTUBE_LUFS);
    assert.ok(res.changed);
    assert.ok(Math.abs(res.after - YOUTUBE_LUFS) < 1.0, `expected near -14 LUFS, got ${res.after}`);
    let sum = 0;
    for (let i = 0; i < tone.length; i++) sum += tone[i];
    assert.ok(Math.abs(sum / tone.length) < 0.01);
  });
});

describe('ducking engine', () => {
  it('merges close intervals, builds attack/release curve, and mixes music', () => {
    const merged = normalizeIntervals(
      [
        { start: 1.0, end: 2.0 },
        { start: 2.1, end: 3.0 },
        { start: 5.0, end: 6.0 },
      ],
      0.25
    );
    assert.equal(merged.length, 2);
    assert.equal(merged[0].end, 3.0);

    const curve = buildDuckCurve(8, merged, { amountDb: 18, attackSec: 0.05, releaseSec: 0.2 });
    const sampleAt = (t: number) => {
      let best = 0;
      for (let i = 1; i < curve.times.length; i++) {
        if (Math.abs(curve.times[i] - t) < Math.abs(curve.times[best] - t)) best = i;
      }
      return curve.gains[best];
    };
    assert.ok(sampleAt(0.2) > 0.99);
    assert.ok(sampleAt(2.0) <= dbToGain(-17.5));
    assert.ok(sampleAt(7.5) > 0.99);

    const musicL = new Float32Array(48000 * 4).fill(0.5);
    const dstL = new Float32Array(48000 * 4);
    const dstR = new Float32Array(48000 * 4);
    mixMusicIntoChannels([dstL, dstR], 48000, [musicL, musicL], 48000, merged, 1, true, { amountDb: 18 });
    assert.ok(Math.abs(dstL[0] - 0.5) < 0.01);
    assert.ok(dstL[48000 * 2] < 0.15, `expected ducked sample < 0.15, got ${dstL[48000 * 2]}`);
  });
});

describe('commandPalette & shortcuts', () => {
  it('supports diacritic-insensitive Polish search', () => {
    assert.equal(normalizePl('Późny Śmiech Łodzi'), 'pozny smiech lodzi');
    const hits = searchCommands(STUDIO_COMMANDS, 'ponow');
    assert.ok(hits.some((c) => c.id === 'edit.redo'));
    const exportHits = searchCommands(STUDIO_COMMANDS, 'mp4');
    assert.ok(exportHits.some((c) => c.id === 'project.export'));
    assert.ok(filterShortcuts(SHORTCUTS, 'Spacja').length >= 1);
  });
});

describe('placing takes', () => {
  const cue = (id: string, startSec: number, take: number | null, characterId = 'sox') => ({
    id, characterId, startSec, durationSec: 1, trimStart: 0, trimEnd: 0,
    activeTakeId: take === null ? undefined : 't', takes: take === null ? [] : [{ id: 't', durationSec: take }],
  });

  it('moves apart only takes that would overlap', () => {
    const starts = placeTakes([cue('a', 1, 3), cue('b', 3, 1), cue('c', 10, 2), cue('e', 11, null)]);
    assert.deepEqual([starts.get('a'), starts.get('b'), starts.get('c'), starts.has('e')], [0.5, 3.5, 10, false]);
  });

  it('lets two characters talk at once only as much as in the script', () => {
    const later = placeTakes([cue('a', 1, 3), cue('b', 3, 1, 'howl')]);
    assert.deepEqual([later.get('a'), later.get('b')], [0.5, 3.5]);
    const together = placeTakes([cue('a', 1, 1), cue('b', 1.5, 1, 'howl')]);
    assert.deepEqual([together.get('a'), together.get('b')], [1, 1.5]);
  });

  it('keeps a long line away from every later one of the same person', () => {
    const long = { ...cue('a', 0, 6), durationSec: 6 };
    const starts = placeTakes([long, cue('b', 2, 1, 'howl'), cue('c', 4, 1)]);
    assert.equal(starts.get('b'), 2);
    assert.ok(starts.get('c')! >= starts.get('a')! + 6 - 1e-6);
  });

  it('never starts before the film', () => {
    const starts = placeTakes([cue('a', 0, 4), cue('b', 1, 1)]);
    assert.equal(starts.get('a'), 0);
    assert.equal(starts.get('b'), 4);
  });

  it('keeps the moment of speech when a take recorded to the picture becomes active', () => {
    const c = { ...cue('a', 1, 3), takes: [{ id: 't', durationSec: 3 }, { id: 'u', durationSec: 5, trimStart: 1.74, trimEnd: 4 }] };
    assert.deepEqual([withTake(c, 'u').trimStart, withTake(c, 'u').trimEnd], [1.74, 4]);
    assert.deepEqual([withTake(c, 't').trimStart, withTake(c, 't').trimEnd], [0, 0]);
  });
});

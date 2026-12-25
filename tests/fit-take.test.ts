import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FASTEST, fitRate, fitTake, SLOWEST, speechEdges, stretchVoice } from '../src/lib/fitTake.ts';

const RATE = 48000;

/** A buzzing "voice" at 140 Hz with some noise of the room around it. */
function recording(totalSec: number, spoken: Array<[number, number, number]>): Float32Array {
  let seed = 1;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const out = Float32Array.from({ length: totalSec * RATE }, () => 0.01 + noise() * 0.001);
  for (const [from, to, level] of spoken) {
    for (let i = Math.round(from * RATE); i < to * RATE; i += 1) {
      for (let h = 1; h < 12; h += 1) out[i] += (Math.sin((2 * Math.PI * 140 * h * i) / RATE) * level) / h;
    }
  }
  return out;
}

/** Pitch from the strongest repetition. */
function pitch(x: Float32Array, at: number): number {
  let best = 0;
  let lag = 0;
  for (let l = Math.round(RATE / 300); l < RATE / 80; l += 1) {
    let sum = 0;
    for (let i = 0; i < 4000; i += 1) sum += x[at + i] * x[at + i + l];
    if (sum > best) [best, lag] = [sum, l];
  }
  return RATE / lag;
}

describe('fitting a take to its line', () => {
  it('finds the edges of speech to a few milliseconds and ignores a click', () => {
    const edges = speechEdges(recording(4, [[1.237, 2.4, 0.3], [2.5, 2.913, 0.02], [3.7, 3.715, 0.5]]), RATE)!;
    assert.ok(Math.abs(edges.start - 1.237) < 0.012, `start ${edges.start}`);
    assert.ok(Math.abs(edges.end - 2.913) < 0.016, `end ${edges.end}`);
    assert.equal(speechEdges(recording(2, []), RATE), null);
  });

  it('cuts silence and leaves a matching take at the recorded pace', () => {
    const fitted = fitTake(recording(4, [[1, 3, 0.3]]), RATE, 2)!;
    assert.equal(fitted.rate, 1);
    assert.ok(Math.abs(fitted.trimStart - 1) < 0.02, `start ${fitted.trimStart}`);
    assert.ok(Math.abs(fitted.trimEnd - 3) < 0.02, `end ${fitted.trimEnd}`);
    assert.equal(fitted.samples.length / RATE, 4);
    assert.ok(Math.abs(pitch(fitted.samples, Math.round((fitted.trimStart + 0.5) * RATE)) - 140) < 2);
  });

  it('shortens a long take to the line without changing pitch', () => {
    const fitted = fitTake(recording(4, [[0.5, 3.0, 0.3]]), RATE, 2)!;
    assert.ok(fitted.rate > 1.05, `rate ${fitted.rate}`);
    const spoken = fitted.trimEnd - fitted.trimStart;
    assert.ok(Math.abs(spoken - 2) < 0.08, `spoken ${spoken}`);
    const hz = pitch(fitted.samples, Math.round((fitted.trimStart + 0.4) * RATE));
    assert.ok(Math.abs(hz - 140) < 6, `pitch ${hz}`);
  });

  it('stays within a natural tempo', () => {
    assert.equal(fitRate(5, 1), FASTEST);
    assert.equal(fitRate(1, 5), SLOWEST);
    assert.equal(fitRate(2, 2.01), 1);
    assert.equal(stretchVoice(new Float32Array(RATE), RATE, 1.25).length, RATE / 1.25);
  });
});

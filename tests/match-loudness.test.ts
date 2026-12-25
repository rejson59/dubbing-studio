import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchClipGain, peakOf, rmsOf } from '../src/lib/matchLoudness.ts';

describe('matching a quiet take to the original', () => {
  it('measures rms and peak of a slice', () => {
    const samples = Float32Array.from({ length: 20 }, (_, i) => (i % 2 ? 0.5 : -0.5));
    assert.ok(Math.abs(rmsOf(samples) - 0.5) < 1e-6);
    assert.equal(peakOf(samples), 0.5);
  });

  it('turns a quiet take up, and leaves a loud one alone', () => {
    assert.equal(matchClipGain(0.05, 0.2, 0.1), 4);
    assert.ok(matchClipGain(0.05, 0.1, 0.2) > 1.9);
    assert.ok(matchClipGain(0.05, 0.1, 0.2) < 2.1);
    assert.equal(matchClipGain(0.2, 0.1, 0.5), 1);
    assert.equal(matchClipGain(0.1, 0.105, 0.4), 1);
    assert.equal(matchClipGain(0, 0.2, 0.1), 1);
  });

  it('does not clip the peak', () => {
    assert.equal(matchClipGain(0.02, 0.2, 0.5), 1.9);
  });
});

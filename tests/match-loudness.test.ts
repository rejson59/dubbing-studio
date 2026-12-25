import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { capClipGain, matchClipGain, peakOf, rmsOf, speechRms } from '../src/lib/matchLoudness.ts';

describe('matching a take to the original', () => {
  it('measures rms and peak of a slice', () => {
    const samples = Float32Array.from({ length: 20 }, (_, i) => (i % 2 ? 0.5 : -0.5));
    assert.ok(Math.abs(rmsOf(samples) - 0.5) < 1e-6);
    assert.equal(peakOf(samples), 0.5);
  });

  it('turns a quiet take up', () => {
    assert.equal(matchClipGain(0.05, 0.2, 0.1), 4);
    assert.ok(matchClipGain(0.05, 0.1, 0.2) > 1.9);
    assert.ok(matchClipGain(0.05, 0.1, 0.2) < 2.1);
    assert.equal(matchClipGain(0.1, 0.105, 0.4), 1);
    assert.equal(matchClipGain(0, 0.2, 0.1), 1);
  });

  it('turns a loud close-mic take down to the original', () => {
    assert.equal(matchClipGain(0.2, 0.1, 0.5), 0.5);
    assert.ok(matchClipGain(0.24, 0.1, 0.8) < 0.45);
    assert.ok(matchClipGain(0.24, 0.1, 0.8) > 0.4);
  });

  it('does not clip the peak when boosting', () => {
    assert.equal(matchClipGain(0.02, 0.2, 0.5), 1.9);
  });

  it('caps stored clipGain so an old 200% take is not left shouting', () => {
    assert.equal(capClipGain(1, 0.2, 0.1, 0.5), 0.5);
    assert.equal(capClipGain(0.3, 0.2, 0.1, 0.5), 0.3);
    assert.equal(capClipGain(2, 0.05, 0.1, 0.2), 2);
  });

  it('turns a close-mic take down even when the original cannot be read', () => {
    const gain = matchClipGain(0.2, 0, 0.282);
    assert.ok(gain < 0.55);
    assert.ok(gain > 0.45);
    assert.equal(matchClipGain(0.04, 0, 0.08), 1);
  });

  it('measures speech and ignores a quiet room around it', () => {
    const rate = 1000;
    const samples = new Float32Array(rate);
    for (let i = 400; i < 700; i += 1) samples[i] = i % 2 ? 0.4 : -0.4;
    const spoken = speechRms(samples, rate);
    const onlyVoice = rmsOf(samples, 400, 700);
    assert.ok(Math.abs(spoken - onlyVoice) < 0.05);
    assert.ok(spoken > rmsOf(samples) * 1.4);
  });
});

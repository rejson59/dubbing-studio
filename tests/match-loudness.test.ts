import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  capClipGain,
  DIALOGUE_SPEECH_RMS,
  matchClipGain,
  mixDown,
  peakOf,
  presenceRatio,
  refinePlaybackGain,
  rmsOf,
  speechLevel,
  speechRms,
} from '../src/lib/matchLoudness.ts';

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
    assert.equal(matchClipGain(0.1, 0.101, 0.4), 1);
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

  it('turns a compressed close-mic down even when the peak looks modest', () => {
    // AGC: RMS of film dialogue, peak under −17 dBFS — a peak-only cap would leave gain=1.
    const gain = matchClipGain(0.18, 0, 0.12);
    assert.ok(gain < 0.35);
    assert.ok(gain > 0.2);
    assert.ok(Math.abs(gain - DIALOGUE_SPEECH_RMS / 0.18) < 0.02);
    assert.equal(matchClipGain(0.04, 0, 0.08), 1);
  });

  it('can turn a take much quieter than 20% when the film line is a whisper', () => {
    const gain = matchClipGain(0.25, 0.02, 0.6);
    assert.ok(gain <= 0.09);
    assert.ok(gain >= 0.05);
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

  it('mixes channels before measuring the original line', () => {
    const left = Float32Array.from({ length: 8 }, () => 0.4);
    const right = Float32Array.from({ length: 8 }, () => -0.2);
    const mono = mixDown([left, right]);
    assert.equal(mono.length, 8);
    assert.ok(Math.abs(mono[0] - 0.1) < 1e-6);
  });

  it('treats a bright close mic as louder than a dull film line at the same raw rms', () => {
    const rate = 48000;
    const n = rate;
    const dull = new Float32Array(n);
    const bright = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const t = i / rate;
      dull[i] = 0.2 * Math.sin(2 * Math.PI * 220 * t);
      bright[i] = 0.2 * Math.sin(2 * Math.PI * 2500 * t);
    }
    const dullLevel = speechLevel(dull, rate);
    const brightLevel = speechLevel(bright, rate);
    assert.ok(brightLevel > dullLevel * 1.15);
    const gain = matchClipGain(brightLevel, dullLevel, 0.2);
    assert.ok(gain < 0.9);
  });

  it('ignores a quiet music bed under the original line', () => {
    const rate = 1000;
    const samples = new Float32Array(rate);
    for (let i = 0; i < rate; i += 1) samples[i] = 0.04 * Math.sin((2 * Math.PI * 8 * i) / rate);
    for (let i = 400; i < 700; i += 1) samples[i] += i % 2 ? 0.4 : -0.4;
    const spoken = speechRms(samples, rate);
    const onlyVoice = rmsOf(samples, 400, 700);
    const whole = rmsOf(samples);
    assert.ok(spoken > whole * 1.3);
    assert.ok(Math.abs(spoken - onlyVoice) < 0.08);
  });

  it('treats a bright close mic as having more presence than a dull film tone', () => {
    const rate = 48000;
    const n = rate;
    const dull = new Float32Array(n);
    const bright = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const t = i / rate;
      dull[i] = 0.2 * Math.sin(2 * Math.PI * 220 * t);
      bright[i] = 0.2 * Math.sin(2 * Math.PI * 2500 * t);
    }
    assert.ok(presenceRatio(bright, rate) > presenceRatio(dull, rate) * 3);
  });

  it('closes leftover gain error against the original line', () => {
    assert.equal(refinePlaybackGain(1, 0.2, 0.1, 0.5), 0.5);
    assert.equal(refinePlaybackGain(0.5, 0.1, 0.1, 0.4), 0.5);
    assert.ok(refinePlaybackGain(0.4, 0.08, 0.1, 0.5) > 0.48);
    assert.ok(refinePlaybackGain(0.4, 0.08, 0.1, 0.5) < 0.52);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeWaveformBars,
  detectSpeechBounds,
  proposeTakeCuts,
  splitContinuousNarration,
} from '../src/lib/audioEngine.ts';

function makeFakeBuffer(data: Float32Array, sampleRate = 16000): AudioBuffer {
  return {
    sampleRate,
    length: data.length,
    duration: data.length / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => data,
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as unknown as AudioBuffer;
}

describe('audioEngine silence trimming & take splitting', () => {
  it('keeps the quiet end of a sentence and drops the click that ends the recording', () => {
    const sr = 16000;
    const pcm = new Float32Array(sr * 4);
    const tone = (from: number, to: number, level: number) => {
      for (let i = Math.floor(from * sr); i < to * sr; i += 1) pcm[i] = Math.sin((2 * Math.PI * 200 * i) / sr) * level;
    };
    tone(0.5, 1.5, 0.5);
    tone(1.5, 2, 0.04);
    tone(3.6, 3.62, 0.5);
    const { trimStart, trimEnd } = detectSpeechBounds(makeFakeBuffer(pcm, sr));
    assert.ok(trimStart >= 0.3 && trimStart <= 0.5, `start ${trimStart}`);
    assert.ok(trimEnd >= 2.2 && trimEnd <= 2.45, `end ${trimEnd}`);
  });

  it('detects leading and trailing silence accurately with safety padding', () => {
    const sr = 16000;
    const len = sr * 3; // 3s
    const pcm = new Float32Array(len);
    for (let i = Math.floor(0.8 * sr); i < Math.floor(2.1 * sr); i += 1) {
      pcm[i] = Math.sin((2 * Math.PI * 220 * i) / sr) * 0.5;
    }
    const bounds = detectSpeechBounds(makeFakeBuffer(pcm, sr));
    assert.ok(bounds.trimStart >= 0.65 && bounds.trimStart <= 0.85, `unexpected trimStart ${bounds.trimStart}`);
    assert.ok(bounds.trimEnd >= 2.05 && bounds.trimEnd <= 2.5, `unexpected trimEnd ${bounds.trimEnd}`);
    assert.ok(bounds.savedSec > 1.0, `expected savedSec > 1.0, got ${bounds.savedSec}`);
  });

  it('splits continuous narration into separate segments at quiet gaps', () => {
    const sr = 16000;
    const pcm = new Float32Array(sr * 5);
    const addTone = (from: number, to: number) => {
      for (let i = Math.floor(from * sr); i < Math.floor(to * sr); i += 1) {
        pcm[i] = Math.sin((2 * Math.PI * 190 * i) / sr) * 0.45;
      }
    };
    addTone(0.3, 1.4);
    addTone(2.3, 3.3);
    addTone(4.0, 4.7);

    const segs = splitContinuousNarration(makeFakeBuffer(pcm, sr), [
      'Pierwsza kwestia',
      'Druga kwestia',
      'Trzecia kwestia',
    ]);
    assert.equal(segs.length, 3);
    assert.ok(segs[0].startSec < 0.4 && segs[0].endSec > 1.3);
    assert.ok(segs[1].startSec > 1.4 && segs[1].endSec > 3.2);
    assert.ok(segs[2].startSec > 3.2 && segs[2].endSec > 4.6);
  });

  it('computes waveform bars and proposes monotonic take cuts', () => {
    const sr = 16000;
    const pcm = new Float32Array(sr * 2);
    for (let i = 0; i < sr * 2; i += 1) {
      pcm[i] = Math.sin((2 * Math.PI * 300 * i) / sr) * (i < sr ? 0.6 : 0.01);
    }
    const buf = makeFakeBuffer(pcm, sr);
    const bars = computeWaveformBars(buf, 16);
    assert.equal(bars.length, 16);
    assert.ok(bars[0] > bars[15]);

    const cuts = proposeTakeCuts(buf, ['Pierwsze zdanie', 'Drugie zdanie'], []);
    assert.equal(cuts.length, 3);
    assert.ok(cuts[0] <= cuts[1] && cuts[1] <= cuts[2]);
  });
});

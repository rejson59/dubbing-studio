import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  compareVoiceFeatures,
  computeBarsFromMono,
  computeBestCastAssignment,
  extractVoiceFeatures,
} from '../src/lib/voiceMatcher.ts';
import {
  HELLUVA_ROSTER,
  PAWS_ROSTER,
  getCastingRosterForSeries,
} from '../src/lib/castRoster.ts';
import { getBuiltinCharacterPortraitUrl, inferCharacterKey } from '../src/lib/avatarStore.ts';

/**
 * Generate a harmonic vocal-like test signal (fundamental + harmonics with formant-shaped decay)
 * with gentle vibrato and amplitude modulation to mimic voiced speech.
 */
function synthVoice(opts: {
  f0Hz: number;
  durationSec?: number;
  sampleRate?: number;
  brightness?: number; // 0.3 (dark) .. 1.0 (bright)
  vibratoSemitones?: number;
  ampModHz?: number;
  gain?: number;
}): Float32Array {
  const sr = opts.sampleRate ?? 16000;
  const dur = opts.durationSec ?? 2.6;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const bright = opts.brightness ?? 0.65;
  const vib = opts.vibratoSemitones ?? 0.6;
  const modHz = opts.ampModHz ?? 3.2;
  const gain = opts.gain ?? 0.5;

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const fInst = opts.f0Hz * Math.pow(2, (vib * Math.sin(2 * Math.PI * 2.1 * t)) / 12);
    phase += (2 * Math.PI * fInst) / sr;
    let s = 0;
    const maxHarm = Math.min(12, Math.floor((sr * 0.42) / Math.max(40, opts.f0Hz)));
    for (let h = 1; h <= maxHarm; h++) {
      const amp = Math.pow(bright, h - 1) / Math.pow(h, 0.72);
      s += amp * Math.sin(h * phase);
    }
    const env = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * modHz * t), 1.4);
    out[i] = Math.max(-0.98, Math.min(0.98, s * 0.38 * env * gain));
  }
  return out;
}

/** Made-up voiceprints: the same direction means the same voice. */
const voiceprint = (angle: number) => Array.from({ length: 256 }, (_, i) => (i === 0 ? Math.cos(angle) : i === 1 ? Math.sin(angle) : 0));

describe('voiceMatcher feature extraction & comparison', () => {
  it('extracts accurate F0 without subharmonic drop for low and high harmonic voices', () => {
    const low = extractVoiceFeatures(synthVoice({ f0Hz: 112, brightness: 0.45 }), 16000);
    const high = extractVoiceFeatures(synthVoice({ f0Hz: 278, brightness: 0.8 }), 16000);

    assert.ok(Math.abs(low.f0MedianHz - 112) < 12, `Expected ~112 Hz, got ${low.f0MedianHz}`);
    assert.ok(Math.abs(high.f0MedianHz - 278) < 20, `Expected ~278 Hz, got ${high.f0MedianHz}`);
    assert.ok(high.spectralCentroidHz > low.spectralCentroidHz, 'Bright high voice must have higher centroid');
    assert.equal(low.logMel12.length, 12);
    assert.equal(low.mfcc12.length, 12);
  });

  it('gives the same voice a high score at any loudness and a different voice a low one', () => {
    const voice = (f0Hz: number, brightness: number, gain: number, angle: number) => ({
      ...extractVoiceFeatures(synthVoice({ f0Hz, brightness, gain }), 16000),
      voiceprint: voiceprint(angle),
    });
    const original = voice(185, 0.72, 0.85, 0);
    const same = compareVoiceFeatures(voice(186, 0.72, 0.25, 0.3), original)!;
    const other = compareVoiceFeatures(voice(96, 0.34, 0.7, 1.2), original)!;

    assert.ok(same.overall >= 90, `same voice: ${same.overall}%`);
    assert.ok(other.overall < 40, `different voice: ${other.overall}%`);
    assert.ok(other.suggestedFx.pitchSemitones > 6, 'suggests raising the low voice');
    assert.ok(other.cautions!.length > 0);

    const lower = voice(160, 0.72, 0.5, 0.3);
    const natural = compareVoiceFeatures(lower, original, 'clean', { strategy: 'natural' })!;
    const withFx = compareVoiceFeatures(lower, original, 'clean', { strategy: 'with_fx' })!;
    assert.ok(withFx.overall > natural.overall);
  });

  it('has no score when either recording was not measured', () => {
    const plain = extractVoiceFeatures(synthVoice({ f0Hz: 185 }), 16000);
    assert.equal(compareVoiceFeatures(plain, { ...plain, voiceprint: voiceprint(0) }), null);
    assert.equal(compareVoiceFeatures({ ...plain, voiceprint: voiceprint(0) }, plain), null);
  });

  it('finds exact optimal 1-to-1 casting assignment across collaborators', () => {
    const mkScore = (overall: number) => ({
      overall,
      pitchScore: overall,
      timbreScore: overall,
      brightnessScore: overall,
      pitchDiffSemitones: 0,
      confidence: 'high' as const,
      verdict: 'test',
      suggestedFx: { pitchSemitones: 0, eqLowDb: 0, eqHighDb: 0, presetId: 'clean' as const },
    });

    const collaborators = [
      { id: 'u1', name: 'Ania' },
      { id: 'u2', name: 'Bartek' },
      { id: 'u3', name: 'Celina' },
    ];
    const chars = [
      { key: 'rico', name: 'Rico' },
      { key: 'ivy', name: 'Ivy' },
      { key: 'sox', name: 'Sox' },
    ];
    const matrix = {
      u1: { rico: mkScore(40), ivy: mkScore(92), sox: mkScore(20) },
      u2: { rico: mkScore(88), ivy: mkScore(35), sox: mkScore(60) },
      u3: { rico: mkScore(55), ivy: mkScore(89), sox: mkScore(84) },
    };

    const assigned = computeBestCastAssignment(collaborators, chars, matrix);
    assert.equal(assigned.length, 3);
    const byCollab = new Map(assigned.map((a) => [a.collaboratorId, a.characterKey]));
    assert.equal(byCollab.get('u1'), 'ivy');
    assert.equal(byCollab.get('u2'), 'rico');
    assert.equal(byCollab.get('u3'), 'sox');
  });

  it('computes normalized waveform bars safely for empty and active buffers', () => {
    assert.equal(computeBarsFromMono(new Float32Array(0), 16).length, 16);
    const bars = computeBarsFromMono(synthVoice({ f0Hz: 200, durationSec: 0.5 }), 32);
    assert.equal(bars.length, 32);
    assert.ok(bars.some((b) => b > 0.5));
    assert.ok(bars.every((b) => b >= 0 && b <= 1));
  });

  it('provides full casting rosters for all 3 series and official Paws of Purity wiki portraits', () => {
    assert.equal(getCastingRosterForSeries('helluva-boss').length, HELLUVA_ROSTER.length);
    assert.equal(getCastingRosterForSeries('paws-of-purity').length, PAWS_ROSTER.length);
    assert.equal(inferCharacterKey('Blitzø'), 'blitzo');
    assert.equal(inferCharacterKey('Mal'), 'malachi');
    for (const ch of PAWS_ROSTER) {
      const url = getBuiltinCharacterPortraitUrl(ch.key);
      assert.ok(url?.startsWith('https://static.wikia.nocookie.net/'), `Expected wiki URL for ${ch.key}, got ${url}`);
    }
    assert.equal(getBuiltinCharacterPortraitUrl('Blitzø'), undefined);
  });
});

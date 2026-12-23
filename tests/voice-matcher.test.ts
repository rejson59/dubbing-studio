import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  compareAgainstProfile,
  compareVoiceFeatures,
  computeBarsFromMono,
  computeBestCastAssignment,
  extractVoiceFeatures,
} from '../src/lib/voiceMatcher.ts';
import {
  HAZBIN_ROSTER,
  HELLUVA_ROSTER,
  PAWS_ROSTER,
  getCastingRosterForSeries,
} from '../src/lib/hazbinRoster.ts';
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

  it('scores identical voices (even at different loudness) near 95-100% and far higher than mismatched voices', () => {
    const refVoice = extractVoiceFeatures(synthVoice({ f0Hz: 185, brightness: 0.72, gain: 0.85 }), 16000);
    const sameQuiet = extractVoiceFeatures(synthVoice({ f0Hz: 186, brightness: 0.72, gain: 0.25 }), 16000);
    const different = extractVoiceFeatures(synthVoice({ f0Hz: 96, brightness: 0.34, vibratoSemitones: 0.1, gain: 0.7 }), 16000);

    const highMatch = compareVoiceFeatures(sameQuiet, refVoice);
    const lowMatch = compareVoiceFeatures(different, refVoice);

    assert.equal(highMatch.mode, 'sample');
    assert.ok(highMatch.overall >= 90, `Expected same voice >= 90%, got ${highMatch.overall}%`);
    assert.ok(highMatch.overall > lowMatch.overall + 30, `Expected clear separation (${highMatch.overall} vs ${lowMatch.overall})`);
    assert.ok(lowMatch.suggestedFx.pitchSemitones > 6, 'Should suggest shifting low voice upward toward 185 Hz');
  });

  it('computes preliminary profile scores against Hazbin Hotel roster templates', () => {
    const alastor = HAZBIN_ROSTER.find((c) => c.key === 'alastor')!;
    const niffty = HAZBIN_ROSTER.find((c) => c.key === 'niffty')!;
    const husk = HAZBIN_ROSTER.find((c) => c.key === 'husk')!;

    const baritone = extractVoiceFeatures(synthVoice({ f0Hz: 108, brightness: 0.36 }), 16000);
    const soprano = extractVoiceFeatures(synthVoice({ f0Hz: 335, brightness: 0.84, vibratoSemitones: 2.0 }), 16000);

    const huskFit = compareAgainstProfile(baritone, husk);
    const nifftyMismatch = compareAgainstProfile(baritone, niffty);
    const nifftyFit = compareAgainstProfile(soprano, niffty);
    const alastorProfile = compareAgainstProfile(baritone, alastor);

    assert.equal(huskFit.mode, 'profile');
    assert.ok(huskFit.overall > nifftyMismatch.overall + 25, `Baritone should fit Husk (${huskFit.overall}%) >> Niffty (${nifftyMismatch.overall}%)`);
    assert.ok(nifftyFit.overall > huskFit.overall - 20 && nifftyFit.overall >= 70, `Soprano should fit Niffty well, got ${nifftyFit.overall}%`);
    assert.ok(alastorProfile.overall >= 0 && alastorProfile.overall <= 100);
  });

  it('finds exact optimal 1-to-1 casting assignment across collaborators', () => {
    const mkScore = (overall: number) => ({
      overall,
      pitchScore: overall,
      timbreScore: overall,
      rangeScore: overall,
      brightnessScore: overall,
      dynamicsScore: overall,
      pitchDiffSemitones: 0,
      confidence: 'high' as const,
      mode: 'sample' as const,
      verdict: 'test',
      suggestedFx: { pitchSemitones: 0, eqLowDb: 0, eqHighDb: 0, presetId: 'clean' as const },
    });

    const collaborators = [
      { id: 'u1', name: 'Ania' },
      { id: 'u2', name: 'Bartek' },
      { id: 'u3', name: 'Celina' },
    ];
    const chars = [
      { key: 'alastor', name: 'Alastor' },
      { key: 'charlie', name: 'Charlie' },
      { key: 'husk', name: 'Husk' },
    ];
    const matrix = {
      u1: { alastor: mkScore(40), charlie: mkScore(92), husk: mkScore(20) },
      u2: { alastor: mkScore(88), charlie: mkScore(35), husk: mkScore(60) },
      u3: { alastor: mkScore(55), charlie: mkScore(89), husk: mkScore(84) },
    };

    const assigned = computeBestCastAssignment(collaborators, chars, matrix);
    assert.equal(assigned.length, 3);
    const byCollab = new Map(assigned.map((a) => [a.collaboratorId, a.characterKey]));
    assert.equal(byCollab.get('u1'), 'charlie');
    assert.equal(byCollab.get('u2'), 'alastor');
    assert.equal(byCollab.get('u3'), 'husk');
  });

  it('computes normalized waveform bars safely for empty and active buffers', () => {
    assert.equal(computeBarsFromMono(new Float32Array(0), 16).length, 16);
    const bars = computeBarsFromMono(synthVoice({ f0Hz: 200, durationSec: 0.5 }), 32);
    assert.equal(bars.length, 32);
    assert.ok(bars.some((b) => b > 0.5));
    assert.ok(bars.every((b) => b >= 0 && b <= 1));
  });

  it('provides full casting rosters for all 3 series and official Paws of Purity wiki portraits', () => {
    assert.equal(getCastingRosterForSeries('hazbin-hotel').length, HAZBIN_ROSTER.length);
    assert.equal(getCastingRosterForSeries('helluva-boss').length, HELLUVA_ROSTER.length);
    assert.equal(getCastingRosterForSeries('paws-of-purity').length, PAWS_ROSTER.length);
    assert.equal(inferCharacterKey('Blitzø'), 'blitzo');
    assert.equal(inferCharacterKey('Charlie Morningstar'), 'charlie');
    for (const ch of PAWS_ROSTER) {
      const url = getBuiltinCharacterPortraitUrl(ch.key);
      assert.ok(url?.startsWith('https://static.wikia.nocookie.net/'), `Expected wiki URL for ${ch.key}, got ${url}`);
    }
    assert.equal(getBuiltinCharacterPortraitUrl('Alastor'), undefined);
  });

  it('scores multi-feature profiles with reasons/cautions and rewards FX strategy on shifted pitch', () => {
    const lowGravelly = extractVoiceFeatures(
      synthVoice({ f0Hz: 112, durationSec: 5, sampleRate: 48000, brightness: 0.35, vibratoSemitones: 0.8 }),
      48000,
    );
    const husk = HAZBIN_ROSTER.find((c) => c.key === 'husk')!;
    const niffty = HAZBIN_ROSTER.find((c) => c.key === 'niffty')!;
    const natHusk = compareAgainstProfile(lowGravelly, husk, { strategy: 'natural' });
    const natNiffty = compareAgainstProfile(lowGravelly, niffty, { strategy: 'natural' });

    assert.ok(natHusk.overall > natNiffty.overall + 25, `Expected Husk >> Niffty (${natHusk.overall} vs ${natNiffty.overall})`);
    assert.ok(typeof natHusk.textureScore === 'number' && typeof natHusk.energyScore === 'number');
    assert.ok((natHusk.reasons?.length ?? 0) > 0);
    assert.equal(natHusk.matchStrategy, 'natural');

    // Voice ~3 semitones below Charlie's min should score higher with FX pitch flexibility
    const borderline = extractVoiceFeatures(
      synthVoice({ f0Hz: 178, durationSec: 4.5, sampleRate: 48000, brightness: 0.72 }),
      48000,
    );
    const charlie = HAZBIN_ROSTER.find((c) => c.key === 'charlie')!;
    const nat = compareAgainstProfile(borderline, charlie, { strategy: 'natural' });
    const fx = compareAgainstProfile(borderline, charlie, { strategy: 'with_fx' });
    assert.ok(fx.overall >= nat.overall, `Expected with_fx >= natural (${fx.overall} vs ${nat.overall})`);
    assert.equal(fx.matchStrategy, 'with_fx');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractVoiceFeatures,
} from '../src/lib/voiceMatcher.ts';
import {
  selectCleanReferenceCues,
} from '../src/lib/castingRefExtractor.ts';
import { buildPawsOfPurityPilotData } from '../src/lib/pawsOfPurityPilotScript.ts';
import { PAWS_ROSTER } from '../src/lib/castRoster.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';

function synthVoice(opts: {
  f0Hz: number;
  durationSec?: number;
  sampleRate?: number;
  brightness?: number;
  vibratoSemitones?: number;
  ampModHz?: number;
  gain?: number;
  noiseLevel?: number;
  seed?: number;
  tiltHighBoost?: number;
}): Float32Array {
  const sr = opts.sampleRate ?? 16000;
  const dur = opts.durationSec ?? 2.8;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const bright = opts.brightness ?? 0.65;
  const vib = opts.vibratoSemitones ?? 0.55;
  const modHz = opts.ampModHz ?? 3.1;
  const gain = opts.gain ?? 0.5;
  const noise = opts.noiseLevel ?? 0;
  let rng = opts.seed ?? 1337;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 0xffffffff - 0.5;
  };

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const fInst = opts.f0Hz * Math.pow(2, (vib * Math.sin(2 * Math.PI * 2.1 * t)) / 12);
    phase += (2 * Math.PI * fInst) / sr;
    let s = 0;
    const maxHarm = Math.min(12, Math.floor((sr * 0.42) / Math.max(40, opts.f0Hz)));
    for (let h = 1; h <= maxHarm; h++) {
      const tilt = opts.tiltHighBoost ? Math.pow(1 + opts.tiltHighBoost, Math.min(4, h - 1) * 0.3) : 1;
      const amp = (Math.pow(bright, h - 1) / Math.pow(h, 0.72)) * tilt;
      s += amp * Math.sin(h * phase);
    }
    const env = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * modHz * t), 1.35);
    out[i] = Math.max(-0.98, Math.min(0.98, s * 0.36 * env * gain + rand() * noise));
  }
  return out;
}

describe('Casting v2 acoustic engine (YIN + voiced-only MFCC + channel robustness)', () => {
  it('tracks F0 accurately even with background noise and sub-bass hum', () => {
    const sr = 16000;
    const clean = synthVoice({ f0Hz: 112, brightness: 0.44, noiseLevel: 0.08, seed: 42 });
    // Add 45 Hz rumble (mimics bass music bleed in MP4)
    for (let i = 0; i < clean.length; i++) {
      clean[i] = Math.max(-0.98, Math.min(0.98, clean[i] + 0.14 * Math.sin((2 * Math.PI * 45 * i) / sr)));
    }
    const feat = extractVoiceFeatures(clean, sr);
    assert.equal(feat.version, 2);
    assert.ok(Math.abs(feat.f0MedianHz - 112) < 10, `Expected ~112 Hz, got ${feat.f0MedianHz}`);
    assert.ok((feat.sampleQuality ?? 0) > 0.35);
    assert.equal(feat.mfccStd12?.length, 12);
    assert.equal(feat.logMelDb12?.length, 12);
  });

  it('selects clean non-overlapping reference cues across all 7 main Paws of Purity pilot roles', () => {
    const pilot = buildPawsOfPurityPilotData();
    const selections = selectCleanReferenceCues(
      { characters: pilot.characters, cues: pilot.cues },
      PAWS_ROSTER,
      { maxCuesPerChar: 8 },
    );
    const byKey = new Map(selections.map((s) => [s.characterKey, s.cues]));
    for (const key of ['mylo', 'sox', 'ivy', 'malachi', 'shiloh', 'rico', 'mr-howl']) {
      const cues = byKey.get(key) ?? [];
      assert.ok(cues.length >= 3, `Expected >= 3 clean cues for ${key}, got ${cues.length}`);
      for (const c of cues) {
        assert.ok(c.durationSec >= 1.25 && c.durationSec <= 10.5);
      }
    }
  });

  it('does not take songs as the voice of a character', () => {
    const data = buildPawsOfPurityPilotData();
    const selections = selectCleanReferenceCues(data as unknown as DubbingProject, PAWS_ROSTER, { maxCuesPerChar: 100 });
    assert.ok(selections.some((s) => s.characterKey === 'malachi'));
    assert.ok(selections.every((s) => s.cues.every((c) => c.voiceNote !== 'Śpiew')));
  });
});

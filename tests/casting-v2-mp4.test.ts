import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateVoiceFeatures,
  compareAgainstProfile,
  compareVoiceFeatures,
  computeBestCastAssignment,
  extractVoiceFeatures,
} from '../src/lib/voiceMatcher.ts';
import {
  extractCharacterRefsFromMono16k,
  selectCleanReferenceCues,
} from '../src/lib/castingRefExtractor.ts';
import { buildPawsOfPurityPilotData } from '../src/lib/pawsOfPurityPilotScript.ts';
import { PAWS_ROSTER } from '../src/lib/hazbinRoster.ts';
import { cloneVoicePreset } from '../src/lib/voicePresets.ts';
import type { DubCue, DubbingProject } from '../src/types/dubbing.ts';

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

  it('stays robust across headset EQ tilt vs MP4 reference and explains matches in Polish', () => {
    const ref = extractVoiceFeatures(synthVoice({ f0Hz: 185, brightness: 0.65, gain: 0.85 }), 16000);
    const sameWithEqAndNoise = extractVoiceFeatures(
      synthVoice({ f0Hz: 188, brightness: 0.68, tiltHighBoost: 0.35, gain: 0.35, noiseLevel: 0.04, seed: 7 }),
      16000,
    );
    const wrongSpeaker = extractVoiceFeatures(synthVoice({ f0Hz: 96, brightness: 0.34, gain: 0.7 }), 16000);

    const good = compareVoiceFeatures(sameWithEqAndNoise, ref, 'clean', { strategy: 'natural' });
    const bad = compareVoiceFeatures(wrongSpeaker, ref, 'clean', { strategy: 'natural' });
    const badWithFx = compareVoiceFeatures(wrongSpeaker, ref, 'clean', { strategy: 'with_fx' });

    assert.ok(good.overall >= 72, `Expected same speaker with EQ shift & noise >= 72%, got ${good.overall}%`);
    assert.ok(good.overall > bad.overall + 25, `Expected strong separation: ${good.overall} vs ${bad.overall}`);
    assert.ok(badWithFx.overall > bad.overall, 'with_fx mode should boost pitch-shifted match in sample mode too');
    assert.ok((good.reasons?.length ?? 0) > 0, 'Should explain why voice matches in sample mode');
    assert.ok((bad.cautions?.length ?? 0) > 0, 'Should explain pitch mismatch caution in sample mode');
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

  it('extracts multi-segment MP4 references, drops bad outlier cues, and casts 3 actors 100% accurately', () => {
    const sr = 16000;
    const totalSec = 80;
    const episodeMono = new Float32Array(sr * totalSec);

    const writeSeg = (startSec: number, pcm: Float32Array) => {
      const idx = Math.floor(startSec * sr);
      episodeMono.set(pcm.subarray(0, Math.min(pcm.length, episodeMono.length - idx)), idx);
    };

    const chars = [
      { id: 'c-howl', name: 'Mr. Howl', role: 'Nadzorca', color: '#d8c0c3', avatarEmoji: '👁️', defaultVoicePreset: 'boss' as const, demoPitchHz: 110, muted: false, solo: false, volume: 1, pan: 0, armed: false },
      { id: 'c-mylo', name: 'Mylo Weathers', role: 'Bohater', color: '#e35b64', avatarEmoji: '🐱', defaultVoicePreset: 'clean' as const, demoPitchHz: 192, muted: false, solo: false, volume: 1, pan: 0, armed: false },
      { id: 'c-ivy', name: 'Ivy Evergreen', role: 'Bohaterka', color: '#63e6be', avatarEmoji: '🌿', defaultVoicePreset: 'clean' as const, demoPitchHz: 268, muted: false, solo: false, volume: 1, pan: 0, armed: false },
    ];

    const mkCue = (id: string, characterId: string, startSec: number, dur: number, text: string): DubCue => ({
      id,
      characterId,
      text,
      startSec,
      durationSec: dur,
      pauseAfterSec: 0.2,
      emotion: 'neutral',
      takes: [],
      trimStart: 0,
      trimEnd: 0,
      fadeInSec: 0.02,
      fadeOutSec: 0.04,
      clipGain: 1,
      voiceEffects: cloneVoicePreset('clean'),
    });

    const cues: DubCue[] = [
      // Mr. Howl (108 Hz) + 1 intentionally corrupted/wrong-pitch outlier cue
      mkCue('h1', 'c-howl', 2, 3.0, 'Witajcie w programie Clean Slate moi drodzy.'),
      mkCue('h2', 'c-howl', 20, 3.0, 'Wszystko co było wcześniej przestaje mieć znaczenie.'),
      mkCue('h3', 'c-howl', 40, 3.0, 'Zasady są bardzo proste i należy ich przestrzegać.'),
      // Mylo (192 Hz)
      mkCue('m1', 'c-mylo', 8, 3.0, 'Nie wiem czy naprawdę dam radę zacząć od nowa.'),
      mkCue('m2', 'c-mylo', 28, 3.0, 'Ale muszę spróbować zanim będzie za późno.'),
      mkCue('m3', 'c-mylo', 48, 3.0, 'Trzymajmy się razem i nie dajmy się rozdzielić.'),
      // Ivy (268 Hz)
      mkCue('i1', 'c-ivy', 14, 3.0, 'Spokojnie trzymaj się blisko przy wyjściu.'),
      mkCue('i2', 'c-ivy', 34, 3.0, 'Razem znajdziemy drogę z tego dziwnego budynku.'),
      mkCue('i3', 'c-ivy', 56, 3.0, 'Chyba widzę światło na końcu korytarza.'),
    ];

    writeSeg(2, synthVoice({ f0Hz: 108, durationSec: 3.0, brightness: 0.36 }));
    writeSeg(20, synthVoice({ f0Hz: 110, durationSec: 3.0, brightness: 0.38 }));
    // Outlier cue (wrong speaker pitched at 285 Hz) — must be rejected by median F0 outlier filter!
    writeSeg(40, synthVoice({ f0Hz: 285, durationSec: 3.0, brightness: 0.85 }));

    writeSeg(8, synthVoice({ f0Hz: 192, durationSec: 3.0, brightness: 0.62 }));
    writeSeg(28, synthVoice({ f0Hz: 196, durationSec: 3.0, brightness: 0.64 }));
    writeSeg(48, synthVoice({ f0Hz: 188, durationSec: 3.0, brightness: 0.61 }));

    writeSeg(14, synthVoice({ f0Hz: 268, durationSec: 3.0, brightness: 0.78 }));
    writeSeg(34, synthVoice({ f0Hz: 264, durationSec: 3.0, brightness: 0.76 }));
    writeSeg(56, synthVoice({ f0Hz: 272, durationSec: 3.0, brightness: 0.80 }));

    const refs = extractCharacterRefsFromMono16k(
      episodeMono,
      sr,
      { characters: chars, cues } as Pick<DubbingProject, 'characters' | 'cues'>,
      PAWS_ROSTER,
    );

    assert.equal(refs.length, 3);
    const refByKey = new Map(refs.map((r) => [r.characterKey, r]));
    const howlRef = refByKey.get('mr-howl')!;
    assert.ok(Math.abs(howlRef.features.f0MedianHz - 109) < 12, `Howl ref F0 should ignore 285 Hz outlier, got ${howlRef.features.f0MedianHz}`);
    assert.equal(howlRef.rejectedCues, 1, 'Should reject the 285 Hz outlier cue');
    assert.equal(howlRef.features.segmentCount, 2);

    // Audition 3 actors with slightly different pitch/EQ than the original MP4
    const actors = [
      { id: 'a1', name: 'Kuba', feat: extractVoiceFeatures(synthVoice({ f0Hz: 112, brightness: 0.40, tiltHighBoost: 0.2 }), sr) },
      { id: 'a2', name: 'Bartek', feat: extractVoiceFeatures(synthVoice({ f0Hz: 190, brightness: 0.60, tiltHighBoost: 0.2 }), sr) },
      { id: 'a3', name: 'Ania', feat: extractVoiceFeatures(synthVoice({ f0Hz: 265, brightness: 0.76, tiltHighBoost: 0.2 }), sr) },
    ];

    const matrix: Record<string, Record<string, ReturnType<typeof compareVoiceFeatures>>> = {};
    for (const actor of actors) {
      matrix[actor.id] = {};
      for (const r of refs) {
        matrix[actor.id][r.characterKey] = compareVoiceFeatures(actor.feat, r.features, 'clean');
      }
    }

    const best = computeBestCastAssignment(
      actors.map((a) => ({ id: a.id, name: a.name })),
      refs.map((r) => ({ key: r.characterKey, name: r.characterName })),
      matrix,
    );
    const assigned = new Map(best.map((b) => [b.collaboratorName, b.characterKey]));
    assert.equal(assigned.get('Kuba'), 'mr-howl');
    assert.equal(assigned.get('Bartek'), 'mylo');
    assert.equal(assigned.get('Ania'), 'ivy');

    // Profile mode sanity check: low dark voice matches Mr. Howl >> Ivy
    const howlProfile = PAWS_ROSTER.find((c) => c.key === 'mr-howl')!;
    const ivyProfile = PAWS_ROSTER.find((c) => c.key === 'ivy')!;
    assert.ok(compareAgainstProfile(actors[0].feat, howlProfile).overall > compareAgainstProfile(actors[0].feat, ivyProfile).overall + 25);

    // Aggregate helper preserves segmentCount
    const agg = aggregateVoiceFeatures([refByKey.get('mylo')!.features, refByKey.get('mylo')!.features]);
    assert.equal(agg.version, 2);
    assert.equal(agg.segmentCount, 2);
  });
});

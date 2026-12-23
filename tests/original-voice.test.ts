import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describeFx, dropOldPresets, matchToOriginal, remainingPitchGap } from '../src/lib/originalVoice.ts';
import { cloneVoicePreset } from '../src/lib/voicePresets.ts';
import type { DubbingProject, VoiceFeatures } from '../src/types/dubbing.ts';

const voice = (f0MedianHz: number, logMelDb12 = Array(12).fill(-30)) => ({ f0MedianHz, logMelDb12 }) as VoiceFeatures;

describe('originalVoice', () => {
  it('changes nothing when the voices are the same', () => {
    const fx = matchToOriginal(voice(200), voice(200), 'Rico');
    assert.deepEqual([fx.pitchSemitones, fx.eqLowDb, fx.eqMidDb, fx.eqHighDb], [0, 0, 0, 0]);
    assert.equal(fx.presetId, 'matched');
    assert.equal(fx.matchedTo, 'Rico');
    assert.equal(describeFx(fx), 'bez zmian');
  });

  it('moves the pitch towards the original, but only as far as it sounds natural', () => {
    assert.equal(matchToOriginal(voice(200), voice(200 * 2 ** (2 / 12))).pitchSemitones, 2);
    assert.equal(matchToOriginal(voice(100), voice(235)).pitchSemitones, 4);
    assert.equal(matchToOriginal(voice(235), voice(100)).pitchSemitones, -4);
    assert.ok(Math.abs(remainingPitchGap(voice(100), voice(200)) - 8) < 1e-9);
  });

  it('brightens a dark voice for a bright character, whatever the volume of the recording', () => {
    const bright = Array.from({ length: 12 }, (_, i) => -40 + i);
    const fx = matchToOriginal(voice(200), voice(200, bright));
    assert.ok(fx.eqHighDb > 0 && fx.eqLowDb < 0);
    assert.deepEqual(matchToOriginal(voice(200), voice(200, bright.map((v) => v + 15))), fx);
  });

  it('clears old presets only from cues nobody has recorded', () => {
    const old = { ...cloneVoicePreset('clean'), presetId: 'radio' };
    const project = { cues: [{ id: 'a', takes: [], voiceEffects: old }, { id: 'b', takes: [{}], voiceEffects: old }] } as unknown as DubbingProject;
    const next = dropOldPresets(project);
    assert.deepEqual(next.cues.map((c) => c.voiceEffects.presetId), ['clean', 'radio']);
    assert.equal(dropOldPresets(next), next);
  });
});

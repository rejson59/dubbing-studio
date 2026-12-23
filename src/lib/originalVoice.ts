import type { DubbingProject, DubCharacter, VoiceEffectSettings, VoiceFeatures } from '../types/dubbing';
import { cloneVoicePreset, DEFAULT_VOICE_EFFECTS } from './voicePresets.ts';

/** Shifting a voice further than this makes it sound processed. */
export const MAX_NATURAL_SHIFT = 4;
/** The rest of the difference comes from music under the original and from another microphone. */
const EQ_STRENGTH = 0.6;
const MAX_EQ_DB = 5;

const toMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const toHz = (mel: number) => 700 * (10 ** (mel / 2595) - 1);

/** Frequencies of the 12 values of `logMelDb12` (16 mel bands from 90 to 4800 Hz, read at 12 points). */
export const MEL_POINTS_HZ = Array.from({ length: 12 }, (_, i) => {
  const [lo, hi] = [toMel(90), toMel(4800)];
  return toHz(lo + ((hi - lo) * (1 + (i * 15) / 11)) / 17);
});

function valueAt(curve: readonly number[], hz: number): number {
  if (hz <= MEL_POINTS_HZ[0]) return curve[0];
  for (let i = 1; i < curve.length; i++) {
    if (hz > MEL_POINTS_HZ[i]) continue;
    const share = (hz - MEL_POINTS_HZ[i - 1]) / (MEL_POINTS_HZ[i] - MEL_POINTS_HZ[i - 1]);
    return curve[i - 1] + (curve[i] - curve[i - 1]) * share;
  }
  return curve[curve.length - 1];
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const limit = (v: number, max: number) => Math.round(Math.max(-max, Math.min(max, v)) * 2) / 2 || 0;

/**
 * Sound settings that move an actor's voice towards the original voice of a character.
 * Both sides are measured, so the same role gives different settings for different actors.
 */
export function matchToOriginal(actor: VoiceFeatures, original: VoiceFeatures, name?: string): VoiceEffectSettings {
  const difference = 12 * Math.log2(Math.max(40, original.f0MedianHz) / Math.max(40, actor.f0MedianHz));
  const pitchSemitones = limit(difference, MAX_NATURAL_SHIFT);
  const fx: VoiceEffectSettings = {
    ...DEFAULT_VOICE_EFFECTS,
    presetId: 'matched',
    pitchSemitones,
    eqLowDb: 0,
    eqMidDb: 0,
    eqHighDb: 0,
    eqAirDb: 0,
    ...(name ? { matchedTo: name } : {}),
  };
  const [from, to] = [actor.logMelDb12, original.logMelDb12];
  if (from?.length !== 12 || to?.length !== 12) return fx;

  // The pitch shift moves the whole spectrum, so compare with the voice as it will sound after it.
  const ratio = 2 ** (pitchSemitones / 12);
  const gaps = MEL_POINTS_HZ.map((hz, i) => ({ hz, db: to[i] - valueAt(from, hz / ratio) }));
  const level = mean(gaps.map((g) => g.db));
  const band = (min: number, max: number) =>
    limit((mean(gaps.filter((g) => g.hz >= min && g.hz < max).map((g) => g.db)) - level) * EQ_STRENGTH, MAX_EQ_DB);
  return { ...fx, eqLowDb: band(0, 270), eqMidDb: band(270, 900), eqHighDb: band(1900, 5000) };
}

/** How far the voice still is after the shift, in semitones. */
export function remainingPitchGap(actor: VoiceFeatures, original: VoiceFeatures): number {
  const difference = Math.abs(12 * Math.log2(original.f0MedianHz / Math.max(40, actor.f0MedianHz)));
  return Math.max(0, difference - MAX_NATURAL_SHIFT);
}

const signed = (v: number) => `${v > 0 ? '+' : ''}${String(v).replace('.', ',')}`;

/** e.g. "wysokość +2 półt., dół −1 dB" */
export function describeFx(fx: VoiceEffectSettings): string {
  const parts = [
    fx.pitchSemitones ? `wysokość ${signed(fx.pitchSemitones)} półt.` : '',
    fx.eqLowDb ? `dół ${signed(fx.eqLowDb)} dB` : '',
    fx.eqMidDb ? `środek ${signed(fx.eqMidDb)} dB` : '',
    fx.eqHighDb ? `góra ${signed(fx.eqHighDb)} dB` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ').replace(/-/g, '−') : 'bez zmian';
}

/** Sound of a new cue of this character. */
export function characterFx(character: Pick<DubCharacter, 'voiceFx'> | undefined): VoiceEffectSettings {
  return character?.voiceFx ? { ...character.voiceFx } : cloneVoicePreset('clean');
}

const CURRENT = new Set(['original', 'clean', 'matched']);

/**
 * Old templates gave roles ready-made effects (e.g. a radio filter for Rico). Cues without a recording
 * go back to the natural voice; recorded ones keep their sound, because someone may have chosen it.
 */
export function dropOldPresets(project: DubbingProject): DubbingProject {
  const old = (c: DubbingProject['cues'][number]) => c.takes.length === 0 && !CURRENT.has(c.voiceEffects.presetId);
  if (!project.cues.some(old)) return project;
  return { ...project, cues: project.cues.map((c) => (old(c) ? { ...c, voiceEffects: cloneVoicePreset('clean') } : c)) };
}

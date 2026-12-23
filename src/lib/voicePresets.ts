import type { CustomVoicePreset, ReverbRoom, VoiceEffectSettings, VoicePresetId } from '../types/dubbing';

export const DEFAULT_VOICE_EFFECTS: VoiceEffectSettings = {
  presetId: 'clean',
  pitchSemitones: 0,
  speed: 1,
  gain: 1.05,
  noiseGate: true,
  compressor: true,
  normalize: true,
  studioEnhance: true,
  deEsser: true,
  eqLowDb: 1.5,
  eqMidDb: -2.2,
  eqHighDb: 2.4,
  eqAirDb: 1.8,
  echoAmount: 0,
  echoTimeSec: 0.19,
  reverbAmount: 0,
  reverbRoom: 'room',
  filterMode: 'none',
  subLayer: false,
  bypass: false,
};

const mk = (patch: Partial<VoiceEffectSettings> & { presetId: VoicePresetId }): VoiceEffectSettings => ({
  ...DEFAULT_VOICE_EFFECTS,
  ...patch,
});

export const VOICE_PRESETS: Record<
  'original' | 'clean',
  { label: string; desc: string; settings: VoiceEffectSettings }
> = {
  original: {
    label: 'Bez obróbki',
    desc: 'Nagranie dokładnie takie, jak z mikrofonu',
    settings: mk({
      presetId: 'original',
      gain: 1,
      noiseGate: false,
      compressor: false,
      normalize: false,
      studioEnhance: false,
      deEsser: false,
      eqLowDb: 0,
      eqMidDb: 0,
      eqHighDb: 0,
      eqAirDb: 0,
    }),
  },
  clean: {
    label: 'Naturalny',
    desc: 'Naturalny głos z lekkim EQ, de-esserem i bramką szumów',
    settings: mk({ presetId: 'clean' }),
  },
};

export const REVERB_ROOMS: Record<ReverbRoom, { label: string; duration: number; decay: number }> = {
  room: { label: 'Pokój', duration: 0.55, decay: 3.4 },
  bathroom: { label: 'Łazienka', duration: 0.78, decay: 2.3 },
  hall: { label: 'Hala', duration: 1.65, decay: 2.0 },
  cathedral: { label: 'Katedra', duration: 2.6, decay: 1.6 },
  flashback: { label: 'Flashback', duration: 1.3, decay: 2.4 },
};

export function cloneVoicePreset(id: 'original' | 'clean'): VoiceEffectSettings {
  return { ...(VOICE_PRESETS[id].settings) };
}

export const VOICE_BANK_KEY = 'dubbing_studio_custom_voice_presets_v1';
const MAX_PRESETS = 24;

export function normalizeVoiceEffects(raw: Partial<VoiceEffectSettings> | null | undefined): VoiceEffectSettings {
  const s = raw ?? {};
  const clamp = (v: unknown, min: number, max: number, fb: number) =>
    Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : fb));
  return {
    presetId: s.presetId === 'original' || s.presetId === 'matched' ? s.presetId : 'clean',
    pitchSemitones: clamp(s.pitchSemitones, -12, 12, 0),
    speed: clamp(s.speed, 0.65, 1.5, 1),
    gain: clamp(s.gain, 0.2, 2.5, 1.05),
    noiseGate: s.noiseGate ?? true,
    compressor: s.compressor ?? true,
    normalize: s.normalize ?? true,
    studioEnhance: s.studioEnhance ?? true,
    deEsser: s.deEsser ?? true,
    eqLowDb: clamp(s.eqLowDb, -9, 9, 0),
    eqMidDb: clamp(s.eqMidDb, -9, 9, 0),
    eqHighDb: clamp(s.eqHighDb, -9, 9, 0),
    eqAirDb: clamp(s.eqAirDb, -6, 8, 0),
    echoAmount: clamp(s.echoAmount, 0, 0.85, 0),
    echoTimeSec: clamp(s.echoTimeSec, 0.06, 0.45, 0.19),
    reverbAmount: clamp(s.reverbAmount, 0, 0.85, 0),
    reverbRoom: (s.reverbRoom && REVERB_ROOMS[s.reverbRoom] ? s.reverbRoom : 'room') as ReverbRoom,
    filterMode: s.filterMode ?? 'none',
    subLayer: Boolean(s.subLayer),
    bypass: Boolean(s.bypass),
    ...(s.matchedTo ? { matchedTo: s.matchedTo } : {}),
  };
}

export function loadCustomVoicePresets(): CustomVoicePreset[] {
  try {
    const raw = localStorage.getItem(VOICE_BANK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string' && x.effects)
      .map((x) => ({
        id: x.id,
        name: x.name.trim().slice(0, 32) || 'Własne brzmienie',
        createdAt: Number(x.createdAt) || Date.now(),
        effects: normalizeVoiceEffects(x.effects),
      }))
      .slice(0, MAX_PRESETS);
  } catch {
    return [];
  }
}

export function saveCustomVoicePresets(list: CustomVoicePreset[]): void {
  try {
    localStorage.setItem(VOICE_BANK_KEY, JSON.stringify(list.slice(0, MAX_PRESETS)));
  } catch {
    /* ignore storage quota */
  }
}

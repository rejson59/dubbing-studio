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
  VoicePresetId,
  { label: string; desc: string; category: 'studio' | 'character' | 'fx'; settings: VoiceEffectSettings }
> = {
  original: {
    label: 'Oryginalny',
    desc: 'Czyste nagranie bez żadnej obróbki (bypass)',
    category: 'studio',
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
    label: 'Czysty (YouTube)',
    desc: 'Naturalny głos z lekkim EQ, de-esserem i bramką szumów',
    category: 'studio',
    settings: mk({ presetId: 'clean' }),
  },
  studio_pro: {
    label: 'Studio Pro (USB)',
    desc: 'Radiowe brzmienie pod mikrofon pojemnościowy/USB: ciepły dół, zero dudnienia, jasna prezencja',
    category: 'studio',
    settings: mk({
      presetId: 'studio_pro',
      gain: 1.12,
      eqLowDb: 2.6,
      eqMidDb: -3.5,
      eqHighDb: 3.4,
      eqAirDb: 2.8,
    }),
  },
  boss: {
    label: 'Szef / Bas',
    desc: 'Niższy, grubszy, autorytatywny ton (−4 st)',
    category: 'character',
    settings: mk({ presetId: 'boss', pitchSemitones: -4, speed: 0.96, gain: 1.15, reverbAmount: 0.08, eqLowDb: 3.5 }),
  },
  seba: {
    label: 'Blokowisko / Niski',
    desc: 'Ciężki głos (−5 st)',
    category: 'character',
    settings: mk({ presetId: 'seba', pitchSemitones: -5, speed: 0.94, gain: 1.18, reverbAmount: 0.12 }),
  },
  buddy: {
    label: 'Ziomek (+2 st)',
    desc: 'Żywszy, nieco wyższy głos kumpla',
    category: 'character',
    settings: mk({ presetId: 'buddy', pitchSemitones: 2, speed: 1.05, eqHighDb: 2.8 }),
  },
  high: {
    label: 'Kobieta / Wyższy',
    desc: 'Wyższa barwa głosu (+5 st)',
    category: 'character',
    settings: mk({ presetId: 'high', pitchSemitones: 5, speed: 1.03, eqLowDb: -1.5, eqAirDb: 2.6 }),
  },
  chipmunk: {
    label: 'Wiewiórka / Panika',
    desc: 'Komicznie wysoki głos (+8 st)',
    category: 'character',
    settings: mk({ presetId: 'chipmunk', pitchSemitones: 8, speed: 1.14 }),
  },
  demon: {
    label: 'Demon / Sub',
    desc: 'Mroczny głos (−7 st) + oktawa w dół i katedralny pogłos',
    category: 'character',
    settings: mk({
      presetId: 'demon',
      pitchSemitones: -7,
      speed: 0.92,
      gain: 1.25,
      echoAmount: 0.16,
      reverbAmount: 0.38,
      reverbRoom: 'cathedral',
      subLayer: true,
    }),
  },
  phone: {
    label: 'Przez telefon',
    desc: 'Wąskie pasmo telefoniczne + lekkie przesterowanie',
    category: 'fx',
    settings: mk({ presetId: 'phone', filterMode: 'phone', gain: 1.25, studioEnhance: false, deEsser: false }),
  },
  megaphone: {
    label: 'Megafon',
    desc: 'Głośnik / megafon z krótkim echem',
    category: 'fx',
    settings: mk({
      presetId: 'megaphone',
      filterMode: 'megaphone',
      gain: 1.32,
      echoAmount: 0.22,
      reverbAmount: 0.24,
      reverbRoom: 'hall',
      studioEnhance: false,
      deEsser: false,
    }),
  },
  radio: {
    label: 'Radio policyjne',
    desc: 'Szorstkie krótkofalówkowe pasmo',
    category: 'fx',
    settings: mk({
      presetId: 'radio',
      filterMode: 'radio',
      gain: 1.25,
      echoAmount: 0.08,
      studioEnhance: false,
      deEsser: false,
    }),
  },
  robot: {
    label: 'Robot / Cyber',
    desc: 'Metaliczna modulacja pierścieniowa',
    category: 'fx',
    settings: mk({ presetId: 'robot', filterMode: 'robot', gain: 1.15, reverbAmount: 0.12 }),
  },
  muffled: {
    label: 'Za ścianą',
    desc: 'Stłumiony głos z sąsiedniego pokoju',
    category: 'fx',
    settings: mk({ presetId: 'muffled', filterMode: 'muffled', reverbAmount: 0.22, studioEnhance: false, deEsser: false }),
  },
  thought: {
    label: 'Myśli / Flashback',
    desc: 'Miękki pogłos i przestrzenne echo',
    category: 'fx',
    settings: mk({
      presetId: 'thought',
      speed: 0.98,
      echoAmount: 0.28,
      echoTimeSec: 0.24,
      reverbAmount: 0.52,
      reverbRoom: 'flashback',
    }),
  },
  hall: {
    label: 'Hala / Stadion',
    desc: 'Duża sala z mocnym odbiciem',
    category: 'fx',
    settings: mk({ presetId: 'hall', reverbAmount: 0.55, reverbRoom: 'hall', echoAmount: 0.18, echoTimeSec: 0.28 }),
  },
  fast_chaos: {
    label: 'Szybki słowotok',
    desc: 'Przyspieszenie 1.3× bez zamiany na bełkot',
    category: 'fx',
    settings: mk({ presetId: 'fast_chaos', pitchSemitones: 1, speed: 1.3, gain: 1.1 }),
  },
};

export const REVERB_ROOMS: Record<ReverbRoom, { label: string; duration: number; decay: number }> = {
  room: { label: 'Pokój', duration: 0.55, decay: 3.4 },
  bathroom: { label: 'Łazienka', duration: 0.78, decay: 2.3 },
  hall: { label: 'Hala', duration: 1.65, decay: 2.0 },
  cathedral: { label: 'Katedra', duration: 2.6, decay: 1.6 },
  flashback: { label: 'Flashback', duration: 1.3, decay: 2.4 },
};

export function cloneVoicePreset(id: VoicePresetId): VoiceEffectSettings {
  return { ...(VOICE_PRESETS[id]?.settings ?? DEFAULT_VOICE_EFFECTS) };
}

export const VOICE_BANK_KEY = 'dubbing_studio_custom_voice_presets_v1';
const MAX_PRESETS = 24;

export function normalizeVoiceEffects(raw: Partial<VoiceEffectSettings> | null | undefined): VoiceEffectSettings {
  const s = raw ?? {};
  const clamp = (v: unknown, min: number, max: number, fb: number) =>
    Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : fb));
  return {
    presetId: (s.presetId && VOICE_PRESETS[s.presetId] ? s.presetId : 'clean') as VoicePresetId,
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

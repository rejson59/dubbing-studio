import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildRolePackFilename,
  buildRolePackText,
  EMOTION_LABELS_PL,
} from '../src/lib/rolePack.ts';
import type { DubCharacter, DubbingProject } from '../src/types/dubbing.ts';

const baseChar: DubCharacter = {
  id: 'mylo',
  name: 'Mylo Weathers',
  role: 'Główna',
  defaultVoicePreset: 'clean',
  demoPitchHz: 150,
  pan: 0,
  color: '#e35b64',
  avatarEmoji: '🐾',
  volume: 1,
  muted: false,
  solo: false,
  armed: true,
};

const makeProject = (cues: DubbingProject['cues']): DubbingProject =>
  ({
    id: 'p1',
    title: 'Paws of Purity — Pilot',
    aspectRatio: '16:9',
    fps: 24,
    durationSec: 120,
    characters: [baseChar],
    cues,
    sfxClips: [],
    markers: [],
    subtitleStyle: 'classic',
    showSpeakerInSubs: true,
    showSafeZones: false,
    showAdrStreamer: false,
    video: {},
    music: { id: 'none', volume: 0.3, ducking: true },
  }) as unknown as DubbingProject;

describe('rolePack', () => {
  it('builds chronological mobile-friendly text pack with EN reference and direction notes', () => {
    const project = makeProject([
      {
        id: 'c2',
        characterId: 'mylo',
        text: 'Ciszej, bo nas usłyszą!',
        textAlt: 'Keep it down, they will hear us!',
        startSec: 75,
        durationSec: 2.5,
        pauseAfterSec: 0,
        emotion: 'whisper',
        voiceNote: 'szybko, napięcie',
        collabNote: 'zostaw oddech na końcu',
        reviewStatus: 'retake',
        takes: [{ id: 't1', audioId: 'a1', durationSec: 2, createdAt: 1 }],
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
        clipGain: 1,
        voiceEffects: {},
      } as unknown as DubbingProject['cues'][number],
      {
        id: 'c1',
        characterId: 'mylo',
        text: 'Cześć!',
        startSec: 10,
        durationSec: 1,
        pauseAfterSec: 0,
        emotion: 'neutral',
        takes: [],
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
        clipGain: 1,
        voiceEffects: {},
      } as unknown as DubbingProject['cues'][number],
    ]);

    const pack = buildRolePackText(project, baseChar);
    assert.ok(pack.includes('PACZKA ROLI: MYLO WEATHERS'));
    assert.ok(pack.includes('nagrane: 1/2'));
    assert.ok(pack.indexOf('Cześć!') < pack.indexOf('Ciszej, bo nas usłyszą!'));
    assert.ok(pack.includes('[1:15 → 1:17] (POPRAWKA) [SZEPT · szybko, napięcie]'));
    assert.ok(pack.includes('EN: Keep it down, they will hear us!'));
    assert.ok(pack.includes('Reżyser: zostaw oddech na końcu'));
  });

  it('produces clean ASCII filenames without Polish diacritics', () => {
    const filename = buildRolePackFilename('Paws of Purity — Pilot', 'Głos / Komunikat');
    assert.equal(filename, 'role-pack-paws-of-purity-pilot-glos-komunikat.txt');
    assert.equal(EMOTION_LABELS_PL.whisper, 'SZEPT');
    assert.equal(EMOTION_LABELS_PL.neutral, '');
  });
});

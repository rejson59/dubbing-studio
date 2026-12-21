import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { mergeProjectsSmart } from '../src/lib/projectMerge.ts';
import { calcAutoFitSpeed, calcProjectProgress, calcProjectTotalDuration } from '../src/lib/timecode.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';

function makeProj(overrides: Partial<DubbingProject> = {}): DubbingProject {
  return {
    id: 'p1',
    title: 'Hazbin Ep 1',
    description: '',
    fps: 24,
    aspectRatio: '16:9',
    durationSec: 12,
    subtitleStyle: 'classic',
    showSpeakerInSubs: true,
    showSafeZones: false,
    showAdrStreamer: true,
    altLanguageCode: 'EN',
    targetLufs: -14,
    demoAudioEnabled: false,
    masterGain: 1,
    video: { videoId: 'v1', fileName: 'ep1.mp4', durationSec: 12, thumbnails: ['data:local-thumb'] },
    originalAudio: { volume: 1, muted: false, solo: false, vocalCut: false, duckUnderDub: true, duckAmountDb: 12 },
    music: {
      id: 'none',
      volume: 0.4,
      muted: false,
      solo: false,
      duckingEnabled: true,
      duckAmountDb: 12,
      duckAttackSec: 0.08,
      duckReleaseSec: 0.3,
      loop: true,
      offsetSec: 0,
    },
    characters: [
      {
        id: 'ch1',
        name: 'Alastor',
        role: '',
        color: '#ff334b',
        avatarEmoji: '📻',
        defaultVoicePreset: 'radio',
        demoPitchHz: 165,
        muted: false,
        solo: false,
        volume: 1,
        pan: 0,
        armed: true,
        updatedAt: 100,
      },
    ],
    cues: [
      {
        id: 'c1',
        characterId: 'ch1',
        text: 'Oryginał 1',
        startSec: 1,
        durationSec: 2.5,
        pauseAfterSec: 0.2,
        emotion: 'neutral',
        takes: [{ id: 't1', label: 'Dubel 1', audioId: 'a1', durationSec: 2.4, waveform: [], createdAt: 100, source: 'mic' }],
        activeTakeId: 't1',
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0.02,
        fadeOutSec: 0.04,
        clipGain: 1,
        voiceEffects: {
          presetId: 'radio',
          pitchSemitones: 0,
          speed: 1,
          gain: 1,
          noiseGate: true,
          compressor: true,
          normalize: true,
          studioEnhance: true,
          deEsser: true,
          eqLowDb: 0,
          eqMidDb: 0,
          eqHighDb: 0,
          eqAirDb: 0,
          echoAmount: 0,
          echoTimeSec: 0.19,
          reverbAmount: 0,
          reverbRoom: 'room',
          filterMode: 'radio',
          subLayer: false,
        },
        updatedAt: 100,
      },
      {
        id: 'c2',
        characterId: 'ch1',
        text: 'Oryginał 2',
        startSec: 4,
        durationSec: 2.0,
        pauseAfterSec: 0.2,
        emotion: 'neutral',
        takes: [],
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0.02,
        fadeOutSec: 0.04,
        clipGain: 1,
        voiceEffects: {
          presetId: 'radio',
          pitchSemitones: 0,
          speed: 1,
          gain: 1,
          noiseGate: true,
          compressor: true,
          normalize: true,
          studioEnhance: true,
          deEsser: true,
          eqLowDb: 0,
          eqMidDb: 0,
          eqHighDb: 0,
          eqAirDb: 0,
          echoAmount: 0,
          echoTimeSec: 0.19,
          reverbAmount: 0,
          reverbRoom: 'room',
          filterMode: 'radio',
          subLayer: false,
        },
        updatedAt: 100,
      },
    ],
    sfxClips: [],
    markers: [],
    createdAt: 50,
    updatedAt: 100,
    ...overrides,
  };
}

describe('mergeProjectsSmart', () => {
  it('merges concurrent edits on distinct cues without losing either edit and unions takes', () => {
    const local = makeProj({ updatedAt: 220 });
    local.cues[0] = {
      ...local.cues[0],
      text: 'Edycja lokalna na c1',
      updatedAt: 220,
      takes: [
        ...local.cues[0].takes,
        { id: 't-local', label: 'Dubel L', audioId: 'a-l', durationSec: 2.1, waveform: [], createdAt: 210, source: 'mic' },
      ],
    };

    const remote = makeProj({ updatedAt: 250, video: { videoId: 'v1', fileName: 'ep1.mp4', durationSec: 12, thumbnails: [] } });
    remote.cues[1] = {
      ...remote.cues[1],
      text: 'Edycja zdalna na c2',
      reviewStatus: 'approved',
      updatedAt: 250,
    };
    remote.cues[0] = {
      ...remote.cues[0],
      updatedAt: 150,
      takes: [
        ...remote.cues[0].takes,
        { id: 't-remote', label: 'Dubel R', audioId: 'a-r', durationSec: 2.2, waveform: [], createdAt: 205, source: 'mic' },
      ],
    };

    const merged = mergeProjectsSmart(local, remote);
    const c1 = merged.cues.find((c) => c.id === 'c1')!;
    const c2 = merged.cues.find((c) => c.id === 'c2')!;

    assert.equal(c1.text, 'Edycja lokalna na c1');
    assert.equal(c2.text, 'Edycja zdalna na c2');
    assert.equal(c2.reviewStatus, 'approved');
    assert.equal(c1.takes.length, 3);
    assert.deepEqual(merged.video.thumbnails, ['data:local-thumb']);
  });

  it('respects deletedCueIds tombstones across peers', () => {
    const local = makeProj({ updatedAt: 200 });
    const remote = makeProj({ updatedAt: 210, deletedCueIds: ['c2'] });
    remote.cues = remote.cues.filter((c) => c.id !== 'c2');

    const merged = mergeProjectsSmart(local, remote);
    assert.equal(merged.cues.length, 1);
    assert.equal(merged.cues[0].id, 'c1');
  });

  it('merges threaded cue comments by id and keeps newer resolution state', () => {
    const local = makeProj({ updatedAt: 220 });
    local.cues[0] = {
      ...local.cues[0],
      comments: [
        { id: 'cm1', author: 'Ala', text: 'Trochę ciszej', createdAt: 100, resolved: false, updatedAt: 100 },
        { id: 'cm-local', author: 'Kuba', text: 'Sprawdź końcówkę', createdAt: 180 },
      ],
    };

    const remote = makeProj({ updatedAt: 240 });
    remote.cues[0] = {
      ...remote.cues[0],
      comments: [
        { id: 'cm1', author: 'Ala', text: 'Trochę ciszej', createdAt: 100, resolved: true, updatedAt: 230 },
        { id: 'cm-remote', author: 'Ola', text: 'Super intonacja!', createdAt: 190 },
      ],
    };

    const merged = mergeProjectsSmart(local, remote);
    const comments = merged.cues[0].comments ?? [];
    assert.equal(comments.length, 3);
    assert.equal(comments.find((c) => c.id === 'cm1')?.resolved, true);
    assert.deepEqual(
      comments.map((c) => c.id),
      ['cm1', 'cm-local', 'cm-remote']
    );
  });
});

describe('calcProjectProgress', () => {
  it('computes recorded/approved percentages and open comment counts', () => {
    const p = makeProj();
    p.cues[0] = {
      ...p.cues[0],
      reviewStatus: 'approved',
      comments: [
        { id: 'cm1', author: 'A', text: 'ok', createdAt: 1, resolved: true },
        { id: 'cm2', author: 'B', text: 'popraw', createdAt: 2, resolved: false },
      ],
    };
    const stats = calcProjectProgress(p);
    assert.equal(stats.total, 2);
    assert.equal(stats.recorded, 1);
    assert.equal(stats.approved, 1);
    assert.equal(stats.todo, 1);
    assert.equal(stats.openComments, 1);
    assert.equal(stats.pctRecorded, 50);
    assert.equal(stats.pctApproved, 50);
  });
});

describe('lip-sync & unified project duration', () => {
  it('calculates safe auto-fit speed within natural bounds', () => {
    const fit = calcAutoFitSpeed({
      durationSec: 2.0,
      activeTakeId: 't1',
      takes: [{ id: 't1', durationSec: 2.4 }],
      trimStart: 0,
      trimEnd: 0,
    });
    assert.ok(fit);
    assert.equal(fit.speed, 1.2);
    assert.equal(fit.clamped, false);

    const clamped = calcAutoFitSpeed({
      durationSec: 1.0,
      activeTakeId: 't1',
      takes: [{ id: 't1', durationSec: 3.0 }],
      trimStart: 0,
      trimEnd: 0,
    });
    assert.ok(clamped);
    assert.equal(clamped.speed, 1.38);
    assert.equal(clamped.clamped, true);
  });

  it('extends unified project duration to fit longer active takes', () => {
    const p = makeProj({ durationSec: 8, video: {} });
    p.cues[1] = {
      ...p.cues[1],
      startSec: 7.0,
      durationSec: 1.5,
      activeTakeId: 't-long',
      takes: [{ id: 't-long', label: 'Long', audioId: 'ax', durationSec: 5.0, waveform: [], createdAt: 1, source: 'mic' }],
    };
    const total = calcProjectTotalDuration(p);
    assert.equal(total, 13.0);
  });
});

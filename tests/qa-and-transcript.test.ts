import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { applySafeQaFixes, runProjectQa } from '../src/lib/qa.ts';
import { exportToAss, exportToSrt, exportToVtt, parseSrt, parseTranscriptAuto, parseVtt } from '../src/lib/transcript.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';

function makeProject(overrides: Partial<DubbingProject> = {}): DubbingProject {
  const baseFx = {
    presetId: 'clean' as const,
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
    reverbRoom: 'room' as const,
    filterMode: 'none' as const,
    subLayer: false,
  };

  return {
    id: 'qa-p1',
    title: 'QA Test',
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
    video: { durationSec: 12 },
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
        id: 'c1',
        name: 'Charlie',
        role: 'Lead',
        color: '#e35b64',
        avatarEmoji: '🌟',
        defaultVoicePreset: 'clean',
        demoPitchHz: 220,
        muted: false,
        solo: false,
        volume: 1,
        pan: 0,
        armed: true,
      },
    ],
    cues: [
      {
        id: 'q1',
        characterId: 'c1',
        text: 'Witaj w hotelu!',
        startSec: 1.0,
        durationSec: 2.0,
        pauseAfterSec: 0.2,
        emotion: 'happy',
        reviewStatus: 'retake',
        comments: [{ id: 'cm1', author: 'Ala', text: 'Za cicho końcówka', createdAt: 100, resolved: false }],
        takes: [
          {
            id: 't1',
            label: 'Take 1',
            audioId: 'a1',
            durationSec: 3.1,
            waveform: [],
            createdAt: 100,
            source: 'mic',
            peakDb: -0.1,
          },
        ],
        activeTakeId: 't1',
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0.02,
        fadeOutSec: 0.04,
        clipGain: 1,
        voiceEffects: baseFx,
      },
    ],
    sfxClips: [],
    markers: [],
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('runProjectQa', () => {
  it('flags clipping, retake status, open comments, and lip-sync drift', () => {
    const issues = runProjectQa(makeProject());
    const codes = new Set(issues.map((i) => i.code));
    assert.ok(codes.has('CLIPPING'), 'expected CLIPPING');
    assert.ok(codes.has('RETAKE_NEEDED'), 'expected RETAKE_NEEDED');
    assert.ok(codes.has('OPEN_COMMENTS'), 'expected OPEN_COMMENTS');
    assert.ok(codes.has('LIPSYNC_DRIFT'), 'expected LIPSYNC_DRIFT');
  });

  it('detects empty project and overlapping cues of the same speaker', () => {
    const emptyIssues = runProjectQa(makeProject({ cues: [] }));
    assert.equal(emptyIssues[0]?.code, 'NO_CUES');

    const p = makeProject();
    p.cues.push({
      ...p.cues[0],
      id: 'q2',
      startSec: 1.5,
      reviewStatus: 'approved',
      comments: [],
      takes: [],
      activeTakeId: undefined,
    });
    const issues = runProjectQa(p);
    assert.ok(issues.some((i) => i.code === 'OVERLAP_SPEAKER'));
  });

  it('batch-fixes lip-sync drift, clipping, and chained same-speaker overlaps safely', () => {
    const p = makeProject();
    p.cues[0].voiceEffects = { ...p.cues[0].voiceEffects, normalize: false, compressor: false, speed: 1 };
    p.cues.push(
      {
        ...p.cues[0],
        id: 'q2',
        startSec: 1.5,
        durationSec: 1.5,
        reviewStatus: 'approved',
        comments: [],
        takes: [],
        activeTakeId: undefined,
      },
      {
        ...p.cues[0],
        id: 'q3',
        startSec: 2.0,
        durationSec: 1.0,
        reviewStatus: 'approved',
        comments: [],
        takes: [],
        activeTakeId: undefined,
      }
    );

    const issues = runProjectQa(p);
    const res = applySafeQaFixes(p, issues);
    assert.ok(res.fixedCount >= 4, `expected at least 4 fixes, got ${res.fixedCount}`);
    assert.equal(res.project.cues[0].voiceEffects.normalize, true);
    assert.equal(res.project.cues[0].voiceEffects.compressor, true);
    assert.ok(res.project.cues[0].voiceEffects.speed > 1, 'expected speed adjusted upward');
    assert.ok(res.project.cues[1].startSec >= res.project.cues[0].startSec + res.project.cues[0].durationSec);
    assert.ok(res.project.cues[2].startSec >= res.project.cues[1].startSec + res.project.cues[1].durationSec);
  });
});

describe('transcript SRT / VTT helpers', () => {
  it('round-trips SRT and VTT exports and detects format automatically', () => {
    const p = makeProject();
    const srt = exportToSrt(p.cues, p.characters, { includeSpeaker: true });
    const parsedAutoSrt = parseTranscriptAuto(srt);
    assert.equal(parsedAutoSrt.format, 'srt');
    assert.equal(parsedAutoSrt.cues.length, 1);
    assert.equal(parsedAutoSrt.cues[0].speaker, 'Charlie');
    assert.equal(parsedAutoSrt.cues[0].text, 'Witaj w hotelu!');

    const parsedDirectSrt = parseSrt(srt);
    assert.equal(parsedDirectSrt[0].start, 1.0);

    const vtt = exportToVtt(p.cues, p.characters, { includeSpeaker: false });
    const parsedVtt = parseVtt(vtt);
    assert.equal(parsedVtt.length, 1);
    assert.equal(parsedVtt[0].text, 'Witaj w hotelu!');
    assert.equal(parseTranscriptAuto(vtt).format, 'vtt');
  });

  it('exports styled ASS subtitles with BGR per-character colors and speaker tags', () => {
    const p = makeProject();
    const ass = exportToAss(p.cues, p.characters, { title: 'Ep 1', includeSpeaker: true });
    assert.ok(ass.includes('[V4+ Styles]'));
    assert.ok(ass.includes('Title: Ep 1'));
    assert.ok(ass.includes('Style: Charlie,'));
    assert.ok(ass.includes('Dialogue: 0,0:00:01.00,'));
    assert.ok(ass.includes('{\\b1}Charlie:{\\b0} Witaj w hotelu!'));
  });
});

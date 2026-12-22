import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clampMenuPosition,
  cloneCueForClipboard,
  compactTrackCues,
  computeAudioMixSignature,
  computeFitPxPerSec,
  computeZoomBounds,
  detectVideoMismatch,
  findCueToSplit,
  findOverlappingCueIds,
  getActiveMediaSourceKind,
  hasWebAudioContent,
  instantiatePastedCue,
  isRangeVisibleInWindow,
  isSupportedMediaFile,
  moveCuesByDelta,
  moveCuesToCharacter,
  normalizeSharedSourceUrl,
  resolveTrackOverlaps,
  rippleDeleteCue,
  selectCuesInBox,
  suggestRosterMappingForSpeakers,
} from '../src/lib/timelineActions.ts';
import { cloneVoicePreset } from '../src/lib/voicePresets.ts';
import type { DubCue } from '../src/types/dubbing.ts';

function makeCue(id: string, characterId: string, startSec: number, durationSec: number, text = id, locked = false): DubCue {
  return {
    id,
    characterId,
    text,
    startSec,
    durationSec,
    pauseAfterSec: 0.2,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.03,
    fadeOutSec: 0.05,
    clipGain: 1,
    locked,
    voiceEffects: cloneVoicePreset('clean'),
  };
}

describe('timelineActions (CapCut-style editing helpers)', () => {
  it('ripple-deletes a cue and shifts only subsequent unlocked cues on the same track', () => {
    const cues = [
      makeCue('a', 'c1', 1, 2),
      makeCue('b', 'c1', 4, 3),
      makeCue('c', 'c1', 8, 2),
      makeCue('locked', 'c1', 11, 2, 'locked', true),
      makeCue('other', 'c2', 8, 2),
    ];
    const res = rippleDeleteCue(cues, 'b');
    assert.equal(res.removed?.id, 'b');
    assert.equal(res.shiftedCount, 1);
    assert.equal(res.cues.find((x) => x.id === 'a')?.startSec, 1);
    assert.equal(res.cues.find((x) => x.id === 'c')?.startSec, 5);
    assert.equal(res.cues.find((x) => x.id === 'locked')?.startSec, 11);
    assert.equal(res.cues.find((x) => x.id === 'other')?.startSec, 8);
  });

  it('clones and pastes a cue cleanly to a new playhead position and character track', () => {
    const src = makeCue('src', 'mylo', 2, 3.5, 'Hej Sox!');
    src.takes = [{ id: 't1', label: 'Take 1', audioId: 'aud1', durationSec: 2.2, waveform: [], createdAt: 1, source: 'mic' }];
    src.activeTakeId = 't1';

    const clip = cloneCueForClipboard(src);
    const pasted = instantiatePastedCue(clip, {
      id: 'paste-1',
      targetSec: 12.345,
      characterId: 'sox',
      availableCharacterIds: ['mylo', 'sox'],
    });
    assert.equal(pasted.id, 'paste-1');
    assert.equal(pasted.characterId, 'sox');
    assert.equal(pasted.startSec, 12.35);
    assert.equal(pasted.durationSec, 2.2);
    assert.equal(pasted.takes.length, 0);
    assert.equal(pasted.text, 'Hej Sox!');
  });

  it('prefers the selected cue when splitting under playhead and skips locked cues', () => {
    const cues = [
      makeCue('a', 'c1', 0, 5),
      makeCue('b', 'c2', 1, 5),
      makeCue('l', 'c3', 1, 5, 'locked', true),
    ];
    assert.equal(findCueToSplit(cues, 'b', 3)?.id, 'b');
    assert.equal(findCueToSplit(cues, 'l', 3)?.id, 'a');
    assert.equal(findCueToSplit(cues, 'a', 0.05), null);
  });

  it('supports zooming out to fit full 25-minute episodes on one screen', () => {
    const bounds25m = computeZoomBounds(1538);
    assert.ok(bounds25m.minPxPerSec <= 1);
    const fit = computeFitPxPerSec(900, 1538);
    assert.ok(fit > 0 && fit < 1);
    assert.ok(fit * 1538 <= 900);
  });

  it('recognizes MP4/WebM/MKV/audio files and clamps context menus inside viewport', () => {
    assert.equal(isSupportedMediaFile({ type: '', name: 'paws-pilot.mp4' }), true);
    assert.equal(isSupportedMediaFile({ type: 'video/quicktime', name: 'scene.mov' }), true);
    assert.equal(isSupportedMediaFile({ type: '', name: 'readme.txt' }), false);

    const pos = clampMenuPosition(1250, 760, 220, 300, 1280, 800);
    assert.equal(pos.left, 1052);
    assert.equal(pos.top, 492);

    assert.equal(getActiveMediaSourceKind({ video: { youtubeId: 'abc12345678' } }, true), 'local');
    assert.equal(getActiveMediaSourceKind({ video: { youtubeId: 'abc12345678' } }, false), 'youtube');
    assert.equal(getActiveMediaSourceKind({ video: {} }, false), 'none');
  });

  it('closes track gaps while preserving locked cues and moves multi-selected cues safely', () => {
    const cues = [
      makeCue('c1', 'mylo', 1, 2),
      makeCue('c2', 'mylo', 8, 2),
      makeCue('c3', 'mylo', 14, 2, 'locked', true),
      makeCue('c4', 'sox', 10, 2),
    ];
    const compacted = compactTrackCues(cues, 'mylo', 0.2);
    assert.equal(compacted.movedCount, 1);
    assert.equal(compacted.cues.find((x) => x.id === 'c1')?.startSec, 1);
    assert.equal(compacted.cues.find((x) => x.id === 'c2')?.startSec, 3.2);
    assert.equal(compacted.cues.find((x) => x.id === 'c3')?.startSec, 14);
    assert.equal(compacted.cues.find((x) => x.id === 'c4')?.startSec, 10);

    const moved = moveCuesByDelta(cues, ['c1', 'c2'], -5);
    assert.equal(moved.find((x) => x.id === 'c1')?.startSec, 0);
    assert.equal(moved.find((x) => x.id === 'c2')?.startSec, 7);
  });

  it('validates shared MP4 cloud URLs and maps detected speakers to unique roster characters', () => {
    assert.equal(normalizeSharedSourceUrl('https://drive.google.com/file/d/123'), 'https://drive.google.com/file/d/123');
    assert.equal(normalizeSharedSourceUrl('javascript:alert(1)'), undefined);
    assert.equal(normalizeSharedSourceUrl('   '), undefined);

    const mapping = suggestRosterMappingForSpeakers(
      [
        { speakerIndex: 0, label: 'Mówca 1', avgPitchHz: 110, cueCount: 12 },
        { speakerIndex: 1, label: 'Mówca 2', avgPitchHz: 260, cueCount: 8 },
      ],
      [
        { key: 'mr-howl', name: 'Mr. Howl', color: '#888', avatarEmoji: '🐺', expectedF0Hz: [82, 136], defaultVoicePreset: 'boss' },
        { key: 'ivy', name: 'Ivy Evergreen', color: '#4c4', avatarEmoji: '🌿', expectedF0Hz: [210, 305], defaultVoicePreset: 'clean' },
        { key: 'mylo', name: 'Mylo Weathers', color: '#e84', avatarEmoji: '🐾', expectedF0Hz: [160, 245], defaultVoicePreset: 'buddy' },
      ],
    );
    assert.equal(mapping.get(0)?.key, 'mr-howl');
    assert.equal(mapping.get(1)?.key, 'ivy');
  });

  it('detects and resolves overlapping cues on the same character track while respecting locks', () => {
    const cues = [
      makeCue('a', 'mylo', 1, 3),
      makeCue('b', 'mylo', 2.5, 2),
      makeCue('c', 'mylo', 3, 2, 'locked', true),
      makeCue('d', 'sox', 2, 2),
    ];
    const ov = findOverlappingCueIds(cues);
    assert.deepEqual([...ov].sort(), ['a', 'b', 'c']);

    const resolved = resolveTrackOverlaps(cues, 'mylo', 0.1);
    assert.equal(resolved.movedCount, 1);
    assert.equal(resolved.cues.find((x) => x.id === 'b')?.startSec, 4.1);
    assert.equal(resolved.cues.find((x) => x.id === 'c')?.startSec, 3);
    assert.equal(resolved.cues.find((x) => x.id === 'd')?.startSec, 2);

    const moved = moveCuesToCharacter(cues, ['a', 'c'], 'sox');
    assert.equal(moved.find((x) => x.id === 'a')?.characterId, 'sox');
    assert.equal(moved.find((x) => x.id === 'c')?.characterId, 'mylo');

    const picked = selectCuesInBox(cues, ['mylo', 'sox'], { startSec: 1.5, endSec: 2.8, minRow: 0, maxRow: 0 });
    assert.deepEqual(picked.sort(), ['a', 'b']);
  });

  it('detects mismatched local MP4 filename or cut length for team members', () => {
    const ok = detectVideoMismatch({ fileName: 'ep01.mp4', durationSec: 120 }, 'ep01.mp4', 120.4);
    assert.equal(ok.hasMismatch, false);

    const bad = detectVideoMismatch({ fileName: 'ep01-v2.mp4', durationSec: 120 }, 'ep01-v1.mp4', 124.2);
    assert.equal(bad.hasMismatch, true);
    assert.equal(bad.reasons.length, 2);
  });

  it('bypasses heavy offline mixing when no recordings exist, stabilizes mix cache signature, and culls off-screen clips', () => {
    const emptyProj = {
      id: 'p1',
      demoAudioEnabled: false,
      targetLufs: -14,
      masterGain: 1,
      originalAudio: { volume: 1, muted: false, solo: false, vocalCut: false, duckUnderDub: true, duckAmountDb: 12 },
      music: { id: 'none', volume: 0.4, muted: false, solo: false, duckingEnabled: true, duckAmountDb: 12, duckAttackSec: 0.1, duckReleaseSec: 0.3, loop: true, offsetSec: 0 },
      characters: [{ id: 'pop-ivy', muted: false, solo: false, volume: 1, pan: 0 }],
      sfxClips: [],
      cues: [makeCue('c1', 'pop-ivy', 10, 3, 'Pierwszy tekst')],
    } as unknown as Parameters<typeof hasWebAudioContent>[0];

    assert.equal(hasWebAudioContent(emptyProj), false);
    const sig1 = computeAudioMixSignature(emptyProj);
    const sig2 = computeAudioMixSignature({
      ...emptyProj,
      cues: [makeCue('c1', 'pop-ivy', 10, 3, 'Zmieniony tekst napisu')],
    });
    assert.equal(sig1, sig2, 'text-only edit must not invalidate audio mix cache');

    assert.equal(hasWebAudioContent({ ...emptyProj, demoAudioEnabled: true }), true);

    assert.equal(isRangeVisibleInWindow(10, 12, 48, 400, 1200, 200), true);
    assert.equal(isRangeVisibleInWindow(200, 204, 48, 0, 1200, 200), false);
  });
});

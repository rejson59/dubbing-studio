import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clampMenuPosition,
  cloneCueForClipboard,
  computeFitPxPerSec,
  computeZoomBounds,
  findCueToSplit,
  getActiveMediaSourceKind,
  instantiatePastedCue,
  isSupportedMediaFile,
  rippleDeleteCue,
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
});

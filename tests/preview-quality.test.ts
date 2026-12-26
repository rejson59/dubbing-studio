import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PREVIEW_QUALITY_CONFIGS,
  shouldResyncVideoElement,
  stepAutoPreviewQuality,
} from '../src/lib/previewQuality.ts';

describe('previewQuality', () => {
  it('drops quality down when FPS collapses and recovers smoothly after 2 healthy windows', () => {
    let state = stepAutoPreviewQuality({ tier: 'full', healthyStreak: 0, lagStreak: 0 }, { fps: 14, droppedRatio: 0.25 });
    assert.equal(state.tier, 'balanced');

    state = stepAutoPreviewQuality(state, { fps: 4, droppedRatio: 0.65 });
    assert.equal(state.tier, 'smooth');

    // Single good sample should not jump immediately (hysteresis)
    state = stepAutoPreviewQuality(state, { fps: 22, droppedRatio: 0.04 });
    assert.equal(state.tier, 'smooth');

    // Second consecutive good sample promotes back up
    state = stepAutoPreviewQuality(state, { fps: 23, droppedRatio: 0.03 });
    assert.equal(state.tier, 'balanced');

    state = stepAutoPreviewQuality(state, { fps: 28, droppedRatio: 0.01 });
    state = stepAutoPreviewQuality(state, { fps: 29, droppedRatio: 0.01 });
    assert.equal(state.tier, 'full');
  });

  it('prevents 4K keyframe seek-thrash spirals during playback while keeping paused scrubbing exact', () => {
    // Minor drift when playing as native master should NOT seek
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 10.9,
        nowMs: 5000,
        lastSeekMs: 0,
        isPlaying: true,
        isNativeMaster: true,
        tier: 'full',
      }),
      false
    );

    // Explicit jump (e.g. loop or click on marker) DOES seek
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 42.0,
        nowMs: 5000,
        lastSeekMs: 0,
        isPlaying: true,
        isNativeMaster: true,
        tier: 'full',
      }),
      true
    );

    // Web Audio master enforces cooldown so slow 4K decoders do not thrash
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 13.0,
        nowMs: 3000,
        lastSeekMs: 2000,
        isPlaying: true,
        isNativeMaster: false,
        tier: 'balanced',
      }),
      false
    );

    // Paused scrubbing always stays frame-accurate
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 10.12,
        nowMs: 1000,
        lastSeekMs: 900,
        isPlaying: false,
        isNativeMaster: true,
        tier: 'smooth',
      }),
      true
    );

    // Playing a short line again must seek, even when the jump is under 2.5 s
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 8.0,
        targetTimeSec: 7.0,
        prevTargetTimeSec: 8.0,
        nowMs: 5200,
        lastSeekMs: 5000,
        isPlaying: true,
        isNativeMaster: true,
        tier: 'full',
      }),
      true
    );

    // Steady playback must not seek every frame
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 7.08,
        targetTimeSec: 7.16,
        prevTargetTimeSec: 7.08,
        nowMs: 5300,
        lastSeekMs: 5000,
        isPlaying: true,
        isNativeMaster: false,
        tier: 'full',
      }),
      false
    );
  });

  it('progressively reduces UI commit frequency and disables overlay canvas in smooth mode', () => {
    assert.ok(
      PREVIEW_QUALITY_CONFIGS.full.uiCommitIntervalMs <
        PREVIEW_QUALITY_CONFIGS.balanced.uiCommitIntervalMs
    );
    assert.ok(
      PREVIEW_QUALITY_CONFIGS.balanced.uiCommitIntervalMs <
        PREVIEW_QUALITY_CONFIGS.smooth.uiCommitIntervalMs
    );
    assert.equal(PREVIEW_QUALITY_CONFIGS.smooth.allowOverlayCanvas, false);
  });
});

describe('voice-led video sync', () => {
  it('leaves the speed alone when the picture is within a frame of the voice', async () => {
    const { videoRateForDrift } = await import('../src/lib/previewQuality.ts');
    assert.equal(videoRateForDrift(1, 0.01), 1);
    assert.equal(videoRateForDrift(1.25, -0.02), 1.25);
  });

  it('slows a picture that runs ahead of the voice and speeds up one that lags', async () => {
    const { videoRateForDrift } = await import('../src/lib/previewQuality.ts');
    assert.ok(videoRateForDrift(1, 0.2) < 1, 'ahead -> slower');
    assert.ok(videoRateForDrift(1, -0.2) > 1, 'behind -> faster');
  });

  it('keeps the trim gentle (at most 5%) and keeps the user speed as the base', async () => {
    const { videoRateForDrift } = await import('../src/lib/previewQuality.ts');
    assert.ok(Math.abs(videoRateForDrift(1, 5) - 0.95) < 1e-9);
    assert.ok(Math.abs(videoRateForDrift(2, -5) - 2.1) < 1e-9);
  });

  it('a drift of 0.3 s or more is handed to a seek, a small one is not', () => {
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 10.35,
        nowMs: 9000,
        lastSeekMs: 0,
        isPlaying: true,
        isNativeMaster: false,
        tier: 'full',
      }),
      true
    );
    assert.equal(
      shouldResyncVideoElement({
        videoTimeSec: 10.0,
        targetTimeSec: 10.15,
        nowMs: 9000,
        lastSeekMs: 0,
        isPlaying: true,
        isNativeMaster: false,
        tier: 'full',
      }),
      false
    );
  });
});

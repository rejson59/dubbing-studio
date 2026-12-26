export type PreviewQualityMode = 'auto' | 'full' | 'balanced' | 'smooth';
export type ResolvedPreviewQuality = 'full' | 'balanced' | 'smooth';

export interface PlaybackSample {
  fps: number;
  droppedRatio: number; // 0..1
}

export interface PreviewQualityConfig {
  label: string;
  uiCommitIntervalMs: number;
  allowOverlayCanvas: boolean;
  allowShadows: boolean;
  videoResyncThresholdSec: number;
  videoResyncCooldownMs: number;
}

export const PREVIEW_QUALITY_CONFIGS: Record<ResolvedPreviewQuality, PreviewQualityConfig> = {
  full: {
    label: 'Pełna',
    uiCommitIntervalMs: 80,
    allowOverlayCanvas: true,
    allowShadows: true,
    videoResyncThresholdSec: 0.3,
    videoResyncCooldownMs: 2500,
  },
  balanced: {
    label: 'Płynna',
    uiCommitIntervalMs: 130,
    allowOverlayCanvas: true,
    allowShadows: false,
    videoResyncThresholdSec: 0.4,
    videoResyncCooldownMs: 3000,
  },
  smooth: {
    label: 'Turbo',
    uiCommitIntervalMs: 220,
    allowOverlayCanvas: false,
    allowShadows: false,
    videoResyncThresholdSec: 0.5,
    videoResyncCooldownMs: 4000,
  },
};

export interface AutoQualityState {
  tier: ResolvedPreviewQuality;
  healthyStreak: number;
  lagStreak: number;
}

/**
 * Hysteresis-guarded adaptive preview controller.
 * Drops quality quickly when decoding stutters (< 19 fps / > 16% dropped frames),
 * and steps back up smoothly only after consecutive healthy windows so it never flickers.
 */
export function stepAutoPreviewQuality(
  state: AutoQualityState,
  sample: PlaybackSample
): AutoQualityState {
  const fps = Math.max(0, Number.isFinite(sample.fps) ? sample.fps : 0);
  const dropped = Math.max(0, Math.min(1, Number.isFinite(sample.droppedRatio) ? sample.droppedRatio : 0));

  if (state.tier === 'full') {
    if (fps < 19 || dropped > 0.16) {
      return {
        tier: fps < 10 || dropped > 0.38 ? 'smooth' : 'balanced',
        healthyStreak: 0,
        lagStreak: 1,
      };
    }
    return { ...state, healthyStreak: state.healthyStreak + 1, lagStreak: 0 };
  }

  if (state.tier === 'balanced') {
    if (fps < 11 || dropped > 0.35) {
      return { tier: 'smooth', healthyStreak: 0, lagStreak: state.lagStreak + 1 };
    }
    if (fps >= 24 && dropped < 0.06) {
      const streak = state.healthyStreak + 1;
      if (streak >= 2) {
        return { tier: 'full', healthyStreak: 0, lagStreak: 0 };
      }
      return { ...state, healthyStreak: streak, lagStreak: 0 };
    }
    return { ...state, healthyStreak: 0, lagStreak: 0 };
  }

  // state.tier === 'smooth'
  if (fps >= 18 && dropped < 0.14) {
    const streak = state.healthyStreak + 1;
    if (streak >= 2) {
      return { tier: 'balanced', healthyStreak: 0, lagStreak: 0 };
    }
    return { ...state, healthyStreak: streak, lagStreak: 0 };
  }
  return { ...state, healthyStreak: 0, lagStreak: state.lagStreak + 1 };
}

/**
 * Decides whether to seek `<video>` to match `targetTimeSec` during playback.
 * Prevents the classic 4K keyframe seek-thrash spiral (where slow decoding triggers
 * repeated seeks that keep dragging FPS down to ~1–2 FPS).
 */
export function shouldResyncVideoElement(params: {
  videoTimeSec: number;
  targetTimeSec: number;
  nowMs: number;
  lastSeekMs: number;
  isPlaying: boolean;
  isNativeMaster: boolean;
  tier: ResolvedPreviewQuality;
  /** Previous playhead target. A jump (replay, loop, click a line) must seek even inside the cooldown. */
  prevTargetTimeSec?: number;
}): boolean {
  const drift = Math.abs(params.videoTimeSec - params.targetTimeSec);
  const jumped =
    typeof params.prevTargetTimeSec === 'number' &&
    Math.abs(params.targetTimeSec - params.prevTargetTimeSec) > 0.28;

  if (!params.isPlaying) {
    return drift > 0.04;
  }

  // Replay / loop / click: put the picture on the new time at once, or lips and sound part ways.
  if (jumped && drift > 0.06) return true;

  const cfg = PREVIEW_QUALITY_CONFIGS[params.tier];

  // When the <video> element itself drives playback (no Web Audio mix),
  // only seek on explicit big jumps (scrub / cue jump / loop restart).
  if (params.isNativeMaster) {
    return drift > 2.5 && params.nowMs - params.lastSeekMs >= 400;
  }

  if (params.nowMs - params.lastSeekMs < cfg.videoResyncCooldownMs) {
    return false;
  }
  return drift > cfg.videoResyncThresholdSec;
}

/**
 * Playback rate for the <video> element while the dub mix (Web Audio clock) drives playback.
 * drift = video time - target time, in seconds (positive: picture is ahead of the voice).
 * Small drift is closed by a gentle speed trim (no seek, no stutter on 4K); big drift is left to a seek.
 */
export function videoRateForDrift(baseRate: number, driftSec: number): number {
  if (!Number.isFinite(driftSec)) return baseRate;
  const d = Math.max(-0.5, Math.min(0.5, driftSec));
  if (Math.abs(d) < 0.03) return baseRate;
  const trim = Math.max(-0.05, Math.min(0.05, -d * 0.6));
  return baseRate * (1 + trim);
}

import { computeFitPxPerSec, computeZoomBounds } from './timelineActions.ts';

/**
 * Converts a wheel event into a horizontal scroll delta in pixels.
 * Plain vertical mouse-wheel scrolling maps naturally to horizontal timeline panning
 * (CapCut / Premiere style), while trackpad horizontal gestures pass through directly.
 */
export function computeWheelHorizontalDelta(
  deltaX: number,
  deltaY: number,
  deltaMode = 0,
  pageWidth = 800
): number {
  const factor = deltaMode === 1 ? 16 : deltaMode === 2 ? Math.max(200, pageWidth * 0.85) : 1;
  const x = deltaX * factor;
  const y = deltaY * factor;
  if (Math.abs(x) >= Math.abs(y)) {
    return x;
  }
  return y;
}

/**
 * Computes a clean initial/auto-fit pixels-per-second zoom that adapts the full
 * timeline width to the current screen while staying within valid zoom bounds.
 */
export function computeResponsiveTimelineZoom(
  viewportWidth: number,
  durationSec: number
): number {
  const safeWidth = Math.max(240, Number.isFinite(viewportWidth) ? viewportWidth : 800);
  const safeDur = Math.max(10, Number.isFinite(durationSec) ? durationSec : 60);
  const bounds = computeZoomBounds(safeDur);
  const fit = computeFitPxPerSec(safeWidth, safeDur);
  // Keep very long episodes legible while ensuring the whole timeline fits nicely on screen.
  return Number(Math.max(bounds.minPxPerSec, Math.min(bounds.maxPxPerSec, fit)).toFixed(2));
}

export const TIMELINE_ZOOM_KEY = 'haraka_timeline_zoom_v1';

type ZoomMap = Record<string, number>;

function parseZoomMap(raw: string | null): ZoomMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: ZoomMap = {};
    for (const [id, px] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof px === 'number' && Number.isFinite(px) && px > 0) out[id] = px;
    }
    return out;
  } catch {
    return {};
  }
}

/** Last pixels-per-second the editor chose for this project, or null to auto-fit. */
export function zoomFromMap(raw: string | null, projectId: string): number | null {
  if (!projectId) return null;
  const px = parseZoomMap(raw)[projectId];
  return typeof px === 'number' ? px : null;
}

export function upsertZoomMap(raw: string | null, projectId: string, pxPerSec: number): string {
  const map = parseZoomMap(raw);
  if (projectId) map[projectId] = Number(pxPerSec.toFixed(2));
  return JSON.stringify(map);
}

/** Follow the playhead only while the transport is rolling, never while the user is dragging the timeline. */
export function shouldAutoFollowPlayhead(autoFollow: boolean, isPlaying: boolean, userScrubbing: boolean): boolean {
  return Boolean(autoFollow && isPlaying && !userScrubbing);
}

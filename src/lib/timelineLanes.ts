/** Shared lane heights so the name column and the clips can never drift apart. */

export const TIMELINE_LANE_PX = {
  ruler: 44,
  video: 48,
  original: 40,
  subtitles: 22,
  character: 56,
  sfx: 40,
  music: 48,
} as const;

export function laneBox(heightPx: number): { height: number; minHeight: number; maxHeight: number } {
  return { height: heightPx, minHeight: heightPx, maxHeight: heightPx };
}

/** Keep two overflow columns on the same vertical pixel. */
export function copyScrollTop(
  from: { scrollTop: number } | null | undefined,
  to: { scrollTop: number } | null | undefined
): void {
  if (!from || !to || from === to) return;
  if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
}

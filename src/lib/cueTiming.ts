/** Manual In/Out of a line against the picture, so a wrong ASR window can be fixed by eye. */

export const CUE_MIN_DURATION_SEC = 0.3;

export function roundCueTime(sec: number): number {
  return Number(Math.max(0, sec).toFixed(2));
}

/** Move the whole line. Duration stays the same. */
export function slideCue(
  startSec: number,
  durationSec: number,
  deltaSec: number
): { startSec: number; durationSec: number } {
  return {
    startSec: roundCueTime(startSec + deltaSec),
    durationSec: Math.max(CUE_MIN_DURATION_SEC, Number(durationSec.toFixed(2))),
  };
}

/** The mouth starts here. The end of the line stays put. */
export function setCueStartAt(
  startSec: number,
  durationSec: number,
  playheadSec: number
): { startSec: number; durationSec: number } {
  const end = startSec + durationSec;
  let start = roundCueTime(playheadSec);
  if (start > end - CUE_MIN_DURATION_SEC) start = roundCueTime(end - CUE_MIN_DURATION_SEC);
  return { startSec: start, durationSec: Math.max(CUE_MIN_DURATION_SEC, Number((end - start).toFixed(2))) };
}

/** The mouth stops here. The start of the line stays put. */
export function setCueEndAt(
  startSec: number,
  durationSec: number,
  playheadSec: number
): { startSec: number; durationSec: number } {
  void durationSec;
  const start = roundCueTime(startSec);
  const end = Math.max(start + CUE_MIN_DURATION_SEC, roundCueTime(playheadSec));
  return { startSec: start, durationSec: Number((end - start).toFixed(2)) };
}

/** Nudge the end in or out. */
export function nudgeCueEnd(
  startSec: number,
  durationSec: number,
  deltaSec: number
): { startSec: number; durationSec: number } {
  return setCueEndAt(startSec, durationSec, startSec + durationSec + deltaSec);
}

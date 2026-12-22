export interface FittedStageSize {
  width: number;
  height: number;
}

/**
 * Computes the largest box matching `aspectRatio` that fits completely inside
 * `(containerWidth, containerHeight)` without stretching or distorting content.
 */
export function computeFittedStageSize(
  containerWidth: number,
  containerHeight: number,
  aspectRatio: '16:9' | '9:16'
): FittedStageSize {
  const safeW = Math.max(0, Number.isFinite(containerWidth) ? containerWidth : 0);
  const safeH = Math.max(0, Number.isFinite(containerHeight) ? containerHeight : 0);
  if (safeW === 0 || safeH === 0) {
    return aspectRatio === '9:16' ? { width: 360, height: 640 } : { width: 640, height: 360 };
  }

  const ratio = aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
  let width = safeW;
  let height = width / ratio;

  if (height > safeH) {
    height = safeH;
    width = height * ratio;
  }

  return {
    width: Math.max(1, Math.floor(width)),
    height: Math.max(1, Math.floor(height)),
  };
}

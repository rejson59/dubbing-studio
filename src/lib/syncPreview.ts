/** Picture and sound of a booth preview must start together, or not at all. */

export type SeekablePicture = {
  currentTime: number;
  readyState: number;
  addEventListener: (type: 'seeked', fn: () => void, opts?: { once?: boolean }) => void;
  removeEventListener: (type: 'seeked', fn: () => void) => void;
};

export type ArmedPreview = {
  duration: number;
  start: () => boolean;
};

/** True only when both halves are ready. Missing picture is fine; missing sound is not. */
export function canStartLocked(soundReady: boolean, pictureReady: boolean | 'none'): boolean {
  if (!soundReady) return false;
  return pictureReady === 'none' || pictureReady === true;
}

/**
 * Wait until the film is on `timeSec`. Resolves false if the head never arrives,
 * so the caller can refuse to start sound without the matching frame.
 */
export function waitForSeek(picture: SeekablePicture, timeSec: number, timeoutMs = 900): Promise<boolean> {
  const target = Math.max(0, timeSec);
  const closeEnough = () => Math.abs(picture.currentTime - target) <= 0.08;
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      picture.removeEventListener('seeked', onSeeked);
      if (timer !== undefined) clearTimeout(timer);
      resolve(ok);
    };
    const onSeeked = () => finish(true);
    picture.addEventListener('seeked', onSeeked, { once: true });
    try {
      picture.currentTime = target;
    } catch {
      finish(false);
      return;
    }
    if (closeEnough() && picture.readyState >= 2) {
      finish(true);
      return;
    }
    timer = setTimeout(() => finish(closeEnough()), timeoutMs);
  });
}

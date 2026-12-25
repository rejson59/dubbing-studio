import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canStartLocked, waitForSeek, type SeekablePicture } from '../src/lib/syncPreview.ts';

function fakePicture(at: number, autoSeek = false): SeekablePicture & { fire: () => void } {
  const listeners = new Set<() => void>();
  let time = at;
  let pending: number | undefined;
  return {
    readyState: 2,
    get currentTime() {
      return time;
    },
    set currentTime(next: number) {
      pending = next;
      if (autoSeek) {
        time = next;
        queueMicrotask(() => listeners.forEach((fn) => fn()));
      }
    },
    addEventListener(_type: 'seeked', fn: () => void) {
      listeners.add(fn);
    },
    removeEventListener(_type: 'seeked', fn: () => void) {
      listeners.delete(fn);
    },
    fire() {
      if (pending !== undefined) time = pending;
      listeners.forEach((fn) => fn());
    },
  };
}

describe('booth picture and sound lock', () => {
  it('never starts picture without sound, and never sound without a locked frame', () => {
    assert.equal(canStartLocked(false, true), false);
    assert.equal(canStartLocked(false, 'none'), false);
    assert.equal(canStartLocked(true, false), false);
    assert.equal(canStartLocked(true, true), true);
    assert.equal(canStartLocked(true, 'none'), true);
  });

  it('waits for seeked before saying the frame is ready', async () => {
    const pic = fakePicture(0);
    const pending = waitForSeek(pic, 7.4, 400);
    pic.currentTime = 7.4;
    pic.fire();
    assert.equal(await pending, true);
  });

  it('treats an already-parked frame as ready', async () => {
    const pic = fakePicture(12.05, true);
    assert.equal(await waitForSeek(pic, 12.0, 200), true);
  });

  it('refuses to start when the head never arrives', async () => {
    const pic = fakePicture(0);
    assert.equal(await waitForSeek(pic, 9.5, 30), false);
  });
});

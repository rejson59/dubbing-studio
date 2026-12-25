import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nudgeCueEnd, setCueEndAt, setCueStartAt, slideCue } from '../src/lib/cueTiming.ts';

describe('manual line timing', () => {
  it('slides the whole line without changing how long it is', () => {
    assert.deepEqual(slideCue(6.95, 1.05, 0.2), { startSec: 7.15, durationSec: 1.05 });
    assert.deepEqual(slideCue(0.1, 1, -1), { startSec: 0, durationSec: 1 });
  });

  it('sets the start from the playhead and keeps the end, like Mal after Shiloh', () => {
    assert.deepEqual(setCueStartAt(6.95, 1.05, 7.4), { startSec: 7.4, durationSec: 0.6 });
    assert.deepEqual(setCueStartAt(6.95, 1.05, 9), { startSec: 7.7, durationSec: 0.3 });
  });

  it('sets the end from the playhead', () => {
    assert.deepEqual(setCueEndAt(7.4, 0.6, 8.2), { startSec: 7.4, durationSec: 0.8 });
    assert.deepEqual(setCueEndAt(7.4, 0.6, 7.2), { startSec: 7.4, durationSec: 0.3 });
  });

  it('nudges the end in small steps', () => {
    assert.deepEqual(nudgeCueEnd(7.4, 0.8, -0.05), { startSec: 7.4, durationSec: 0.75 });
  });
});

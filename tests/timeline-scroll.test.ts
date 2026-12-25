import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeResponsiveTimelineZoom,
  computeWheelHorizontalDelta,
  shouldAutoFollowPlayhead,
} from '../src/lib/timelineScroll.ts';

describe('timelineScroll', () => {
  it('maps vertical mouse wheel deltaY to horizontal scroll delta', () => {
    assert.equal(computeWheelHorizontalDelta(0, 120, 0), 120);
    assert.equal(computeWheelHorizontalDelta(0, -100, 0), -100);
    assert.equal(computeWheelHorizontalDelta(0, 3, 1), 48);
  });

  it('preserves native horizontal trackpad gestures when |deltaX| >= |deltaY|', () => {
    assert.equal(computeWheelHorizontalDelta(-80, 12, 0), -80);
    assert.equal(computeWheelHorizontalDelta(60, 60, 0), 60);
  });

  it('adapts timeline zoom to fit viewport width for short and long episodes', () => {
    const shortZoom = computeResponsiveTimelineZoom(1000, 40);
    const longZoom = computeResponsiveTimelineZoom(1000, 1500);
    assert.ok(shortZoom > longZoom, `expected shortZoom (${shortZoom}) > longZoom (${longZoom})`);
    assert.ok(longZoom > 0 && longZoom < 2, `expected fitted 25m zoom < 2 px/s, got ${longZoom}`);
  });

  it('does not chase the playhead when the user is dragging the timeline', () => {
    assert.equal(shouldAutoFollowPlayhead(true, true, false), true);
    assert.equal(shouldAutoFollowPlayhead(true, false, false), false);
    assert.equal(shouldAutoFollowPlayhead(true, true, true), false);
    assert.equal(shouldAutoFollowPlayhead(false, true, false), false);
  });
});

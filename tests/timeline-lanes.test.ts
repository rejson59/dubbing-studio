import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copyScrollTop, laneBox, TIMELINE_LANE_PX } from '../src/lib/timelineLanes.ts';

describe('timeline lanes stay locked together', () => {
  it('gives film, captions and dubs different heights so they do not look like one track', () => {
    assert.equal(TIMELINE_LANE_PX.ruler, 44);
    assert.ok(TIMELINE_LANE_PX.subtitles < TIMELINE_LANE_PX.character);
    assert.ok(TIMELINE_LANE_PX.original < TIMELINE_LANE_PX.character);
    assert.deepEqual(laneBox(56), { height: 56, minHeight: 56, maxHeight: 56 });
  });

  it('copies vertical scroll so names and clips stay on the same row', () => {
    const from = { scrollTop: 80 };
    const to = { scrollTop: 0 };
    copyScrollTop(from, to);
    assert.equal(to.scrollTop, 80);
    copyScrollTop(null, to);
    assert.equal(to.scrollTop, 80);
  });
});

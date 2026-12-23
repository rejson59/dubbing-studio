import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCueClipLod, layoutTimelineMarkers } from '../src/lib/timelineActions.ts';

describe('studio timeline layout helpers', () => {
  it('assigns clean clip LOD thresholds so zoomed-out episodes never spam FX badges', () => {
    assert.equal(getCueClipLod(2), 'dot');
    assert.equal(getCueClipLod(18), 'dot');
    assert.equal(getCueClipLod(43.9), 'dot');
    assert.equal(getCueClipLod(44), 'compact');
    assert.equal(getCueClipLod(90), 'compact');
    assert.equal(getCueClipLod(107.9), 'compact');
    assert.equal(getCueClipLod(108), 'full');
    assert.equal(getCueClipLod(240), 'full');
  });

  it('prevents overlapping chapter marker labels by collapsing crowded pins to dots', () => {
    const markers = [
      { id: 'm3', timeSec: 120, label: 'Rozdz. 3: Szok' },
      { id: 'm1', timeSec: 0, label: 'Rozdz. 1: Tajemniczy początek' },
      { id: 'm2', timeSec: 40, label: 'Rozdz. 2: Powrót' },
      { id: 'm2b', timeSec: 42, label: 'Bardzo bliski znacznik' },
    ];
    // Full episode zoom out (0.5 px/s): 0px, 20px, 21px, 60px
    const layout = layoutTimelineMarkers(markers, 0.5);
    assert.ok(layout.length >= 2);
    assert.equal(layout[0].marker.id, 'm1');
    assert.equal(layout[0].showLabel, true);
    // Marker right next to m1 must not overlap its text label
    const m2 = layout.find((i) => i.marker.id === 'm2');
    assert.equal(m2?.showLabel ?? false, false);
    // Extremely close duplicate pin (21px vs 20px) is culled cleanly
    assert.equal(layout.find((i) => i.marker.id === 'm2b'), undefined);
  });

  it('shows all marker labels when zoomed in with plenty of horizontal room', () => {
    const markers = [
      { id: 'a', timeSec: 0, label: 'Akt 1' },
      { id: 'b', timeSec: 20, label: 'Akt 2' },
      { id: 'c', timeSec: 45, label: 'Akt 3' },
    ];
    const layout = layoutTimelineMarkers(markers, 10);
    assert.equal(layout.length, 3);
    assert.equal(layout.every((item) => item.showLabel), true);
    assert.deepEqual(
      layout.map((i) => i.leftPx),
      [0, 200, 450]
    );
  });
});

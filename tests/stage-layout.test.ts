import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeFittedStageSize } from '../src/lib/stageLayout.ts';

describe('stageLayout.computeFittedStageSize', () => {
  it('fits 16:9 stage inside short landscape viewport without stretching', () => {
    const fitted = computeFittedStageSize(1100, 420, '16:9');
    assert.ok(fitted.height <= 420);
    assert.ok(fitted.width <= 1100);
    const ratio = fitted.width / fitted.height;
    assert.ok(Math.abs(ratio - 16 / 9) < 0.02, `expected ~1.778 ratio, got ${ratio}`);
  });

  it('fits 16:9 stage inside narrow viewport limited by width', () => {
    const fitted = computeFittedStageSize(640, 600, '16:9');
    assert.equal(fitted.width, 640);
    assert.equal(fitted.height, 360);
  });

  it('fits 9:16 vertical stage preserving portrait aspect ratio', () => {
    const fitted = computeFittedStageSize(800, 500, '9:16');
    assert.ok(fitted.height <= 500);
    const ratio = fitted.width / fitted.height;
    assert.ok(Math.abs(ratio - 9 / 16) < 0.02, `expected ~0.5625 ratio, got ${ratio}`);
  });

  it('handles zero dimensions safely with fallback size', () => {
    const fitted = computeFittedStageSize(0, 0, '16:9');
    assert.ok(fitted.width > 0 && fitted.height > 0);
  });
});

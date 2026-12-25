import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { importBatchPercent } from '../src/lib/videoImport.ts';

describe('video import progress', () => {
  it('spreads one file percent across a batch', () => {
    assert.equal(importBatchPercent(0, 1, 0), 0);
    assert.equal(importBatchPercent(0, 1, 100), 100);
    assert.equal(importBatchPercent(0, 2, 100), 50);
    assert.equal(importBatchPercent(1, 2, 0), 50);
    assert.equal(importBatchPercent(1, 2, 100), 100);
    assert.equal(importBatchPercent(0, 4, 50), 13);
  });
});

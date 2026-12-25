import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_RELEASE, formatAppBuildLabel, isRemoteAppNewer, parseAppVersion } from '../src/lib/appBuild.ts';

describe('app build version', () => {
  it('reads a version.json payload and ignores junk', () => {
    assert.deepEqual(parseAppVersion({ id: 'abc123', release: 4, builtAt: '2026-12-25T17:00:00.000Z' }), {
      id: 'abc123',
      release: 4,
      builtAt: '2026-12-25T17:00:00.000Z',
    });
    assert.equal(parseAppVersion({ id: '' }), null);
    assert.equal(parseAppVersion(null), null);
    assert.equal(parseAppVersion({ no: 'id' }), null);
  });

  it('treats a different id as a newer copy of the app', () => {
    assert.equal(isRemoteAppNewer('aaa', { id: 'bbb' }), true);
    assert.equal(isRemoteAppNewer('aaa', { id: 'aaa' }), false);
    assert.equal(isRemoteAppNewer('aaa', null), false);
  });

  it('shows a consecutive version number, not a random build code', () => {
    assert.equal(APP_RELEASE, 19);
    assert.equal(formatAppBuildLabel('k3m9xp'), 'v19·dev');
    assert.match(formatAppBuildLabel('dev'), /^v\d+/);
  });
});

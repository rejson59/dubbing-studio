import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  getLandingHref,
  getStudioHref,
  resolveLegalKind,
  resolveStudioView,
  shouldNormalizeStudioTrailingSlash,
} from '../src/lib/studioRoute.ts';

describe('studioRoute (landing / vs app /studio)', () => {
  it('routes Vercel/custom domains to landing on / and studio on /studio', () => {
    assert.equal(resolveStudioView('/', '', '', 'harakastudio.vercel.app'), 'landing');
    assert.equal(resolveStudioView('/studio', '', '', 'harakastudio.vercel.app'), 'studio');
    assert.equal(resolveStudioView('/studio/', '', '', 'harakastudio.vercel.app'), 'studio');
    assert.equal(getStudioHref('harakastudio.vercel.app'), '/studio');
    assert.equal(getLandingHref('harakastudio.vercel.app'), '/');
  });

  it('keeps GitHub Pages root opening the studio directly while allowing explicit landing view', () => {
    assert.equal(resolveStudioView('/haraka-studio/', '', '', 'rejson59.github.io'), 'studio');
    assert.equal(
      resolveStudioView('/haraka-studio/', '?view=home', '', 'rejson59.github.io'),
      'landing'
    );
    assert.equal(
      resolveStudioView('/haraka-studio/', '?view=studio', '', 'rejson59.github.io'),
      'studio'
    );
    assert.equal(getStudioHref('rejson59.github.io'), './?view=studio');
    assert.equal(getLandingHref('rejson59.github.io'), './?view=home');
  });

  it('normalizes /studio/ trailing slash so relative ./ assets resolve cleanly from root', () => {
    assert.equal(shouldNormalizeStudioTrailingSlash('/studio/'), true);
    assert.equal(shouldNormalizeStudioTrailingSlash('/studio'), false);
    assert.equal(shouldNormalizeStudioTrailingSlash('/'), false);
    assert.equal(shouldNormalizeStudioTrailingSlash('/studio/assets/app.js'), false);
  });

  it('opens regulamin and privacy as legal pages, not the studio', () => {
    assert.equal(resolveStudioView('/regulamin', '', '', 'harakastudio.vercel.app'), 'legal');
    assert.equal(resolveStudioView('/prywatnosc', '', '', 'harakastudio.vercel.app'), 'legal');
    assert.equal(resolveLegalKind('/regulamin'), 'terms');
    assert.equal(resolveLegalKind('/privacy'), 'privacy');
    assert.equal(resolveLegalKind('/studio'), null);
  });
});

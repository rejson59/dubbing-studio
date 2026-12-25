import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCESS_DENIED,
  canClearCharacterTakes,
  canDeleteCue,
  canDeleteSample,
  canDeleteTake,
  canManageProject,
  isStudioCatalogProject,
  isStudioOwner,
  nickNeedsPassword,
  samePerson,
  validateStudioLogin,
} from '../src/lib/studioAccess.ts';

describe('studio access — own things only', () => {
  it('treats rejson / rejson59 as the studio lead, ignoring case', () => {
    assert.equal(isStudioOwner('rejson'), true);
    assert.equal(isStudioOwner('Rejson59'), true);
    assert.equal(isStudioOwner('  rejson  '), true);
    assert.equal(isStudioOwner('Ala'), false);
    assert.equal(isStudioOwner(''), false);
    assert.equal(samePerson('Ala', 'ala'), true);
    assert.equal(samePerson('Ala', 'Marek'), false);
  });

  it('protects shared Paws/CAV/Gameoverse films, but not personal audition copies', () => {
    assert.equal(isStudioCatalogProject('paws-of-purity-pilot-pl'), true);
    assert.equal(isStudioCatalogProject('calling-all-villains-trailer-pl'), true);
    assert.equal(isStudioCatalogProject('gameoverse-pilot-pl'), true);
    assert.equal(isStudioCatalogProject('paws-of-purity-meet-ivy-pl--ala'), false);
    assert.equal(isStudioCatalogProject('proj-abc'), false);
  });

  it('lets people delete only their own project; the lead can delete anything', () => {
    const catalog = { id: 'paws-of-purity-pilot-pl' };
    const mine = { id: 'proj-1', createdBy: 'Ala' };
    const audition = { id: 'paws-of-purity-meet-ivy-pl--ala', auditionBy: 'Ala', auditionOf: 'paws-of-purity-meet-ivy-pl' };

    assert.equal(canManageProject('Ala', catalog, true), false);
    assert.equal(canManageProject('rejson', catalog, true), true);
    assert.equal(canManageProject('Ala', mine, true), true);
    assert.equal(canManageProject('Marek', mine, true), false);
    assert.equal(canManageProject('Ala', audition, true), true);
    assert.equal(canManageProject('Ala', { id: 'paws-of-purity-meet-ivy-pl--ala' }, true), true);
    assert.equal(canManageProject('Marek', audition, true), false);
    assert.equal(canManageProject('Marek', { id: 'proj-local' }, false), true);
    assert.equal(canDeleteCue('Ala', catalog), false);
    assert.equal(canDeleteCue('rejson59', catalog), true);
    assert.equal(canDeleteCue('Ala', audition), true);
  });

  it('blocks deleting someone else’s take or voice sample', () => {
    const shared = { id: 'paws-of-purity-pilot-pl' };
    assert.equal(canDeleteTake('Ala', shared, { recordedBy: 'Ala' }), true);
    assert.equal(canDeleteTake('Ala', shared, { recordedBy: 'Marek' }), false);
    assert.equal(canDeleteTake('rejson', shared, { recordedBy: 'Marek' }), true);
    assert.equal(canDeleteTake('Ala', shared, {}, 'Ala'), true);
    assert.equal(canDeleteTake('Ala', shared, {}, 'Marek'), false);
    assert.equal(canClearCharacterTakes('Ala', shared), false);
    assert.equal(canClearCharacterTakes('rejson', shared), true);
    assert.equal(canDeleteSample('Ala', { uploadedBy: 'Ala' }), true);
    assert.equal(canDeleteSample('Ala', { uploadedBy: 'Marek' }), false);
    assert.equal(canDeleteSample('rejson59', { uploadedBy: 'Marek' }), true);
    assert.ok(ACCESS_DENIED.includes('swoje'));
  });

  it('lets anyone pick a nick, and requires a password only for the studio lead', () => {
    assert.equal(nickNeedsPassword('Ala'), false);
    assert.equal(nickNeedsPassword('rejson'), true);
    assert.equal(validateStudioLogin('Ala', ''), null);
    assert.equal(validateStudioLogin('Ala', 'tajne'), null);
    assert.equal(validateStudioLogin('A', ''), 'Wpisz nick (min. 2 znaki).');
    assert.equal(validateStudioLogin('rejson', ''), 'Konto prowadzącego wymaga hasła (min. 4 znaki), żeby nikt nie wszedł na Twój nick.');
    assert.equal(validateStudioLogin('rejson59', 'ok12'), null);
    assert.match(validateStudioLogin('Ala', 'ab') ?? '', /4 znaki/);
  });
});

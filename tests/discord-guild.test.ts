import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRUSTED_ROLE_ID,
  VERIFIED_ROLE_ID,
  VERIFY_CHANNEL_ID,
  channelMatches,
  foldDiscordName,
  isVerifiedRoleName,
  pickGeneralChannel,
  pickVerifyChannel,
  pickWelcomeChannel,
} from '../lib/discordGuild.js';

const FANCY = {
  ogolny: '💬┃・𝒐𝒈𝒐𝒍𝒏𝒚',
  regulamin: '📜┃・𝒓𝒆𝒈𝒖𝒍𝒂𝒎𝒊𝒏',
  powitania: '👋┃・𝒑𝒐𝒘𝒊𝒕𝒂𝒏𝒊𝒂-𝒊-𝒑𝒐ż𝒆𝒈𝒏𝒂𝒏𝒊𝒂',
  weryfikacja: '✅┃・𝒘𝒆𝒓𝒚𝒇𝒊𝒌𝒂𝒄𝒋𝒂',
};

describe('Haraka Discord guild name matching', () => {
  it('folds mathematical italic channel names to ascii', () => {
    assert.equal(foldDiscordName(FANCY.ogolny), 'ogolny');
    assert.equal(foldDiscordName(FANCY.regulamin), 'regulamin');
    assert.equal(foldDiscordName(FANCY.weryfikacja), 'weryfikacja');
    assert.ok(foldDiscordName(FANCY.powitania).includes('powitania'));
    assert.equal(channelMatches(FANCY.weryfikacja, 'weryfik'), true);
    assert.equal(channelMatches(FANCY.powitania, 'powitania'), true);
    assert.equal(channelMatches(FANCY.ogolny, 'ogolny'), true);
  });

  it('posts verify on the fancy ✅ channel, not a leftover plain #weryfikacja', () => {
    const channels = [
      { id: '1586149371681185893', name: 'weryfikacja' },
      { id: VERIFY_CHANNEL_ID, name: FANCY.weryfikacja },
      { id: '1583549359000391852', name: FANCY.ogolny },
    ];
    const picked = pickVerifyChannel(channels);
    assert.equal(picked?.id, VERIFY_CHANNEL_ID);
    assert.equal(pickWelcomeChannel([{ id: '1585274469675569203', name: FANCY.powitania }])?.id, '1585274469675569203');
    assert.equal(pickGeneralChannel([{ id: '1583549359000391852', name: FANCY.ogolny }])?.id, '1583549359000391852');
  });

  it('treats ✅ as member verify and never ☑️ (trusted / #zaufani)', () => {
    assert.equal(isVerifiedRoleName('✅'), true);
    assert.equal(isVerifiedRoleName('☑️'), false);
    assert.notEqual(VERIFIED_ROLE_ID, TRUSTED_ROLE_ID);
  });
});

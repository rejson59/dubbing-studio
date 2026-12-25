import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  BOT_USER_ID,
  VERIFIED_ROLE_ID,
  VERIFY_CHANNEL_ID,
  WELCOME_CHANNEL_ID,
  announceVerified,
  assignVerifiedRole,
  runGuildSetup,
} from '../lib/discordGuild.js';

/**
 * Regression: the verify button used to wait for role + channel list + welcome post
 * before answering. Discord gives ~3s, so it timed out and people clicked again.
 */

type Call = { method: string; path: string; body?: unknown };

const realFetch = globalThis.fetch;
const realToken = process.env.DISCORD_BOT_TOKEN;

function installFetch(handler: (call: Call) => Promise<{ status: number; json?: unknown }>) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace('https://discord.com/api/v10', '');
    const call: Call = {
      method: init?.method ?? 'GET',
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const res = await handler(call);
    const body = res.json === undefined ? null : JSON.stringify(res.json);
    return new Response(res.status === 204 ? null : body, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

const GUILD = '1583549357679181909';
const USER = '111222333444555666';

function clickInteraction(roles: string[] = []) {
  return {
    type: 3,
    guild_id: GUILD,
    data: { custom_id: 'haraka_verify' },
    member: { user: { id: USER, username: 'tester' }, roles },
  };
}

describe('verify button click', () => {
  beforeEach(() => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realToken === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = realToken;
  });

  it('does nothing on the API when the member already has ✅', async () => {
    const calls = installFetch(async () => ({ status: 200, json: [] }));
    const result = await assignVerifiedRole(clickInteraction([VERIFIED_ROLE_ID]), () => {});
    assert.equal(result.ok, true);
    assert.match(result.content, /Już jesteś zweryfikowany/);
    assert.equal(calls.length, 0);
  });

  it('answers after the role grant without waiting for the welcome ping', async () => {
    let releaseChannels!: () => void;
    const channelsGate = new Promise<void>((resolve) => {
      releaseChannels = resolve;
    });
    const calls = installFetch(async (call) => {
      if (call.method === 'PUT' && call.path.includes(`/roles/${VERIFIED_ROLE_ID}`)) {
        return { status: 204 };
      }
      if (call.path.endsWith('/channels')) {
        await channelsGate; // slow channel list must not hold the reply
        return { status: 200, json: [] };
      }
      return { status: 200, json: [] };
    });

    const pending: Promise<unknown>[] = [];
    const result = await assignVerifiedRole(clickInteraction(), (p: Promise<unknown>) => {
      pending.push(p);
    });

    assert.equal(result.ok, true);
    assert.match(result.content, /masz rolę ✅/);
    assert.equal(calls.filter((c) => c.method === 'PUT').length, 1);
    assert.equal(pending.length, 1, 'welcome ping is handed to the background');

    releaseChannels();
    await Promise.all(pending);
  });

  it('a double click does not post a second welcome ping', async () => {
    const posted: unknown[] = [];
    let welcomeMessages: Array<Record<string, unknown>> = [];
    installFetch(async (call) => {
      if (call.method === 'PUT') return { status: 204 };
      if (call.path.endsWith('/channels')) {
        return {
          status: 200,
          json: [{ id: WELCOME_CHANNEL_ID, name: '👋┃・powitania', type: 0, position: 1 }],
        };
      }
      if (call.path.startsWith(`/channels/${WELCOME_CHANNEL_ID}/messages?`) && call.method === 'GET') {
        return { status: 200, json: welcomeMessages };
      }
      if (call.method === 'POST' && call.path === `/channels/${WELCOME_CHANNEL_ID}/messages`) {
        posted.push(call.body);
        welcomeMessages = [
          {
            author: { id: BOT_USER_ID },
            content: String((call.body as { content: string }).content),
            timestamp: new Date().toISOString(),
          },
        ];
        return { status: 200, json: welcomeMessages[0] };
      }
      return { status: 200, json: [] };
    });

    const first = await announceVerified(GUILD, USER);
    const second = await announceVerified(GUILD, USER);
    assert.equal(first.posted, true);
    assert.equal(second.posted, false);
    assert.equal(second.reason, 'duplicate');
    assert.equal(posted.length, 1);
  });
});

/**
 * Regression: GET /api/discord-bot-setup used to purge and repost the verify
 * message on every hit. Any stray GET (a prefetch, a retry, an old tab) did that.
 */
describe('guild setup is safe to hit by accident', () => {
  const GUILD_ID = '1583549357679181909';
  const buttonMsg = {
    id: 'btn-1',
    author: { id: BOT_USER_ID },
    timestamp: new Date().toISOString(),
    content: '',
    components: [{ type: 1, components: [{ type: 2, custom_id: 'haraka_verify' }] }],
  };
  const channelsFixture = [
    { id: VERIFY_CHANNEL_ID, name: '✅┃・weryfikacja', type: 0, position: 1 },
    { id: WELCOME_CHANNEL_ID, name: '👋┃・powitania', type: 0, position: 2 },
  ];

  beforeEach(() => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realToken === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = realToken;
  });

  function fixtureFetch(verifyMessages: unknown[]) {
    return installFetch(async (call) => {
      if (call.method === 'GET' && call.path === `/guilds/${GUILD_ID}`) {
        return { status: 200, json: { id: GUILD_ID, name: 'HARAKA STUDIO' } };
      }
      if (call.method === 'GET' && call.path === `/guilds/${GUILD_ID}/channels`) {
        return { status: 200, json: channelsFixture };
      }
      if (call.method === 'GET' && call.path === `/guilds/${GUILD_ID}/roles`) {
        return { status: 200, json: [{ id: VERIFIED_ROLE_ID, name: '✅', managed: false }] };
      }
      if (call.method === 'GET' && call.path.startsWith(`/channels/${VERIFY_CHANNEL_ID}/messages`)) {
        return { status: 200, json: verifyMessages };
      }
      if (call.method === 'GET') return { status: 200, json: [] };
      if (call.method === 'PATCH') return { status: 200, json: {} };
      return { status: 204 };
    });
  }

  it('read-only by default: no writes at all', async () => {
    const calls = fixtureFetch([buttonMsg]);
    const result = await runGuildSetup();
    assert.equal(result.action, 'setup-readonly');
    assert.deepEqual(result.verifyButtonMessages, ['btn-1']);
    const writes = calls.filter((c) => c.method !== 'GET');
    assert.deepEqual(writes, []);
  });

  it('force with an existing button keeps it and does not repost', async () => {
    const calls = fixtureFetch([buttonMsg]);
    const result = await runGuildSetup({ force: true });
    assert.equal(result.verifyButton.kept, 'btn-1');
    assert.equal(result.verifyButton.posted, false);
    const verifyPosts = calls.filter(
      (c) => c.method === 'POST' && c.path === `/channels/${VERIFY_CHANNEL_ID}/messages`,
    );
    const deletesOfKept = calls.filter((c) => c.method === 'DELETE' && c.path.endsWith('/btn-1'));
    assert.equal(verifyPosts.length, 0);
    assert.equal(deletesOfKept.length, 0);
  });

  it('force with no button posts exactly one', async () => {
    const calls = fixtureFetch([]);
    const result = await runGuildSetup({ force: true });
    assert.equal(result.verifyButton.posted, true);
    const verifyPosts = calls.filter(
      (c) => c.method === 'POST' && c.path === `/channels/${VERIFY_CHANNEL_ID}/messages`,
    );
    assert.equal(verifyPosts.length, 1);
  });
});

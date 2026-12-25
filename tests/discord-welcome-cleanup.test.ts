import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { GET } from '../api/discord-welcome-cleanup.js';
import { BOT_USER_ID, WELCOME_CHANNEL_ID } from '../lib/discordGuild.js';

const GUILD_ID = '1583549357679181909';
const realFetch = globalThis.fetch;
const realToken = process.env.DISCORD_BOT_TOKEN;
const realSetupKey = process.env.DISCORD_SETUP_KEY;

describe('welcome cleanup route', () => {
  beforeEach(() => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    process.env.DISCORD_SETUP_KEY = 'test-key';
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realToken === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = realToken;
    if (realSetupKey === undefined) delete process.env.DISCORD_SETUP_KEY;
    else process.env.DISCORD_SETUP_KEY = realSetupKey;
  });

  function mockDiscord(calls: string[]) {
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = String(url).replace('https://discord.com/api/v10', '');
      calls.push(`${method} ${path}`);
      let body: unknown = [];
      if (path === `/guilds/${GUILD_ID}/channels`) {
        body = [{ id: WELCOME_CHANNEL_ID, name: '👋┃・powitania', type: 0, position: 1 }];
      } else if (path.startsWith(`/channels/${WELCOME_CHANNEL_ID}/messages?`)) {
        body = [
          {
            id: 'm1',
            author: { id: BOT_USER_ID },
            content: 'Witamy',
            timestamp: new Date().toISOString(),
          },
          { id: 'm2', author: { id: 'someone' }, content: 'hej', timestamp: new Date().toISOString() },
        ];
      } else if (path === `/guilds/${GUILD_ID}/members?limit=1`) {
        body = [];
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
  }

  it('preview without confirm=1 makes no delete calls', async () => {
    const calls: string[] = [];
    mockDiscord(calls);
    const res = await GET(new Request('https://x/api/discord-welcome-cleanup?setup=test-key'));
    const data = (await res.json()) as { action: string; botMessages: number };
    assert.equal(data.action, 'welcome-cleanup-preview');
    assert.equal(data.botMessages, 1, 'counts only the bot messages');
    const destructive = calls.filter((c) => c.startsWith('DELETE') || c.includes('bulk-delete'));
    assert.deepEqual(destructive, []);
  });

  it('rejects requests without the setup key', async () => {
    const calls: string[] = [];
    mockDiscord(calls);
    const res = await GET(new Request('https://x/api/discord-welcome-cleanup?setup=nope'));
    assert.equal(res.status, 401);
    assert.deepEqual(calls, []);
  });
});

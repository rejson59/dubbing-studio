/**
 * Clears the bot's messages on the welcome channel (#powitania).
 * GET /api/discord-welcome-cleanup?setup=<DISCORD_SETUP_KEY>             -> preview only
 * GET /api/discord-welcome-cleanup?setup=<DISCORD_SETUP_KEY>&confirm=1   -> delete
 */
export const runtime = 'nodejs';
export const config = { runtime: 'nodejs' };

import {
  deleteBotMessages,
  discordApi,
  guildId,
  listBotMessages,
  pickWelcomeChannel,
  probeMembersIntent,
  textChannelsOf,
} from '../lib/discordGuild.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function GET(request) {
  const setupKey =
    typeof process !== 'undefined' && process.env?.DISCORD_SETUP_KEY
      ? String(process.env.DISCORD_SETUP_KEY).trim()
      : '';
  const params = new URL(request.url).searchParams;
  if (!setupKey || params.get('setup') !== setupKey) {
    return json({ error: 'unauthorized' }, 401);
  }
  try {
    const channels = (await discordApi('GET', `/guilds/${guildId()}/channels`)) ?? [];
    const welcome = pickWelcomeChannel(textChannelsOf(channels));
    if (!welcome?.id) return json({ ok: false, error: 'no welcome channel' }, 404);

    const msgs = await listBotMessages(welcome.id);
    const membersIntent = await probeMembersIntent();

    if (params.get('confirm') !== '1') {
      return json({
        ok: true,
        action: 'welcome-cleanup-preview',
        note: 'Nic nie usunięto. Dodaj &confirm=1, żeby skasować.',
        channel: { id: welcome.id, name: welcome.name },
        botMessages: msgs.length,
        sample: msgs.slice(0, 5).map((m) => ({
          id: m.id,
          at: m.timestamp,
          preview: String(m.content || m.embeds?.[0]?.title || '').slice(0, 80),
        })),
        membersIntent,
      });
    }

    const result = await deleteBotMessages(welcome.id, msgs);
    return json({
      ok: true,
      action: 'welcome-cleanup',
      channel: { id: welcome.id, name: welcome.name },
      found: msgs.length,
      ...result,
      membersIntent,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return json({ ok: false, error: msg }, 500);
  }
}

export default async function handler(req, res) {
  const url =
    typeof req.url === 'string' && req.url.startsWith('http')
      ? req.url
      : `https://harakastudio.vercel.app${req.url || '/api/discord-welcome-cleanup'}`;
  const request = typeof Request !== 'undefined' && req instanceof Request ? req : new Request(url);
  const response = await GET(request);
  if (res && typeof res.end === 'function') {
    res.statusCode = response.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(await response.text());
    return;
  }
  return response;
}

/**
 * One-shot Haraka Bot setup: inspect the guild, ensure ✅, post the verify button.
 * GET /api/discord-bot-setup?setup=<DISCORD_SETUP_KEY>
 */
export const runtime = 'nodejs';
export const config = { runtime: 'nodejs' };

import { runGuildSetup } from '../lib/discordGuild.js';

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
  const asked = new URL(request.url).searchParams.get('setup');
  if (!setupKey || asked !== setupKey) {
    return json({ error: 'unauthorized' }, 401);
  }
  try {
    return json(await runGuildSetup());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return json({ ok: false, error: msg }, 500);
  }
}

export default async function handler(req, res) {
  const url =
    typeof req.url === 'string' && req.url.startsWith('http')
      ? req.url
      : `https://harakastudio.vercel.app${req.url || '/api/discord-bot-setup'}`;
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

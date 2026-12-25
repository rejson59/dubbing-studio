/**
 * Poll recently joined Discord members and post a personal welcome.
 * GET /api/discord-welcome-poll?setup=<DISCORD_SETUP_KEY>
 * Vercel Cron: Authorization Bearer CRON_SECRET
 */
export const runtime = 'nodejs';
export const config = { runtime: 'nodejs' };

import { greetRecentJoins } from '../lib/discordGuild.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function authorized(request) {
  const setupKey =
    typeof process !== 'undefined' && process.env?.DISCORD_SETUP_KEY
      ? String(process.env.DISCORD_SETUP_KEY).trim()
      : '';
  const cronSecret =
    typeof process !== 'undefined' && process.env?.CRON_SECRET
      ? String(process.env.CRON_SECRET).trim()
      : '';
  const url = new URL(request.url);
  if (setupKey && url.searchParams.get('setup') === setupKey) return true;
  const auth = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  if (cronSecret && auth === `Bearer ${cronSecret}`) return true;
  if (setupKey && auth === `Bearer ${setupKey}`) return true;
  return false;
}

export async function GET(request) {
  if (!authorized(request)) return json({ error: 'unauthorized' }, 401);
  try {
    return json({ ok: true, action: 'welcome-poll', ...(await greetRecentJoins()) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return json({ ok: false, error: msg }, 500);
  }
}

export default async function handler(req, res) {
  const url =
    typeof req.url === 'string' && req.url.startsWith('http')
      ? req.url
      : `https://harakastudio.vercel.app${req.url || '/api/discord-welcome-poll'}`;
  const headers = new Headers();
  const auth = req.headers?.authorization || req.headers?.Authorization;
  if (auth) headers.set('authorization', Array.isArray(auth) ? auth[0] : auth);
  const request =
    typeof Request !== 'undefined' && req instanceof Request
      ? req
      : new Request(url, { headers });
  const response = await GET(request);
  if (res && typeof res.end === 'function') {
    res.statusCode = response.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(await response.text());
    return;
  }
  return response;
}

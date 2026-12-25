/**
 * Discord Interactions — Vercel Edge.
 *
 * Discord signs the exact request bytes. A Node/Vite function often parses JSON
 * first, which breaks the signature and Discord reports "could not verify URL".
 * Edge gives us the raw body. tweetnacl is the verify path Discord documents,
 * so we do not depend on Web Crypto Ed25519 in the isolate.
 */
import nacl from 'tweetnacl';

export const config = { runtime: 'edge' };

const SUPABASE_FN =
  'https://hzbqzfimtroixnldzjeq.supabase.co/functions/v1/haraka-discord-bot';
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6YnF6ZmltdHJvaXhubGR6amVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1OTYzOTEsImV4cCI6MjEwODE3MjM5MX0.oeZWOaNd6p3wZBZQQu3QWjRHlrkxV_BFQRNSN-6YntE';

/** Public key from Discord Developer Portal (Haraka Bot). Not a secret. */
export const DISCORD_PUBLIC_KEY_FALLBACK =
  '5faa102190e5141114ac9d29ce626318735968a61136681f2a43e2b3f4c70d09';

export function hexToBytes(hex) {
  const clean = String(hex).trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) return null;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function envPublicKey() {
  try {
    const value =
      typeof process !== 'undefined' && process.env ? process.env.DISCORD_PUBLIC_KEY : '';
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

export function discordPublicKeys() {
  return [...new Set([envPublicKey(), DISCORD_PUBLIC_KEY_FALLBACK].filter(Boolean))];
}

export function verifyDiscordSignature(rawBody, signatureHex, timestamp) {
  if (!signatureHex || !timestamp) return false;
  const message = new TextEncoder().encode(String(timestamp) + rawBody);
  const signature = hexToBytes(signatureHex);
  if (!signature || signature.length !== 64) return false;
  for (const keyHex of discordPublicKeys()) {
    const publicKey = hexToBytes(keyHex);
    if (!publicKey || publicKey.length !== 32) continue;
    try {
      if (nacl.sign.detached.verify(message, signature, publicKey)) return true;
    } catch {
      /* try next key */
    }
  }
  return false;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export default async function handler(request) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return json({
      ok: true,
      service: 'haraka-discord-interactions',
      runtime: 'edge',
    });
  }
  if (request.method !== 'POST') {
    return json({ error: 'Method Not Allowed' }, 405);
  }

  const rawBody = await request.text();
  const signature = request.headers.get('X-Signature-Ed25519');
  const timestamp = request.headers.get('X-Signature-Timestamp');
  if (!verifyDiscordSignature(rawBody, signature, timestamp)) {
    return new Response('Invalid request signature', { status: 401 });
  }

  let interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  // PING — Discord's URL check. Must be { type: 1 } within ~3s.
  if (interaction?.type === 1) {
    return json({ type: 1 });
  }

  const upstream = await fetch(SUPABASE_FN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ANON_KEY}`,
      apikey: ANON_KEY,
      'X-Signature-Ed25519': signature || '',
      'X-Signature-Timestamp': timestamp || '',
    },
    body: rawBody,
  });
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

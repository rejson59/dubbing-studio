/**
 * Discord Interactions — Vercel Node function.
 *
 * Discord signs the exact request bytes. Keep bodyParser off and read the
 * stream (or Request.text) so Ed25519 matches. tweetnacl cannot run on Edge
 * here (it pulls Node crypto), so this stays on Node and uses node:crypto.
 */
import { Buffer } from 'node:buffer';
import { createPublicKey, verify as nodeVerify } from 'node:crypto';

export const config = { api: { bodyParser: false } };

const SUPABASE_FN =
  'https://hzbqzfimtroixnldzjeq.supabase.co/functions/v1/haraka-discord-bot';
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6YnF6ZmltdHJvaXhubGR6amVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1OTYzOTEsImV4cCI6MjEwODE3MjM5MX0.oeZWOaNd6p3wZBZQQu3QWjRHlrkxV_BFQRNSN-6YntE';

/** SPKI prefix for a 32-byte raw Ed25519 public key (RFC 8410). */
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** Public key from Discord Developer Portal (Haraka Bot). Not a secret. */
export const DISCORD_PUBLIC_KEY_FALLBACK =
  '5faa102190e5141114ac9d29ce626318735968a61136681f2a43e2b3f4c70d09';

export function hexToBytes(hex) {
  const clean = String(hex).trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) return null;
  return Buffer.from(clean, 'hex');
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

function verifyWithKey(message, signature, publicKeyHex) {
  const pub = hexToBytes(publicKeyHex);
  if (!pub || pub.length !== 32 || signature.length !== 64) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, pub]),
      format: 'der',
      type: 'spki',
    });
    return nodeVerify(null, message, key, signature);
  } catch {
    return false;
  }
}

export function verifyDiscordSignature(rawBody, signatureHex, timestamp) {
  if (!signatureHex || !timestamp) return false;
  const signature = hexToBytes(signatureHex);
  if (!signature || signature.length !== 64) return false;
  const message = Buffer.from(String(timestamp) + rawBody, 'utf8');
  return discordPublicKeys().some((keyHex) => verifyWithKey(message, signature, keyHex));
}

async function readNodeBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function header(req, name) {
  if (typeof req.headers?.get === 'function') return req.headers.get(name);
  const value = req.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value || null;
}

function jsonResult(data, status = 200) {
  return {
    status,
    json: data,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  };
}

export async function handleDiscordRequest(method, rawBody, signature, timestamp) {
  if (method === 'GET' || method === 'HEAD') {
    return jsonResult({
      ok: true,
      service: 'haraka-discord-interactions',
      runtime: 'node',
    });
  }
  if (method !== 'POST') {
    return jsonResult({ error: 'Method Not Allowed' }, 405);
  }

  if (!verifyDiscordSignature(rawBody, signature, timestamp)) {
    return { status: 401, text: 'Invalid request signature', headers: { 'Cache-Control': 'no-store' } };
  }

  let interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return jsonResult({ error: 'Invalid JSON' }, 400);
  }

  if (interaction?.type === 1) {
    return jsonResult({ type: 1 });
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
  return {
    status: upstream.status,
    text: await upstream.text(),
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      'Cache-Control': 'no-store',
    },
  };
}

function sendNode(res, result) {
  for (const [key, value] of Object.entries(result.headers || {})) {
    res.setHeader(key, value);
  }
  res.statusCode = result.status;
  if (result.json) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result.json));
    return;
  }
  res.end(result.text ?? '');
}

function sendWeb(result) {
  const headers = result.headers || {};
  if (result.json) {
    return new Response(JSON.stringify(result.json), { status: result.status, headers });
  }
  return new Response(result.text ?? '', { status: result.status, headers });
}

export default async function handler(req, res) {
  const isWeb = typeof Request !== 'undefined' && req instanceof Request;
  const method = isWeb ? req.method : req.method;
  const signature = header(req, 'X-Signature-Ed25519') || header(req, 'x-signature-ed25519');
  const timestamp = header(req, 'X-Signature-Timestamp') || header(req, 'x-signature-timestamp');
  const rawBody = method === 'POST' ? (isWeb ? await req.text() : await readNodeBody(req)) : '';
  const result = await handleDiscordRequest(method, rawBody, signature, timestamp);
  if (isWeb) return sendWeb(result);
  sendNode(res, result);
}

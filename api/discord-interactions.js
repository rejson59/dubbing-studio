/**
 * Discord Interactions endpoint on Vercel.
 * Discord does not send a Supabase API key, so the Edge Function URL fails verification.
 * This route answers PING locally and forwards the rest to Supabase with the public anon key.
 */
export const config = { api: { bodyParser: false } };

const SUPABASE_FN =
  'https://hzbqzfimtroixnldzjeq.supabase.co/functions/v1/haraka-discord-bot';
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6YnF6ZmltdHJvaXhubGR6amVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1OTYzOTEsImV4cCI6MjEwODE3MjM5MX0.oeZWOaNd6p3wZBZQQu3QWjRHlrkxV_BFQRNSN-6YntE';
const PUBLIC_KEY =
  process.env.DISCORD_PUBLIC_KEY?.trim() ||
  '5faa102190e5141114ac9d29ce626318735968a61136681f2a43e2b3f4c70d09';

function hexToBytes(hex) {
  const clean = String(hex).trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function verifyDiscordSignature(body, signatureHex, timestamp, publicKeyHex) {
  if (!signatureHex || !timestamp || !publicKeyHex) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      hexToBytes(publicKeyHex),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      hexToBytes(signatureHex),
      new TextEncoder().encode(timestamp + body),
    );
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    res.status(200).json({ ok: true, service: 'haraka-discord-interactions' });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const rawBody = await readRawBody(req);
  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const valid = await verifyDiscordSignature(rawBody, signature, timestamp, PUBLIC_KEY);
  if (!valid) {
    res.status(401).send('Invalid request signature');
    return;
  }

  let interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ error: 'Invalid JSON' });
    return;
  }

  if (interaction?.type === 1) {
    res.status(200).json({ type: 1 });
    return;
  }

  const upstream = await fetch(SUPABASE_FN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ANON_KEY}`,
      apikey: ANON_KEY,
      'X-Signature-Ed25519': String(signature || ''),
      'X-Signature-Timestamp': String(timestamp || ''),
    },
    body: rawBody,
  });
  const text = await upstream.text();
  res.status(upstream.status);
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
  res.send(text);
}

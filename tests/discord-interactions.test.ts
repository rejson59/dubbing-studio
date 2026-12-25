import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import nacl from 'tweetnacl';

import handler, {
  DISCORD_PUBLIC_KEY_FALLBACK,
  hexToBytes,
  verifyDiscordSignature,
} from '../api/discord-interactions.js';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('Discord interactions endpoint', () => {
  it('answers GET with a health payload', async () => {
    const res = await handler(new Request('https://harakastudio.vercel.app/api/discord-interactions'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, 'haraka-discord-interactions');
    assert.equal(body.runtime, 'edge');
  });

  it('rejects an unsigned POST so Discord cannot be spoofed', async () => {
    const res = await handler(
      new Request('https://harakastudio.vercel.app/api/discord-interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 1 }),
      }),
    );
    assert.equal(res.status, 401);
  });

  it('answers a signed PING with { type: 1 }', async () => {
    const pair = nacl.sign.keyPair();
    const publicKey = toHex(pair.publicKey);
    process.env.DISCORD_PUBLIC_KEY = publicKey;

    const rawBody = JSON.stringify({ type: 1 });
    const timestamp = '1700000000';
    const message = new TextEncoder().encode(timestamp + rawBody);
    const signature = toHex(nacl.sign.detached(message, pair.secretKey));

    assert.equal(verifyDiscordSignature(rawBody, signature, timestamp), true);

    const res = await handler(
      new Request('https://harakastudio.vercel.app/api/discord-interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': signature,
          'X-Signature-Timestamp': timestamp,
        },
        body: rawBody,
      }),
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { type: 1 });
  });

  it('keeps the public key from the Discord portal screenshot', () => {
    assert.match(DISCORD_PUBLIC_KEY_FALLBACK, /^[0-9a-f]{64}$/);
    assert.equal(hexToBytes(DISCORD_PUBLIC_KEY_FALLBACK)?.length, 32);
  });
});

describe('service worker update path', () => {
  it('bypasses the cache on hard reload and does not intercept /api', () => {
    const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    assert.match(sw, /skipWaiting/);
    assert.match(sw, /req\.cache === 'reload'/);
    assert.match(sw, /pathname\.startsWith\('\/api\/'\)/);
    assert.match(sw, /network first|Network-first|try the network first/i);
  });
});

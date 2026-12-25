import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import handler, {
  DISCORD_PUBLIC_KEY_FALLBACK,
  hexToBytes,
  verifyDiscordSignature,
} from '../api/discord-interactions.js';

function signedPing(rawBody = JSON.stringify({ type: 1 })) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const publicKeyHex = Buffer.from(der.subarray(der.length - 32)).toString('hex');
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;
  const timestamp = '1700000000';
  const message = Buffer.from(timestamp + rawBody, 'utf8');
  const signature = sign(null, message, privateKey).toString('hex');
  return { rawBody, timestamp, signature, publicKeyHex };
}

describe('Discord interactions endpoint', () => {
  it('answers GET with a health payload', async () => {
    const prev = process.env.DISCORD_PUBLIC_KEY;
    delete process.env.DISCORD_PUBLIC_KEY;
    try {
      const res = await handler(new Request('https://harakastudio.vercel.app/api/discord-interactions'));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.service, 'haraka-discord-interactions');
      assert.equal(body.runtime, 'node');
      assert.equal(body.publicKeyPrefix, DISCORD_PUBLIC_KEY_FALLBACK.slice(0, 8));
    } finally {
      if (prev === undefined) delete process.env.DISCORD_PUBLIC_KEY;
      else process.env.DISCORD_PUBLIC_KEY = prev;
    }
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
    const { rawBody, timestamp, signature } = signedPing();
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

  it('rejects a PING whose signature does not match the body', async () => {
    const { timestamp, signature } = signedPing();
    const res = await handler(
      new Request('https://harakastudio.vercel.app/api/discord-interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': signature,
          'X-Signature-Timestamp': timestamp,
        },
        body: JSON.stringify({ type: 1, extra: true }),
      }),
    );
    assert.equal(res.status, 401);
  });

  it('keeps the public key copied from the Discord portal', () => {
    assert.equal(
      DISCORD_PUBLIC_KEY_FALLBACK,
      '5faa102190e5141114ac9d29ee626318735968a61136681f2a43e2b3f4c70d09',
    );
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

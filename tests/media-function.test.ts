import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const TOKEN = 't'.repeat(48);
const rows = new Map<string, Record<string, unknown>>();
const files = new Map<string, Uint8Array>();
let storageDown = false;
let handler: (req: Request) => Promise<Response> = async () => new Response(null);

(globalThis as Record<string, unknown>).Deno = {
  env: { get: (name: string) => (name === 'SUPABASE_URL' ? 'https://backend.test' : 'service-key') },
  serve: (fn: typeof handler) => {
    handler = fn;
  },
};

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  assert.equal(new Headers(init.headers).get('authorization'), 'Bearer service-key');
  const id = url.searchParams.get('id')?.slice(3) ?? '';
  if (url.pathname.endsWith('/haraka_rooms')) return Response.json(id === 'ROOM-1' ? [{ channel_secret: TOKEN }] : []);
  if (url.pathname.endsWith('/haraka_media')) {
    if (method === 'POST') {
      const row = JSON.parse(String(init.body));
      rows.set(row.id, row);
      return new Response(null, { status: 201 });
    }
    if (method === 'DELETE') {
      rows.delete(id);
      return new Response(null, { status: 204 });
    }
    return Response.json(rows.has(id) ? [rows.get(id)] : []);
  }
  if (storageDown) return new Response('down', { status: 503 });
  if (method === 'DELETE') {
    for (const path of JSON.parse(String(init.body)).prefixes) files.delete(path);
    return Response.json([]);
  }
  const path = url.pathname.split('/haraka-audio/')[1];
  if (method === 'POST') {
    files.set(path, init.body as Uint8Array);
    return Response.json({});
  }
  return files.has(path) ? new Response(files.get(path) as BodyInit) : new Response(null, { status: 404 });
};

const source = '../supabase/functions/haraka-media/index.ts';
await import(source);

const call = (method: string, headers: Record<string, string> = {}, body?: string) =>
  handler(
    new Request('https://fn.test/haraka-media', {
      method,
      body,
      headers: { 'x-room-id': 'room-1', 'x-room-token': TOKEN, 'x-audio-id': 'a1', ...headers },
    })
  );

test('haraka-media has no imports: with them the deployed function did not start', () => {
  assert.doesNotMatch(readFileSync(new URL(source, import.meta.url), 'utf8'), /^\s*import\s/m);
});

test('haraka-media answers the preflight for every header the client sends', async () => {
  const res = await call('OPTIONS');
  assert.equal(res.status, 204);
  const allowed = res.headers.get('access-control-allow-headers') ?? '';
  for (const name of ['content-type', 'x-room-id', 'x-room-token', 'x-audio-id', 'x-kind', 'x-mime-type', 'x-label', 'x-uploader', 'x-duration'])
    assert.ok(allowed.includes(name), name);
});

test('haraka-media stores, returns and deletes a file', async () => {
  const up = await call('POST', { 'x-mime-type': 'audio/wav', 'x-kind': 'ref_sample', 'x-label': encodeURIComponent('Żółć') }, 'abc');
  assert.equal(up.status, 200);
  assert.equal(rows.get('a1')?.label, 'Żółć');
  const down = await call('GET');
  assert.equal(await down.text(), 'abc');
  // The address is the same for every file: a cached answer would replace all the others.
  assert.equal(down.headers.get('cache-control'), 'no-store');
  assert.equal((await call('DELETE')).status, 200);
  assert.equal(files.size, 0);
  assert.equal((await call('GET')).status, 404);
});

test('haraka-media stores types the bucket refuses as plain bytes', async () => {
  await call('POST', { 'x-mime-type': 'video/mp4' }, 'abc');
  assert.equal(rows.get('a1')?.mime_type, 'application/octet-stream');
  await call('DELETE');
});

test('haraka-media refuses a wrong token and another room\'s file', async () => {
  assert.equal((await call('GET', { 'x-room-token': 'x'.repeat(48) })).status, 401);
  rows.set('a1', { id: 'a1', room_id: 'OTHER' });
  assert.equal((await call('POST', {}, 'abc')).status, 403);
  rows.clear();
});

test('haraka-media failures keep CORS headers, so the browser shows the reason', async () => {
  storageDown = true;
  const res = await call('POST', {}, 'abc');
  storageDown = false;
  assert.equal(res.status, 500);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(rows.size, 0);
});

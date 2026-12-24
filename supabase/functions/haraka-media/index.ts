// No external imports on purpose: with supabase-js imported from a URL the deployed function failed to
// start (BOOT_ERROR) and browsers saw every request as "Failed to fetch". Plain REST needs nothing.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-room-id, x-room-token, x-audio-id, x-kind, x-mime-type, x-label, x-uploader, x-duration',
  'Access-Control-Max-Age': '86400',
};

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_KINDS = new Set(['take', 'sfx', 'music', 'original', 'voice_sample', 'ref_sample']);
const BUCKET = 'haraka-audio';
const BUCKET_MIME_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/flac',
  'audio/aac',
  'audio/x-m4a',
]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function safeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

function safeRoomId(raw: string): string {
  return raw.trim().toUpperCase();
}

function mimeToExt(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('flac')) return 'flac';
  if (m.includes('wav')) return 'wav';
  return 'bin';
}

function constantTimeEq(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Calls the project's own REST or Storage API with the service key. */
function backend(path: string, init: RequestInit = {}): Promise<Response> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) throw new Error('server_misconfigured');
  const headers = new Headers(init.headers);
  headers.set('apikey', serviceKey);
  headers.set('Authorization', `Bearer ${serviceKey}`);
  return fetch(`${supabaseUrl}${path}`, { ...init, headers });
}

async function selectOne<T>(table: string, filters: Record<string, string>, columns: string): Promise<T | null> {
  const query = new URLSearchParams({ select: columns, limit: '1' });
  for (const [column, value] of Object.entries(filters)) query.set(column, `eq.${value}`);
  const res = await backend(`/rest/v1/${table}?${query}`);
  if (!res.ok) throw new Error(`select ${table}: ${res.status} ${await res.text()}`);
  const rows = (await res.json()) as T[];
  return rows[0] ?? null;
}

function decodeHeader(raw: string | null): string {
  try {
    return decodeURIComponent(raw ?? '');
  } catch {
    return raw ?? '';
  }
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const roomId = safeRoomId(req.headers.get('x-room-id') ?? url.searchParams.get('room_id') ?? '');
  const token = (req.headers.get('x-room-token') ?? url.searchParams.get('token') ?? '').trim();
  const audioId = safeId(req.headers.get('x-audio-id') ?? url.searchParams.get('audio_id') ?? '');

  if (!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(roomId) || token.length < 16) {
    return json({ ok: false, error: 'unauthorized', message: 'Brak poprawnego kodu pokoju lub tokenu.' }, 401);
  }

  const room = await selectOne<{ channel_secret: string }>('haraka_rooms', { id: roomId }, 'channel_secret');
  if (!room || !constantTimeEq(String(room.channel_secret), token)) {
    return json({ ok: false, error: 'unauthorized', message: 'Brak dostępu do pokoju.' }, 401);
  }

  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
    return json({ ok: false, error: 'method_not_allowed' }, 405);
  }
  if (!audioId) return json({ ok: false, error: 'missing_audio_id' }, 400);

  if (req.method === 'GET') {
    const meta = await selectOne<{ storage_path: string; mime_type: string }>(
      'haraka_media',
      { id: audioId, room_id: roomId },
      'storage_path,mime_type',
    );
    if (!meta) return json({ ok: false, error: 'not_found' }, 404);

    const file = await backend(`/storage/v1/object/${BUCKET}/${meta.storage_path}`);
    if (!file.ok) {
      await file.body?.cancel();
      return json({ ok: false, error: 'storage_not_found' }, 404);
    }
    return new Response(file.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': meta.mime_type || 'application/octet-stream',
        // Every file has the same address and only a header tells them apart, so a cached answer
        // would be given out for every other file. The studio keeps its own copies.
        'Cache-Control': 'no-store',
      },
    });
  }

  if (req.method === 'DELETE') {
    const meta = await selectOne<{ storage_path: string }>(
      'haraka_media',
      { id: audioId, room_id: roomId },
      'storage_path',
    );
    if (meta) {
      const removed = await backend(`/storage/v1/object/${BUCKET}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [meta.storage_path] }),
      });
      if (!removed.ok) throw new Error(`storage delete: ${removed.status} ${await removed.text()}`);
      const query = new URLSearchParams({ id: `eq.${audioId}`, room_id: `eq.${roomId}` });
      const row = await backend(`/rest/v1/haraka_media?${query}`, { method: 'DELETE' });
      if (!row.ok) throw new Error(`delete haraka_media: ${row.status} ${await row.text()}`);
    }
    return json({ ok: true, id: audioId });
  }

  const existing = await selectOne<{ room_id: string }>('haraka_media', { id: audioId }, 'room_id');
  if (existing && existing.room_id !== roomId) {
    return json({ ok: false, error: 'forbidden_id_collision' }, 403);
  }

  const kindRaw = (req.headers.get('x-kind') ?? url.searchParams.get('kind') ?? 'take').trim();
  const kind = ALLOWED_KINDS.has(kindRaw) ? kindRaw : 'take';
  const rawMime = (req.headers.get('x-mime-type') ?? req.headers.get('content-type') ?? 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  // The bucket accepts only these types; anything else is stored as plain bytes.
  const mimeType = BUCKET_MIME_TYPES.has(rawMime) ? rawMime : 'application/octet-stream';
  const label = decodeHeader(req.headers.get('x-label')).slice(0, 120);
  const uploader = decodeHeader(req.headers.get('x-uploader')).slice(0, 64);
  const durationSec = Math.max(0, Number(req.headers.get('x-duration') ?? 0) || 0);

  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength === 0) return json({ ok: false, error: 'empty_body', message: 'Plik jest pusty.' }, 400);
  if (buf.byteLength > MAX_BYTES) {
    return json({ ok: false, error: 'file_too_large', message: 'Maksymalny rozmiar pliku to 25 MB.' }, 413);
  }

  const storagePath = `${roomId}/${audioId}.${mimeToExt(rawMime)}`;
  const stored = await backend(`/storage/v1/object/${BUCKET}/${storagePath}`, {
    method: 'POST',
    headers: { 'Content-Type': mimeType, 'x-upsert': 'true' },
    body: buf,
  });
  if (!stored.ok) throw new Error(`storage upload: ${stored.status} ${await stored.text()}`);
  await stored.body?.cancel();

  const row = {
    id: audioId,
    room_id: roomId,
    kind,
    storage_path: storagePath,
    mime_type: mimeType,
    size_bytes: buf.byteLength,
    duration_sec: durationSec,
    label,
    uploaded_by: uploader,
  };
  const saved = await backend('/rest/v1/haraka_media?on_conflict=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!saved.ok) throw new Error(`upsert haraka_media: ${saved.status} ${await saved.text()}`);

  const { storage_path: _path, ...publicRow } = row;
  return json({ ok: true, ...publicRow });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  try {
    return await handle(req);
  } catch (e) {
    // Always answer with CORS headers, or the browser hides the reason behind "Failed to fetch".
    console.error('haraka-media', e);
    return json({ ok: false, error: 'server_error', message: 'Serwer plików nie zapisał ani nie odczytał pliku.' }, 500);
  }
});

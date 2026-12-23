import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: 'server_misconfigured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const roomId = safeRoomId(req.headers.get('x-room-id') ?? url.searchParams.get('room_id') ?? '');
  const token = (req.headers.get('x-room-token') ?? url.searchParams.get('token') ?? '').trim();
  const audioId = safeId(req.headers.get('x-audio-id') ?? url.searchParams.get('audio_id') ?? '');

  if (!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(roomId) || token.length < 16) {
    return json({ ok: false, error: 'unauthorized', message: 'Brak poprawnego kodu pokoju lub tokenu.' }, 401);
  }

  const { data: room, error: roomErr } = await admin
    .from('haraka_rooms')
    .select('id, channel_secret')
    .eq('id', roomId)
    .maybeSingle();

  if (roomErr || !room || !constantTimeEq(String(room.channel_secret), token)) {
    return json({ ok: false, error: 'unauthorized', message: 'Brak dostępu do pokoju.' }, 401);
  }

  if (req.method === 'GET') {
    if (!audioId) {
      return json({ ok: false, error: 'missing_audio_id' }, 400);
    }
    const { data: meta, error: metaErr } = await admin
      .from('haraka_media')
      .select('id, storage_path, mime_type, size_bytes')
      .eq('id', audioId)
      .eq('room_id', roomId)
      .maybeSingle();

    if (metaErr || !meta) {
      return json({ ok: false, error: 'not_found' }, 404);
    }

    const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(meta.storage_path);
    if (dlErr || !blob) {
      return json({ ok: false, error: 'storage_not_found' }, 404);
    }

    return new Response(blob, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': meta.mime_type || 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    if (!audioId) {
      return json({ ok: false, error: 'missing_audio_id' }, 400);
    }
    const { data: existing } = await admin
      .from('haraka_media')
      .select('id, room_id')
      .eq('id', audioId)
      .maybeSingle();
    if (existing && existing.room_id !== roomId) {
      return json({ ok: false, error: 'forbidden_id_collision' }, 403);
    }

    const kindRaw = (req.headers.get('x-kind') ?? url.searchParams.get('kind') ?? 'take').trim();
    const kind = ALLOWED_KINDS.has(kindRaw) ? kindRaw : 'take';
    const rawMime = (
      req.headers.get('x-mime-type') ??
      req.headers.get('content-type') ??
      'audio/webm'
    )
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mimeType = rawMime.startsWith('audio/') ? rawMime : 'application/octet-stream';
    const label = decodeURIComponent(req.headers.get('x-label') ?? '').slice(0, 120);
    const uploader = decodeURIComponent(req.headers.get('x-uploader') ?? '').slice(0, 64);
    const durationSec = Math.max(0, Number(req.headers.get('x-duration') ?? 0) || 0);

    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength === 0) {
      return json({ ok: false, error: 'empty_body' }, 400);
    }
    if (buf.byteLength > MAX_BYTES) {
      return json({ ok: false, error: 'file_too_large', message: 'Maksymalny rozmiar pliku audio to 25 MB.' }, 413);
    }

    const storagePath = `${roomId}/${audioId}.${mimeToExt(mimeType)}`;
    const { error: upErr } = await admin.storage.from(BUCKET).upload(storagePath, buf, {
      contentType: mimeType,
      upsert: true,
    });
    if (upErr) {
      return json({ ok: false, error: 'upload_failed', message: upErr.message }, 500);
    }

    const { error: dbErr } = await admin.from('haraka_media').upsert(
      {
        id: audioId,
        room_id: roomId,
        kind,
        storage_path: storagePath,
        mime_type: mimeType,
        size_bytes: buf.byteLength,
        duration_sec: durationSec,
        label,
        uploaded_by: uploader,
      },
      { onConflict: 'id' },
    );

    if (dbErr) {
      return json({ ok: false, error: 'db_failed', message: dbErr.message }, 500);
    }

    return json({
      ok: true,
      id: audioId,
      room_id: roomId,
      kind,
      mime_type: mimeType,
      size_bytes: buf.byteLength,
      duration_sec: durationSec,
      label,
      uploaded_by: uploader,
    });
  }

  if (req.method === 'DELETE') {
    if (!audioId) {
      return json({ ok: false, error: 'missing_audio_id' }, 400);
    }
    const { data: meta } = await admin
      .from('haraka_media')
      .select('id, storage_path')
      .eq('id', audioId)
      .eq('room_id', roomId)
      .maybeSingle();

    if (meta?.storage_path) {
      await admin.storage.from(BUCKET).remove([meta.storage_path]);
    }
    await admin.from('haraka_media').delete().eq('id', audioId).eq('room_id', roomId);
    return json({ ok: true, id: audioId });
  }

  return json({ ok: false, error: 'method_not_allowed' }, 405);
});

-- Haraka Studio collaborative workspace schema (isolated haraka_* prefix in rejson-widgets)
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.haraka_rooms (
  id text PRIMARY KEY CHECK (id ~ '^[A-Z0-9][A-Z0-9_-]{3,31}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  pin_hash text NOT NULL,
  channel_secret text NOT NULL,
  project_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  version bigint NOT NULL DEFAULT 1,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.haraka_room_attempts (
  room_id text PRIMARY KEY REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  failed_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);

CREATE TABLE IF NOT EXISTS public.haraka_media (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 160),
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('take', 'sfx', 'music', 'original', 'voice_sample', 'ref_sample')),
  storage_path text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  duration_sec double precision NOT NULL DEFAULT 0,
  label text NOT NULL DEFAULT '',
  uploaded_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS haraka_media_room_idx ON public.haraka_media (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.haraka_voice_samples (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 160),
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('collaborator', 'character_ref')),
  subject_name text NOT NULL CHECK (char_length(subject_name) BETWEEN 1 AND 80),
  character_key text,
  audio_id text,
  mime_type text,
  duration_sec double precision NOT NULL DEFAULT 0,
  features_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  waveform_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  uploaded_by text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS haraka_voice_samples_room_idx ON public.haraka_voice_samples (room_id, kind, created_at DESC);

ALTER TABLE public.haraka_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.haraka_room_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.haraka_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.haraka_voice_samples ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.haraka_rooms FROM anon, authenticated;
REVOKE ALL ON TABLE public.haraka_room_attempts FROM anon, authenticated;
REVOKE ALL ON TABLE public.haraka_media FROM anon, authenticated;
REVOKE ALL ON TABLE public.haraka_voice_samples FROM anon, authenticated;

-- Private storage bucket for Haraka Studio recorded takes and casting samples
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'haraka-audio',
  'haraka-audio',
  false,
  26214400,
  ARRAY['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/aac', 'audio/x-m4a', 'application/octet-stream']
)
ON CONFLICT (id) DO NOTHING;

-- Internal helper: verify room token
CREATE OR REPLACE FUNCTION public.haraka_verify_token(p_room_id text, p_token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.haraka_rooms r
    WHERE r.id = upper(trim(p_room_id))
      AND r.channel_secret = trim(p_token)
  );
$$;

REVOKE ALL ON FUNCTION public.haraka_verify_token(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.haraka_create_room(
  p_room_id text,
  p_name text,
  p_pin text,
  p_project_json jsonb DEFAULT '{}'::jsonb,
  p_created_by text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_pin text := trim(coalesce(p_pin, ''));
  v_secret text;
  v_row public.haraka_rooms%ROWTYPE;
BEGIN
  IF v_id !~ '^[A-Z0-9][A-Z0-9_-]{3,31}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_room_id', 'message', 'Kod pokoju musi mieć 4–32 znaki (A-Z, 0-9, - lub _).');
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 120 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_name', 'message', 'Podaj nazwę pokoju (1–120 znaków).');
  END IF;
  IF char_length(v_pin) < 4 OR char_length(v_pin) > 24 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin', 'message', 'PIN musi mieć 4–24 znaki.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.haraka_rooms WHERE id = v_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'room_exists', 'message', 'Pokój o takim kodzie już istnieje. Wybierz inny lub dołącz.');
  END IF;

  v_secret := encode(extensions.gen_random_bytes(24), 'hex');

  INSERT INTO public.haraka_rooms (id, name, pin_hash, channel_secret, project_json, version, updated_by)
  VALUES (
    v_id,
    v_name,
    extensions.crypt(v_pin, extensions.gen_salt('bf')),
    v_secret,
    coalesce(p_project_json, '{}'::jsonb),
    1,
    left(coalesce(trim(p_created_by), ''), 64)
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'room_id', v_row.id,
    'name', v_row.name,
    'channel_secret', v_row.channel_secret,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'project_json', v_row.project_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_join_room(
  p_room_id text,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pin text := trim(coalesce(p_pin, ''));
  v_row public.haraka_rooms%ROWTYPE;
  v_att public.haraka_room_attempts%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.haraka_rooms WHERE id = v_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Nie znaleziono pokoju o podanym kodzie.');
  END IF;

  SELECT * INTO v_att FROM public.haraka_room_attempts WHERE room_id = v_id FOR UPDATE;
  IF FOUND AND v_att.locked_until IS NOT NULL AND v_att.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited', 'message', 'Za dużo błędnych prób PIN. Odczekaj chwilę i spróbuj ponownie.');
  END IF;

  IF extensions.crypt(v_pin, v_row.pin_hash) <> v_row.pin_hash THEN
    IF NOT FOUND OR v_att.window_started_at < now() - interval '5 minutes' THEN
      INSERT INTO public.haraka_room_attempts (room_id, failed_count, window_started_at, locked_until)
      VALUES (v_id, 1, now(), NULL)
      ON CONFLICT (room_id) DO UPDATE
        SET failed_count = 1, window_started_at = now(), locked_until = NULL;
    ELSE
      UPDATE public.haraka_room_attempts
      SET failed_count = v_att.failed_count + 1,
          locked_until = CASE WHEN v_att.failed_count + 1 >= 12 THEN now() + interval '2 minutes' ELSE NULL END
      WHERE room_id = v_id;
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'wrong_pin', 'message', 'Nieprawidłowy PIN pokoju.');
  END IF;

  DELETE FROM public.haraka_room_attempts WHERE room_id = v_id;

  RETURN jsonb_build_object(
    'ok', true,
    'room_id', v_row.id,
    'name', v_row.name,
    'channel_secret', v_row.channel_secret,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'project_json', v_row.project_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_get_room(
  p_room_id text,
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_row public.haraka_rooms%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju (błędny token lub zmieniony PIN).');
  END IF;

  SELECT * INTO v_row FROM public.haraka_rooms WHERE id = v_id;

  RETURN jsonb_build_object(
    'ok', true,
    'room_id', v_row.id,
    'name', v_row.name,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'project_json', v_row.project_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_save_room(
  p_room_id text,
  p_token text,
  p_project_json jsonb,
  p_expected_version bigint DEFAULT NULL,
  p_updated_by text DEFAULT '',
  p_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_row public.haraka_rooms%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT * INTO v_row FROM public.haraka_rooms WHERE id = v_id FOR UPDATE;

  IF p_expected_version IS NOT NULL AND v_row.version <> p_expected_version THEN
    RETURN jsonb_build_object(
      'ok', false,
      'conflict', true,
      'version', v_row.version,
      'updated_by', v_row.updated_by,
      'updated_at', v_row.updated_at,
      'project_json', v_row.project_json
    );
  END IF;

  UPDATE public.haraka_rooms
  SET project_json = coalesce(p_project_json, project_json),
      name = CASE WHEN p_name IS NOT NULL AND char_length(trim(p_name)) BETWEEN 1 AND 120 THEN trim(p_name) ELSE name END,
      version = version + 1,
      updated_by = left(coalesce(trim(p_updated_by), ''), 64),
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'conflict', false,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'name', v_row.name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_list_media(
  p_room_id text,
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_items jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'kind', m.kind,
    'mime_type', m.mime_type,
    'size_bytes', m.size_bytes,
    'duration_sec', m.duration_sec,
    'label', m.label,
    'uploaded_by', m.uploaded_by,
    'created_at', m.created_at
  ) ORDER BY m.created_at DESC), '[]'::jsonb)
  INTO v_items
  FROM public.haraka_media m
  WHERE m.room_id = v_id;

  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_list_voice_samples(
  p_room_id text,
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_items jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'room_id', s.room_id,
    'kind', s.kind,
    'subject_name', s.subject_name,
    'character_key', s.character_key,
    'audio_id', s.audio_id,
    'mime_type', s.mime_type,
    'duration_sec', s.duration_sec,
    'features_json', s.features_json,
    'waveform_json', s.waveform_json,
    'uploaded_by', s.uploaded_by,
    'notes', s.notes,
    'created_at', s.created_at
  ) ORDER BY s.created_at DESC), '[]'::jsonb)
  INTO v_items
  FROM public.haraka_voice_samples s
  WHERE s.room_id = v_id;

  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_upsert_voice_sample(
  p_room_id text,
  p_token text,
  p_sample_id text,
  p_kind text,
  p_subject_name text,
  p_character_key text,
  p_audio_id text,
  p_mime_type text,
  p_duration_sec double precision,
  p_features_json jsonb,
  p_waveform_json jsonb,
  p_uploaded_by text,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_row public.haraka_voice_samples%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized');
  END IF;
  IF p_kind NOT IN ('collaborator', 'character_ref') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_kind');
  END IF;

  INSERT INTO public.haraka_voice_samples (
    id, room_id, kind, subject_name, character_key, audio_id, mime_type,
    duration_sec, features_json, waveform_json, uploaded_by, notes
  )
  VALUES (
    left(trim(p_sample_id), 160),
    v_id,
    p_kind,
    left(trim(coalesce(p_subject_name, 'Nieznany')), 80),
    nullif(left(trim(coalesce(p_character_key, '')), 80), ''),
    nullif(left(trim(coalesce(p_audio_id, '')), 160), ''),
    nullif(left(trim(coalesce(p_mime_type, '')), 80), ''),
    greatest(0, coalesce(p_duration_sec, 0)),
    coalesce(p_features_json, '{}'::jsonb),
    coalesce(p_waveform_json, '[]'::jsonb),
    left(trim(coalesce(p_uploaded_by, '')), 64),
    left(coalesce(p_notes, ''), 300)
  )
  ON CONFLICT (id) DO UPDATE
    SET subject_name = EXCLUDED.subject_name,
        character_key = EXCLUDED.character_key,
        audio_id = EXCLUDED.audio_id,
        mime_type = EXCLUDED.mime_type,
        duration_sec = EXCLUDED.duration_sec,
        features_json = EXCLUDED.features_json,
        waveform_json = EXCLUDED.waveform_json,
        uploaded_by = EXCLUDED.uploaded_by,
        notes = EXCLUDED.notes
  WHERE public.haraka_voice_samples.room_id = v_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'conflict_other_room');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'sample', jsonb_build_object(
      'id', v_row.id,
      'room_id', v_row.room_id,
      'kind', v_row.kind,
      'subject_name', v_row.subject_name,
      'character_key', v_row.character_key,
      'audio_id', v_row.audio_id,
      'mime_type', v_row.mime_type,
      'duration_sec', v_row.duration_sec,
      'features_json', v_row.features_json,
      'waveform_json', v_row.waveform_json,
      'uploaded_by', v_row.uploaded_by,
      'notes', v_row.notes,
      'created_at', v_row.created_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_delete_voice_sample(
  p_room_id text,
  p_token text,
  p_sample_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized');
  END IF;

  DELETE FROM public.haraka_voice_samples
  WHERE id = p_sample_id AND room_id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.haraka_create_room(text, text, text, jsonb, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_join_room(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_get_room(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_save_room(text, text, jsonb, bigint, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_list_media(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_list_voice_samples(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_upsert_voice_sample(text, text, text, text, text, text, text, text, double precision, jsonb, jsonb, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_delete_voice_sample(text, text, text) TO anon, authenticated;

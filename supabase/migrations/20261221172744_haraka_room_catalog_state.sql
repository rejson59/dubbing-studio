CREATE TABLE IF NOT EXISTS public.haraka_room_catalog_state (
  room_id text PRIMARY KEY REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  custom_series_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  cast_bindings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  episode_meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.haraka_room_catalog_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.haraka_room_catalog_state FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.haraka_get_room_catalog_state(p_room_id text, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_row public.haraka_room_catalog_state%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT * INTO v_row FROM public.haraka_room_catalog_state WHERE room_id = v_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'custom_series_json', '[]'::jsonb,
      'cast_bindings_json', '{}'::jsonb,
      'episode_meta_json', '{}'::jsonb,
      'updated_by', '',
      'updated_at', null
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'custom_series_json', v_row.custom_series_json,
    'cast_bindings_json', v_row.cast_bindings_json,
    'episode_meta_json', v_row.episode_meta_json,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_save_room_catalog_state(
  p_room_id text,
  p_token text,
  p_custom_series_json jsonb,
  p_cast_bindings_json jsonb,
  p_episode_meta_json jsonb,
  p_updated_by text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  IF p_custom_series_json IS NULL OR jsonb_typeof(p_custom_series_json) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowa lista seriali.');
  END IF;
  IF p_cast_bindings_json IS NULL OR jsonb_typeof(p_cast_bindings_json) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowe przypisania obsady.');
  END IF;
  IF p_episode_meta_json IS NULL OR jsonb_typeof(p_episode_meta_json) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowe statusy odcinków.');
  END IF;

  INSERT INTO public.haraka_room_catalog_state (
    room_id, custom_series_json, cast_bindings_json, episode_meta_json, updated_by, updated_at
  ) VALUES (
    v_id,
    p_custom_series_json,
    p_cast_bindings_json,
    p_episode_meta_json,
    left(coalesce(trim(p_updated_by), ''), 64),
    now()
  )
  ON CONFLICT (room_id) DO UPDATE SET
    custom_series_json = EXCLUDED.custom_series_json,
    cast_bindings_json = EXCLUDED.cast_bindings_json,
    episode_meta_json = EXCLUDED.episode_meta_json,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  RETURN jsonb_build_object('ok', true, 'updated_at', now());
END;
$function$;

GRANT EXECUTE ON FUNCTION public.haraka_get_room_catalog_state(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_save_room_catalog_state(text, text, jsonb, jsonb, jsonb, text) TO anon, authenticated;

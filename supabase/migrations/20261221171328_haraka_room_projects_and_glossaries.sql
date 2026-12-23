CREATE TABLE IF NOT EXISTS public.haraka_room_projects (
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  name text NOT NULL DEFAULT 'Projekt',
  series_id text,
  series_title text,
  episode_code text,
  episode_title text,
  progress_recorded integer NOT NULL DEFAULT 0,
  progress_approved integer NOT NULL DEFAULT 0,
  progress_total integer NOT NULL DEFAULT 0,
  version bigint NOT NULL DEFAULT 1,
  project_json jsonb NOT NULL,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, project_id)
);

CREATE INDEX IF NOT EXISTS haraka_room_projects_room_updated_idx
  ON public.haraka_room_projects (room_id, updated_at DESC);

ALTER TABLE public.haraka_room_projects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.haraka_room_projects FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.haraka_room_glossaries (
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  series_key text NOT NULL,
  entries_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, series_key)
);

ALTER TABLE public.haraka_room_glossaries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.haraka_room_glossaries FROM anon, authenticated;

-- Backfill any non-empty current project from haraka_rooms into haraka_room_projects
INSERT INTO public.haraka_room_projects (
  room_id, project_id, name, series_id, series_title, episode_code, episode_title,
  progress_recorded, progress_approved, progress_total, version, project_json, updated_by, updated_at
)
SELECT
  r.id,
  left(trim(r.project_json->>'id'), 120),
  left(coalesce(nullif(trim(r.project_json->>'name'), ''), r.name), 160),
  nullif(left(trim(coalesce(r.project_json->>'seriesId', '')), 80), ''),
  nullif(left(trim(coalesce(r.project_json->>'seriesTitle', '')), 120), ''),
  nullif(left(trim(coalesce(r.project_json->>'episodeCode', '')), 40), ''),
  nullif(left(trim(coalesce(r.project_json->>'episodeTitle', '')), 160), ''),
  0,
  0,
  coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(r.project_json->'cues') = 'array' THEN r.project_json->'cues' ELSE '[]'::jsonb END), 0),
  GREATEST(r.version, 1),
  r.project_json,
  r.updated_by,
  r.updated_at
FROM public.haraka_rooms r
WHERE r.project_json IS NOT NULL
  AND jsonb_typeof(r.project_json) = 'object'
  AND coalesce(trim(r.project_json->>'id'), '') <> ''
ON CONFLICT (room_id, project_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.haraka_list_room_projects(p_room_id text, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_items jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t) ORDER BY t.updated_at DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT
      project_id,
      name,
      series_id,
      series_title,
      episode_code,
      episode_title,
      progress_recorded,
      progress_approved,
      progress_total,
      version,
      updated_by,
      updated_at
    FROM public.haraka_room_projects
    WHERE room_id = v_id
    ORDER BY updated_at DESC
    LIMIT 100
  ) t;

  RETURN jsonb_build_object('ok', true, 'projects', v_items);
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_get_room_project(p_room_id text, p_token text, p_project_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pid text := left(trim(coalesce(p_project_id, '')), 120);
  v_row public.haraka_room_projects%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT * INTO v_row FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Nie znaleziono projektu w bibliotece pokoju.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'project_id', v_row.project_id,
    'name', v_row.name,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'project_json', v_row.project_json
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_save_room_project(
  p_room_id text,
  p_token text,
  p_project_id text,
  p_project_json jsonb,
  p_expected_version bigint DEFAULT NULL::bigint,
  p_updated_by text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pid text := left(trim(coalesce(p_project_id, '')), 120);
  v_existing public.haraka_room_projects%ROWTYPE;
  v_row public.haraka_room_projects%ROWTYPE;
  v_count integer;
  v_cues jsonb;
  v_total integer := 0;
  v_recorded integer := 0;
  v_approved integer := 0;
  v_name text;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;
  IF v_pid = '' OR p_project_json IS NULL OR jsonb_typeof(p_project_json) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowe dane projektu.');
  END IF;

  SELECT * INTO v_existing FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid FOR UPDATE;
  IF FOUND THEN
    IF p_expected_version IS NOT NULL AND v_existing.version <> p_expected_version THEN
      RETURN jsonb_build_object(
        'ok', false,
        'conflict', true,
        'project_id', v_existing.project_id,
        'version', v_existing.version,
        'updated_by', v_existing.updated_by,
        'updated_at', v_existing.updated_at,
        'project_json', v_existing.project_json
      );
    END IF;
  ELSE
    SELECT count(*) INTO v_count FROM public.haraka_room_projects WHERE room_id = v_id;
    IF v_count >= 100 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'limit_reached', 'message', 'Osiągnięto limit 100 odcinków w pokoju.');
    END IF;
  END IF;

  v_cues := CASE WHEN jsonb_typeof(p_project_json->'cues') = 'array' THEN p_project_json->'cues' ELSE '[]'::jsonb END;
  SELECT
    count(*),
    count(*) FILTER (WHERE c->>'status' IN ('recorded', 'approved')),
    count(*) FILTER (WHERE c->>'status' = 'approved')
  INTO v_total, v_recorded, v_approved
  FROM jsonb_array_elements(v_cues) c;

  v_name := left(coalesce(nullif(trim(p_project_json->>'name'), ''), 'Projekt bez nazwy'), 160);

  INSERT INTO public.haraka_room_projects (
    room_id, project_id, name, series_id, series_title, episode_code, episode_title,
    progress_recorded, progress_approved, progress_total, version, project_json, updated_by, updated_at
  ) VALUES (
    v_id,
    v_pid,
    v_name,
    nullif(left(trim(coalesce(p_project_json->>'seriesId', '')), 80), ''),
    nullif(left(trim(coalesce(p_project_json->>'seriesTitle', '')), 120), ''),
    nullif(left(trim(coalesce(p_project_json->>'episodeCode', '')), 40), ''),
    nullif(left(trim(coalesce(p_project_json->>'episodeTitle', '')), 160), ''),
    v_recorded,
    v_approved,
    v_total,
    1,
    p_project_json,
    left(coalesce(trim(p_updated_by), ''), 64),
    now()
  )
  ON CONFLICT (room_id, project_id) DO UPDATE SET
    name = EXCLUDED.name,
    series_id = EXCLUDED.series_id,
    series_title = EXCLUDED.series_title,
    episode_code = EXCLUDED.episode_code,
    episode_title = EXCLUDED.episode_title,
    progress_recorded = EXCLUDED.progress_recorded,
    progress_approved = EXCLUDED.progress_approved,
    progress_total = EXCLUDED.progress_total,
    version = public.haraka_room_projects.version + 1,
    project_json = EXCLUDED.project_json,
    updated_by = EXCLUDED.updated_by,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'conflict', false,
    'project_id', v_row.project_id,
    'name', v_row.name,
    'version', v_row.version,
    'updated_by', v_row.updated_by,
    'updated_at', v_row.updated_at,
    'progress_recorded', v_row.progress_recorded,
    'progress_approved', v_row.progress_approved,
    'progress_total', v_row.progress_total
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_delete_room_project(p_room_id text, p_token text, p_project_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pid text := left(trim(coalesce(p_project_id, '')), 120);
  v_deleted integer;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  DELETE FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object('ok', true, 'deleted', v_deleted > 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_list_room_glossaries(p_room_id text, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_items jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t) ORDER BY t.series_key ASC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT series_key, entries_json, updated_by, updated_at
    FROM public.haraka_room_glossaries
    WHERE room_id = v_id
  ) t;

  RETURN jsonb_build_object('ok', true, 'glossaries', v_items);
END;
$function$;

CREATE OR REPLACE FUNCTION public.haraka_save_room_glossary(
  p_room_id text,
  p_token text,
  p_series_key text,
  p_entries_json jsonb,
  p_updated_by text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_key text := lower(left(trim(coalesce(p_series_key, '')), 100));
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;
  IF v_key = '' OR p_entries_json IS NULL OR jsonb_typeof(p_entries_json) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowy glosariusz.');
  END IF;
  IF jsonb_array_length(p_entries_json) > 250 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'limit_reached', 'message', 'Maksymalnie 250 haseł w glosariuszu serii.');
  END IF;

  INSERT INTO public.haraka_room_glossaries (room_id, series_key, entries_json, updated_by, updated_at)
  VALUES (v_id, v_key, p_entries_json, left(coalesce(trim(p_updated_by), ''), 64), now())
  ON CONFLICT (room_id, series_key) DO UPDATE SET
    entries_json = EXCLUDED.entries_json,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  RETURN jsonb_build_object('ok', true, 'series_key', v_key);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.haraka_list_room_projects(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_get_room_project(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_save_room_project(text, text, text, jsonb, bigint, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_delete_room_project(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_list_room_glossaries(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_save_room_glossary(text, text, text, jsonb, text) TO anon, authenticated;

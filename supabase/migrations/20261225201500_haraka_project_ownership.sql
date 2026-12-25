-- Own-things-only: guests cannot wipe the room. Studio lead (rejson / rejson59) keeps full access.

ALTER TABLE public.haraka_room_projects
  ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT '';

UPDATE public.haraka_room_projects
SET created_by = left(coalesce(nullif(trim(project_json->>'createdBy'), ''), nullif(trim(project_json->>'auditionBy'), ''), updated_by, ''), 64)
WHERE coalesce(created_by, '') = '';

CREATE OR REPLACE FUNCTION public.haraka_is_studio_owner(p_nickname text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(trim(coalesce(p_nickname, ''))) IN ('rejson', 'rejson59');
$$;

CREATE OR REPLACE FUNCTION public.haraka_is_crew_catalog_project(p_project_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT position('--' in coalesce(p_project_id, '')) = 0
    AND (
      coalesce(p_project_id, '') LIKE 'paws-of-purity-%'
      OR coalesce(p_project_id, '') LIKE 'calling-all-villains-%'
      OR coalesce(p_project_id, '') LIKE 'gameoverse-%'
    );
$$;

DROP FUNCTION IF EXISTS public.haraka_delete_room_project(text, text, text);

CREATE OR REPLACE FUNCTION public.haraka_delete_room_project(
  p_room_id text,
  p_token text,
  p_project_id text,
  p_nickname text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pid text := left(trim(coalesce(p_project_id, '')), 120);
  v_nick text := lower(trim(coalesce(p_nickname, '')));
  v_row public.haraka_room_projects%ROWTYPE;
  v_owner text;
  v_deleted integer;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;
  IF v_nick = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'Podaj swój nick, żeby usunąć projekt.');
  END IF;

  SELECT * INTO v_row FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'deleted', false);
  END IF;

  v_owner := lower(trim(coalesce(
    nullif(v_row.created_by, ''),
    nullif(trim(coalesce(v_row.project_json->>'createdBy', '')), ''),
    nullif(trim(coalesce(v_row.project_json->>'auditionBy', '')), '')
  )));

  IF public.haraka_is_crew_catalog_project(v_pid) AND NOT public.haraka_is_studio_owner(v_nick) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'Tylko prowadzący studio może usunąć ten odcinek.');
  END IF;

  IF NOT public.haraka_is_studio_owner(v_nick) AND (v_owner IS NULL OR v_owner <> v_nick) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'Możesz usuwać tylko swoje projekty.');
  END IF;

  DELETE FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object('ok', true, 'deleted', v_deleted > 0);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.haraka_delete_room_project(text, text, text, text) TO anon, authenticated;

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
  v_exists boolean := false;
  v_count integer;
  v_cues jsonb;
  v_old_cues jsonb;
  v_total integer := 0;
  v_recorded integer := 0;
  v_approved integer := 0;
  v_name text;
  v_created text;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;
  IF v_pid = '' OR p_project_json IS NULL OR jsonb_typeof(p_project_json) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_payload', 'message', 'Nieprawidłowe dane projektu.');
  END IF;

  SELECT * INTO v_existing FROM public.haraka_room_projects WHERE room_id = v_id AND project_id = v_pid FOR UPDATE;
  IF FOUND THEN
    v_exists := true;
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
    IF NOT public.haraka_is_studio_owner(p_updated_by) THEN
      v_old_cues := CASE WHEN jsonb_typeof(v_existing.project_json->'cues') = 'array' THEN v_existing.project_json->'cues' ELSE '[]'::jsonb END;
      v_cues := CASE WHEN jsonb_typeof(p_project_json->'cues') = 'array' THEN p_project_json->'cues' ELSE '[]'::jsonb END;
      IF jsonb_array_length(v_cues) < jsonb_array_length(v_old_cues) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'Nie możesz usuwać kwestii z projektu ekipy.');
      END IF;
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

  v_name := left(coalesce(nullif(trim(p_project_json->>'name'), ''), nullif(trim(p_project_json->>'title'), ''), 'Projekt bez nazwy'), 160);
  v_created := left(coalesce(
    nullif(CASE WHEN v_exists THEN v_existing.created_by ELSE '' END, ''),
    nullif(trim(coalesce(p_project_json->>'createdBy', '')), ''),
    nullif(trim(coalesce(p_project_json->>'auditionBy', '')), ''),
    trim(coalesce(p_updated_by, ''))
  ), 64);

  INSERT INTO public.haraka_room_projects (
    room_id, project_id, name, series_id, series_title, episode_code, episode_title,
    progress_recorded, progress_approved, progress_total, version, project_json, updated_by, updated_at, created_by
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
    now(),
    v_created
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
    updated_at = now(),
    created_by = CASE
      WHEN coalesce(public.haraka_room_projects.created_by, '') = '' THEN EXCLUDED.created_by
      ELSE public.haraka_room_projects.created_by
    END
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

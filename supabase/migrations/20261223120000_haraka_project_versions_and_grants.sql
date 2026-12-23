-- 1) The public contact form needs INSERT only. TRUNCATE is not covered by row level security.
REVOKE ALL ON public.haraka_contact_messages FROM anon, authenticated;
GRANT INSERT ON public.haraka_contact_messages TO anon, authenticated;

-- 2) Episode history: keep the previous state when an episode is saved.
CREATE TABLE IF NOT EXISTS public.haraka_room_project_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id text NOT NULL,
  project_id text NOT NULL,
  version bigint NOT NULL,
  name text NOT NULL DEFAULT '',
  progress_recorded integer NOT NULL DEFAULT 0,
  progress_approved integer NOT NULL DEFAULT 0,
  progress_total integer NOT NULL DEFAULT 0,
  project_json jsonb NOT NULL,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (room_id, project_id)
    REFERENCES public.haraka_room_projects (room_id, project_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS haraka_room_project_versions_idx
  ON public.haraka_room_project_versions (room_id, project_id, id DESC);

ALTER TABLE public.haraka_room_project_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.haraka_room_project_versions FROM PUBLIC, anon, authenticated;

-- One entry per author per 15 minutes (saves happen every second), newest 25 per episode.
CREATE OR REPLACE FUNCTION public.haraka_archive_room_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_last public.haraka_room_project_versions%ROWTYPE;
BEGIN
  IF OLD.project_json = NEW.project_json THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_last
  FROM public.haraka_room_project_versions
  WHERE room_id = OLD.room_id AND project_id = OLD.project_id
  ORDER BY id DESC
  LIMIT 1;

  IF FOUND AND v_last.archived_at > now() - interval '15 minutes' AND OLD.updated_by = NEW.updated_by THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.haraka_room_project_versions (
    room_id, project_id, version, name, progress_recorded, progress_approved, progress_total,
    project_json, updated_by, updated_at
  ) VALUES (
    OLD.room_id, OLD.project_id, OLD.version, OLD.name, OLD.progress_recorded, OLD.progress_approved,
    OLD.progress_total, OLD.project_json, OLD.updated_by, OLD.updated_at
  );

  DELETE FROM public.haraka_room_project_versions
  WHERE id IN (
    SELECT id FROM public.haraka_room_project_versions
    WHERE room_id = OLD.room_id AND project_id = OLD.project_id
    ORDER BY id DESC
    OFFSET 25
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.haraka_archive_room_project() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS haraka_room_projects_archive ON public.haraka_room_projects;
CREATE TRIGGER haraka_room_projects_archive
  BEFORE UPDATE ON public.haraka_room_projects
  FOR EACH ROW EXECUTE FUNCTION public.haraka_archive_room_project();

CREATE OR REPLACE FUNCTION public.haraka_list_room_project_versions(p_room_id text, p_token text, p_project_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_items jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT id, version, name, progress_recorded, progress_approved, progress_total, updated_by, updated_at
    FROM public.haraka_room_project_versions
    WHERE room_id = v_id AND project_id = p_project_id
    ORDER BY id DESC
    LIMIT 25
  ) t;

  RETURN jsonb_build_object('ok', true, 'versions', v_items);
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_get_room_project_version(
  p_room_id text, p_token text, p_project_id text, p_version_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_json jsonb;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Brak dostępu do pokoju.');
  END IF;

  SELECT project_json INTO v_json
  FROM public.haraka_room_project_versions
  WHERE id = p_version_id AND room_id = v_id AND project_id = p_project_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Ta wersja nie jest już dostępna.');
  END IF;

  RETURN jsonb_build_object('ok', true, 'project_json', v_json);
END;
$$;

REVOKE ALL ON FUNCTION public.haraka_list_room_project_versions(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.haraka_get_room_project_version(text, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haraka_list_room_project_versions(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.haraka_get_room_project_version(text, text, text, bigint) TO anon, authenticated;

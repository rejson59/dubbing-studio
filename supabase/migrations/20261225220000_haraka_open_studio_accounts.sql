-- Open Haraka Studio: no room PIN. Join with a nick; optional password protects that nick.

CREATE TABLE IF NOT EXISTS public.haraka_studio_accounts (
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  nick_key text NOT NULL CHECK (char_length(nick_key) BETWEEN 2 AND 40),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 40),
  password_hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, nick_key)
);

CREATE TABLE IF NOT EXISTS public.haraka_account_attempts (
  room_id text NOT NULL,
  nick_key text NOT NULL,
  failed_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  PRIMARY KEY (room_id, nick_key)
);

ALTER TABLE public.haraka_studio_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.haraka_account_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.haraka_studio_accounts FROM anon, authenticated;
REVOKE ALL ON TABLE public.haraka_account_attempts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.haraka_enter_studio(
  p_nickname text,
  p_password text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_room text := 'HARUKA-STUDIO';
  v_display text := left(trim(coalesce(p_nickname, '')), 40);
  v_key text := lower(v_display);
  v_pass text := trim(coalesce(p_password, ''));
  v_row public.haraka_rooms%ROWTYPE;
  v_acc public.haraka_studio_accounts%ROWTYPE;
  v_att public.haraka_account_attempts%ROWTYPE;
  v_owner boolean;
  v_hash text;
BEGIN
  IF char_length(v_display) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_nick', 'message', 'Wpisz nick (min. 2 znaki).');
  END IF;

  SELECT * INTO v_row FROM public.haraka_rooms WHERE id = v_room;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Studio jeszcze nie jest otwarte. Spróbuj za chwilę.');
  END IF;

  v_owner := public.haraka_is_studio_owner(v_display);

  SELECT * INTO v_att FROM public.haraka_account_attempts WHERE room_id = v_room AND nick_key = v_key FOR UPDATE;
  IF FOUND AND v_att.locked_until IS NOT NULL AND v_att.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited', 'message', 'Za dużo błędnych haseł. Odczekaj chwilę.');
  END IF;

  SELECT * INTO v_acc FROM public.haraka_studio_accounts WHERE room_id = v_room AND nick_key = v_key FOR UPDATE;

  IF NOT FOUND THEN
    IF v_owner AND char_length(v_pass) < 4 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'need_password', 'message', 'Konto prowadzącego wymaga hasła (min. 4 znaki).');
    END IF;
    IF char_length(v_pass) > 0 AND char_length(v_pass) < 4 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_password', 'message', 'Hasło musi mieć co najmniej 4 znaki.');
    END IF;
    v_hash := CASE WHEN char_length(v_pass) >= 4 THEN extensions.crypt(v_pass, extensions.gen_salt('bf')) ELSE '' END;
    INSERT INTO public.haraka_studio_accounts (room_id, nick_key, display_name, password_hash)
    VALUES (v_room, v_key, v_display, v_hash);
  ELSE
    IF coalesce(v_acc.password_hash, '') <> '' THEN
      IF char_length(v_pass) < 4 OR extensions.crypt(v_pass, v_acc.password_hash) <> v_acc.password_hash THEN
        INSERT INTO public.haraka_account_attempts (room_id, nick_key, failed_count, window_started_at, locked_until)
        VALUES (v_room, v_key, 1, now(), NULL)
        ON CONFLICT (room_id, nick_key) DO UPDATE SET
          failed_count = CASE
            WHEN haraka_account_attempts.window_started_at < now() - interval '5 minutes' THEN 1
            ELSE haraka_account_attempts.failed_count + 1
          END,
          window_started_at = CASE
            WHEN haraka_account_attempts.window_started_at < now() - interval '5 minutes' THEN now()
            ELSE haraka_account_attempts.window_started_at
          END,
          locked_until = CASE
            WHEN haraka_account_attempts.window_started_at >= now() - interval '5 minutes'
              AND haraka_account_attempts.failed_count + 1 >= 8 THEN now() + interval '2 minutes'
            ELSE NULL
          END;
        RETURN jsonb_build_object('ok', false, 'error', 'wrong_password', 'message', 'Złe hasło do tego nicku.');
      END IF;
    ELSE
      IF v_owner AND char_length(v_pass) < 4 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'need_password', 'message', 'Konto prowadzącego wymaga hasła (min. 4 znaki).');
      END IF;
      IF char_length(v_pass) >= 4 THEN
        UPDATE public.haraka_studio_accounts
        SET password_hash = extensions.crypt(v_pass, extensions.gen_salt('bf')), display_name = v_display
        WHERE room_id = v_room AND nick_key = v_key;
      END IF;
    END IF;
  END IF;

  DELETE FROM public.haraka_account_attempts WHERE room_id = v_room AND nick_key = v_key;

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
$function$;

REVOKE ALL ON FUNCTION public.haraka_enter_studio(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haraka_enter_studio(text, text) TO anon, authenticated;

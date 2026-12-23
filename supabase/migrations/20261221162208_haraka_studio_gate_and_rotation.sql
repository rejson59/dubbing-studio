CREATE OR REPLACE FUNCTION public.haraka_rotate_room_pin(
  p_room_id text,
  p_token text,
  p_new_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id text := upper(trim(coalesce(p_room_id, '')));
  v_pin text := trim(coalesce(p_new_pin, ''));
  v_secret text;
  v_row public.haraka_rooms%ROWTYPE;
BEGIN
  IF NOT public.haraka_verify_token(v_id, p_token) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'unauthorized',
      'message', 'Brak dostępu do pokoju (nieprawidłowy lub unieważniony token sesji).'
    );
  END IF;

  IF char_length(v_pin) < 6 OR char_length(v_pin) > 40 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'invalid_pin',
      'message', 'Nowy kod pokoju musi mieć 6–40 znaków.'
    );
  END IF;

  v_secret := encode(extensions.gen_random_bytes(24), 'hex');

  UPDATE public.haraka_rooms
  SET pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')),
      channel_secret = v_secret,
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_row;

  DELETE FROM public.haraka_room_attempts WHERE room_id = v_id;

  RETURN jsonb_build_object(
    'ok', true,
    'room_id', v_row.id,
    'name', v_row.name,
    'channel_secret', v_row.channel_secret,
    'version', v_row.version,
    'updated_at', v_row.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.haraka_rotate_room_pin(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haraka_rotate_room_pin(text, text, text) TO anon, authenticated;

-- The original migration also inserted the main room with a plain-text code.
-- That code must never be in the repository. To create the room on a new database, run
-- (with your own secret code):
--   select public.haraka_create_room('HARUKA-STUDIO', 'Haruka studio', '<code>');

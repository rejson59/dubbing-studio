ALTER TABLE public.haraka_contact_messages
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
  CHECK (status IN ('new', 'invited', 'archived'));

CREATE OR REPLACE FUNCTION public.haraka_list_contact_messages(
  p_room_id text,
  p_token text
)
RETURNS TABLE (
  id uuid,
  nickname text,
  contact text,
  role text,
  message text,
  sample_url text,
  status text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
  IF upper(trim(coalesce(p_room_id, ''))) <> 'HARUKA-STUDIO'
     OR NOT public.haraka_verify_token(p_room_id, p_token) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT m.id, m.nickname, m.contact, m.role, m.message, m.sample_url, m.status, m.created_at
  FROM public.haraka_contact_messages m
  ORDER BY m.created_at DESC
  LIMIT 150;
END;
$$;

CREATE OR REPLACE FUNCTION public.haraka_update_contact_message_status(
  p_room_id text,
  p_token text,
  p_id uuid,
  p_status text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
  IF upper(trim(coalesce(p_room_id, ''))) <> 'HARUKA-STUDIO'
     OR NOT public.haraka_verify_token(p_room_id, p_token) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('new', 'invited', 'archived') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.haraka_contact_messages
  SET status = p_status
  WHERE id = p_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.haraka_list_contact_messages(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haraka_list_contact_messages(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.haraka_update_contact_message_status(text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haraka_update_contact_message_status(text, text, uuid, text) TO anon, authenticated;

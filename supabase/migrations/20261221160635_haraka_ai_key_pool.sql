CREATE TABLE IF NOT EXISTS public.haraka_room_ai_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id text NOT NULL REFERENCES public.haraka_rooms(id) ON DELETE CASCADE,
  owner_name text NOT NULL,
  owner_key text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('gemini', 'groq')),
  encrypted_key text NOT NULL,
  key_hint text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'rate_limited', 'invalid')),
  usage_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  cooldown_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT haraka_room_ai_keys_unique UNIQUE (room_id, owner_key, provider)
);

CREATE INDEX IF NOT EXISTS idx_haraka_room_ai_keys_pool
  ON public.haraka_room_ai_keys (room_id, status, usage_count, last_used_at);

ALTER TABLE public.haraka_room_ai_keys ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.haraka_room_ai_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.haraka_room_ai_keys TO service_role;

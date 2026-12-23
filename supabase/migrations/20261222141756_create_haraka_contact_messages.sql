CREATE TABLE IF NOT EXISTS public.haraka_contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname text NOT NULL CHECK (char_length(trim(nickname)) BETWEEN 1 AND 80),
  contact text NOT NULL CHECK (char_length(trim(contact)) BETWEEN 3 AND 160),
  role text NOT NULL DEFAULT 'Dubbing / głos' CHECK (char_length(trim(role)) BETWEEN 1 AND 80),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 5 AND 2000),
  sample_url text CHECK (sample_url IS NULL OR char_length(sample_url) <= 300),
  source text NOT NULL DEFAULT 'landing' CHECK (char_length(source) <= 40),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.haraka_contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public contact submission" ON public.haraka_contact_messages;
CREATE POLICY "Allow public contact submission"
  ON public.haraka_contact_messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

REVOKE SELECT, UPDATE, DELETE ON public.haraka_contact_messages FROM anon, authenticated;
GRANT INSERT ON public.haraka_contact_messages TO anon, authenticated;

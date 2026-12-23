// Public Supabase client configuration for Haraka Studio (project: rejson-widgets, isolated haraka_* schema).
// NOTE: Only the public publishable/anon key is used here — NEVER place service_role/secret keys in client code.

const env = (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string | undefined> }).env) || {};

export const DEFAULT_SUPABASE_URL = 'https://hzbqzfimtroixnldzjeq.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6YnF6ZmltdHJvaXhubGR6amVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1OTYzOTEsImV4cCI6MjEwODE3MjM5MX0.oeZWOaNd6p3wZBZQQu3QWjRHlrkxV_BFQRNSN-6YntE';

export const SUPABASE_URL = (env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
export const HARAKA_MEDIA_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/haraka-media`;
export const HARAKA_AI_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/haraka-ai`;
export const HARAKA_DISCORD_BOT_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/haraka-discord-bot`;

export const IS_SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

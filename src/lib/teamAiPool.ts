/**
 * Client for Haraka Studio's shared team AI key pool (`haraka-ai` Edge Function).
 *
 * Raw API keys are encrypted AES-256-GCM inside the Edge Function and are NEVER
 * returned to browsers. Each room member sees only safe metadata (owner, provider,
 * short key hint, status, usage count) and consumes the shared pool fairly via
 * least-used / least-recently-used round-robin with automatic 429 failover.
 */

import { readableError } from './networkError.ts';
import type { CollabSession } from '../types/dubbing.ts';
import { HARAKA_AI_FUNCTION_URL } from './supabaseConfig.ts';
import { normalizeGeminiAutoDubPayload, type GeminiAutoDubResult } from './geminiAutoDub.ts';
import { buildGroqSafeAudioFilename, normalizeGroqMimeType } from './groqAutoDub.ts';

export type TeamAiProvider = 'gemini' | 'groq';

export interface TeamPoolKeyInfo {
  id: string;
  ownerName: string;
  provider: TeamAiProvider;
  keyHint: string;
  status: 'active' | 'rate_limited' | 'invalid';
  usageCount: number;
  lastUsedAt: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
  isMine: boolean;
}

export interface TeamPoolStatus {
  keys: TeamPoolKeyInfo[];
  activeCount: number;
  hasOwnKey: boolean;
  fairShareEligible: boolean;
}

export interface TeamPoolDubResponse extends GeminiAutoDubResult {
  providerUsed: TeamAiProvider;
  fallbackFrom?: TeamAiProvider | null;
  ownerLabel: string;
  keyHint: string;
}

export interface TeamPoolKeyTestResult {
  keyId: string;
  provider: TeamAiProvider;
  ownerName: string;
  keyHint: string;
  status: 'active' | 'rate_limited' | 'invalid';
  latencyMs: number;
  detail: string;
  pool: TeamPoolStatus;
}

export function formatCooldownRemaining(cooldownUntil: string | null, nowMs = Date.now()): string | null {
  if (!cooldownUntil) return null;
  const target = Date.parse(cooldownUntil);
  if (!Number.isFinite(target) || target <= nowMs) return null;
  const sec = Math.ceil((target - nowMs) / 1000);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

/** Pure helper: mirrors server-side round-robin fairness selection for unit tests and UI previews. */
export function selectNextPoolKey(
  keys: readonly TeamPoolKeyInfo[],
  preferred: 'auto' | TeamAiProvider = 'auto',
  nowMs = Date.now()
): TeamPoolKeyInfo | null {
  const eligible = keys.filter((k) => {
    if (k.status === 'invalid') return false;
    if (preferred !== 'auto' && k.provider !== preferred) return false;
    if (k.cooldownUntil && Date.parse(k.cooldownUntil) > nowMs) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    if (a.usageCount !== b.usageCount) return a.usageCount - b.usageCount;
    const at = a.lastUsedAt ? Date.parse(a.lastUsedAt) : 0;
    const bt = b.lastUsedAt ? Date.parse(b.lastUsedAt) : 0;
    return at - bt;
  });
  return eligible[0];
}

export function maskApiKeyHint(key: string): string {
  const k = key.trim();
  if (k.length <= 10) return '••••';
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}

async function callFunction(init: RequestInit): Promise<Response> {
  try {
    return await fetch(HARAKA_AI_FUNCTION_URL, init);
  } catch (e) {
    // Cancelling is not an error to translate; callers check its name.
    if (e instanceof TypeError) throw new Error(readableError(e.message), { cause: e });
    throw e;
  }
}

async function callPoolJson<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const res = await callFunction({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Błąd puli kluczy AI (HTTP ${res.status}).`);
  }
  return data;
}

export async function fetchTeamPoolStatus(session: CollabSession, signal?: AbortSignal): Promise<TeamPoolStatus> {
  return await callPoolJson<TeamPoolStatus>(
    {
      action: 'status',
      room_id: session.roomId,
      token: session.token,
      nickname: session.nickname,
    },
    signal
  );
}

export async function upsertTeamPoolKey(
  session: CollabSession,
  provider: TeamAiProvider,
  apiKey: string
): Promise<TeamPoolStatus> {
  return await callPoolJson<TeamPoolStatus>({
    action: 'upsert_key',
    room_id: session.roomId,
    token: session.token,
    nickname: session.nickname,
    provider,
    api_key: apiKey.trim(),
  });
}

export async function deleteTeamPoolKey(
  session: CollabSession,
  provider: TeamAiProvider
): Promise<TeamPoolStatus> {
  return await callPoolJson<TeamPoolStatus>({
    action: 'delete_key',
    room_id: session.roomId,
    token: session.token,
    nickname: session.nickname,
    provider,
  });
}

export async function testTeamPoolKey(
  session: CollabSession,
  provider: TeamAiProvider,
  keyId?: string
): Promise<TeamPoolKeyTestResult> {
  return await callPoolJson<TeamPoolKeyTestResult>({
    action: 'test_key',
    room_id: session.roomId,
    token: session.token,
    nickname: session.nickname,
    provider,
    ...(keyId ? { key_id: keyId } : {}),
  });
}

export async function runTeamPoolDub(params: {
  session: CollabSession;
  provider: 'auto' | TeamAiProvider;
  allowFallback?: boolean;
  audioBytes: Uint8Array;
  mimeType: string;
  fileName?: string;
  durationSec?: number;
  sourceLang: string;
  speakerMode: 'auto' | 1 | 2 | 3 | 4;
  autoTranslate: boolean;
  adaptLength: boolean;
  keepOriginalAlt: boolean;
  geminiModel: string;
  groqChatModel: string;
  glossaryPrompt?: string;
  signal?: AbortSignal;
}): Promise<TeamPoolDubResponse> {
  const form = new FormData();
  form.append('room_id', params.session.roomId);
  form.append('token', params.session.token);
  form.append('nickname', params.session.nickname);
  form.append('provider', params.provider);
  form.append('allow_fallback', String(params.allowFallback !== false));
  form.append('source_lang', params.sourceLang);
  form.append('speaker_mode', String(params.speakerMode));
  form.append('auto_translate', String(params.autoTranslate));
  form.append('adapt_length', String(params.adaptLength));
  form.append('gemini_model', params.geminiModel);
  form.append('groq_chat_model', params.groqChatModel);
  if (params.glossaryPrompt?.trim()) {
    form.append('glossary_prompt', params.glossaryPrompt.trim().slice(0, 2200));
  }

  const safeMime = normalizeGroqMimeType(params.mimeType);
  const safeName = buildGroqSafeAudioFilename(safeMime, params.fileName);
  form.append('audio', new Blob([params.audioBytes as unknown as BlobPart], { type: safeMime }), safeName);

  const res = await callFunction({
    method: 'POST',
    body: form,
    signal: params.signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    providerUsed?: TeamAiProvider;
    fallbackFrom?: TeamAiProvider | null;
    modelUsed?: string;
    ownerLabel?: string;
    keyHint?: string;
    payload?: Record<string, unknown>;
  };

  if (!res.ok || !data.ok || !data.payload) {
    throw new Error(data.error || `Błąd wspólnej puli AI (HTTP ${res.status}).`);
  }

  const normalized = normalizeGeminiAutoDubPayload(data.payload, {
    autoTranslate: params.autoTranslate,
    adaptLength: params.adaptLength,
    keepOriginalAlt: params.keepOriginalAlt,
    fallbackSourceLang: params.sourceLang !== 'auto' ? params.sourceLang : undefined,
    maxDurationSec: params.durationSec,
  });

  return {
    ...normalized,
    providerUsed: data.providerUsed ?? 'gemini',
    fallbackFrom: data.fallbackFrom ?? null,
    modelUsed: data.modelUsed ?? '',
    ownerLabel: data.ownerLabel ?? 'Ekipa',
    keyHint: data.keyHint ?? '',
  };
}

export async function runTeamPoolTranslate(params: {
  session: CollabSession;
  provider: 'auto' | TeamAiProvider;
  allowFallback?: boolean;
  cues: Array<{ start: number; end: number; text: string }>;
  sourceLang: string;
  adaptLength: boolean;
  geminiModel: string;
  groqChatModel: string;
  glossaryPrompt?: string;
  signal?: AbortSignal;
}): Promise<{
  translations: string[];
  providerUsed: TeamAiProvider;
  fallbackFrom?: TeamAiProvider | null;
  ownerLabel: string;
  keyHint: string;
}> {
  return await callPoolJson(
    {
      action: 'translate',
      room_id: params.session.roomId,
      token: params.session.token,
      nickname: params.session.nickname,
      provider: params.provider,
      allowFallback: params.allowFallback !== false,
      cues: params.cues,
      sourceLang: params.sourceLang,
      adaptLength: params.adaptLength,
      geminiModel: params.geminiModel,
      groqChatModel: params.groqChatModel,
      ...(params.glossaryPrompt?.trim()
        ? { glossaryPrompt: params.glossaryPrompt.trim().slice(0, 2200) }
        : {}),
    },
    params.signal
  );
}

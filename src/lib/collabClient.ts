import { backgroundIdOf } from './backgroundTrack.ts';
import { posterFrom } from './projectPicture.ts';
import { joinParts, MAX_ROOM_FILE_BYTES, partsForUpload, partsInRoom } from './roomFiles.ts';
import { readableError } from './networkError.ts';
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CollabPeer,
  CollabSession,
  DirectorScreenState,
  DubbingProject,
  StudioView,
  VoiceSampleKind,
  VoiceSampleRecord,
} from '../types/dubbing';
import { HARAKA_MEDIA_FUNCTION_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabaseConfig.ts';
import { mergeProjectsSmart } from './projectMerge.ts';
import type { RoomSyncSaveResult } from './roomSyncQueue.ts';

export const COLLAB_SESSION_KEY = 'haraka_active_room_session_v1';
export const COLLAB_NICK_KEY = 'haraka_nickname_v1';
export const COLLAB_CLIENT_ID_KEY = 'haraka_client_id_v1';
export const PRIMARY_ROOM_ID = 'HARUKA-STUDIO';
export const PRIMARY_ROOM_NAME = 'Haraka Studio';

const PEER_COLORS = ['#e35b64', '#f6eeee', '#c93b44', '#d9a0a4', '#b197fc', '#ffa94d', '#38d9a9', '#f783ac'];

let supabaseClient: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 10 } },
    });
  }
  return supabaseClient;
}

export function getOrCreateClientId(): string {
  try {
    const existing = sessionStorage.getItem(COLLAB_CLIENT_ID_KEY);
    if (existing) return existing;
    const id = `c_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(COLLAB_CLIENT_ID_KEY, id);
    return id;
  } catch {
    return `c_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function pickPeerColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PEER_COLORS[h % PEER_COLORS.length];
}

export function loadSavedNickname(): string {
  try {
    return localStorage.getItem(COLLAB_NICK_KEY) || '';
  } catch {
    return '';
  }
}

export function saveNickname(nick: string): void {
  try {
    localStorage.setItem(COLLAB_NICK_KEY, nick.trim().slice(0, 40));
  } catch {
    /* ignore */
  }
}

export function loadSavedCollabSession(): CollabSession | null {
  const parse = (raw: string | null): CollabSession | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<CollabSession>;
      if (!parsed.roomId || !parsed.token || !parsed.nickname) return null;
      return {
        roomId: parsed.roomId,
        roomName: parsed.roomName || parsed.roomId,
        token: parsed.token,
        nickname: parsed.nickname,
        color: parsed.color || pickPeerColor(parsed.nickname),
        isDirector: Boolean(parsed.isDirector),
        version: Number(parsed.version) || 1,
        joinedAt: Number(parsed.joinedAt) || Date.now(),
      };
    } catch {
      return null;
    }
  };
  try {
    return parse(sessionStorage.getItem(COLLAB_SESSION_KEY)) ?? parse(localStorage.getItem(COLLAB_SESSION_KEY));
  } catch {
    return null;
  }
}

export function saveCollabSession(session: CollabSession | null, persistLocal?: boolean): void {
  try {
    if (!session) {
      sessionStorage.removeItem(COLLAB_SESSION_KEY);
      localStorage.removeItem(COLLAB_SESSION_KEY);
      return;
    }
    const serialized = JSON.stringify(session);
    sessionStorage.setItem(COLLAB_SESSION_KEY, serialized);
    const keepLocal = persistLocal !== undefined ? persistLocal : Boolean(localStorage.getItem(COLLAB_SESSION_KEY));
    if (keepLocal) localStorage.setItem(COLLAB_SESSION_KEY, serialized);
    else localStorage.removeItem(COLLAB_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function generateAccessCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  };
  return `HS-${seg()}-${seg()}-${seg()}`;
}

export function generateRoomCode(prefix = 'HRK'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // The alphabet has 32 letters, so the remainder is not biased.
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => alphabet[n % alphabet.length]);
  return `${prefix}-${letters.slice(0, 4).join('')}-${letters.slice(4).join('')}`;
}

export function buildRoomInviteUrl(roomId: string): string {
  const url = new URL(window.location.href);
  if (roomId.toUpperCase() === PRIMARY_ROOM_ID) url.searchParams.delete('room');
  else url.searchParams.set('room', roomId.toUpperCase());
  return url.toString();
}

export function readRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : null;
  } catch {
    return null;
  }
}

export function setRoomCodeInUrl(roomId: string | null): void {
  try {
    const url = new URL(window.location.href);
    // The crew's own room is the default, so the address stays short.
    if (roomId && roomId.toUpperCase() !== PRIMARY_ROOM_ID) url.searchParams.set('room', roomId.toUpperCase());
    else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {
    /* ignore */
  }
}

/** Strip heavy local-only video filmstrip base64 thumbnails before syncing JSON to Supabase. */
export function serializeProjectForCloud(project: DubbingProject): DubbingProject {
  // The room library and the Discord bot read `name` and `cue.status` for titles and progress.
  const cues = (project.cues ?? []).map((cue) => ({
    ...cue,
    status: cue.reviewStatus === 'approved' ? 'approved' : cue.takes.length > 0 ? 'recorded' : 'todo',
  }));
  return {
    ...project,
    ...({ name: project.title } as object),
    cues,
    video: {
      ...project.video,
      thumbnails: [],
      poster: posterFrom(project.video.thumbnails) ?? project.video.poster,
    },
  };
}

/** Conflict-free entity-level merge between local and remote room project states. */
export function mergeIncomingCloudProject(local: DubbingProject, remote: DubbingProject): DubbingProject {
  return mergeProjectsSmart(local, remote);
}

export function collectProjectAudioIds(project: DubbingProject): Array<{ id: string; kind: 'take' | 'sfx' | 'music' | 'original'; label: string }> {
  const list: Array<{ id: string; kind: 'take' | 'sfx' | 'music' | 'original'; label: string }> = [];
  const seen = new Set<string>();
  const push = (id: string | undefined, kind: 'take' | 'sfx' | 'music' | 'original', label: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    list.push({ id, kind, label });
  };
  for (const cue of project.cues) {
    for (const take of cue.takes) {
      push(take.audioId, 'take', take.label);
    }
  }
  for (const sfx of project.sfxClips) {
    if (sfx.sourceType === 'custom' && sfx.audioId) push(sfx.audioId, 'sfx', sfx.label);
  }
  if (project.music.id === 'custom' && project.music.customAudioId) {
    push(project.music.customAudioId, 'music', project.music.customFileName || 'Muzyka');
  }
  push(project.video.videoId, 'original', project.video.fileName || 'Film');
  if (project.originalAudio.audioId) {
    push(project.originalAudio.audioId, 'original', project.video.fileName || 'Oryginał audio');
    push(backgroundIdOf(project.originalAudio.audioId), 'original', `${project.video.fileName || 'Film'} (bez głosów)`);
  }
  return list;
}

/** Files to fetch, most needed first: the film, its sound and the takes one hears, then the rest and the casting. */
export function downloadOrder(project: DubbingProject, inRoom: ReadonlyArray<{ id: string; kind: string }>): string[] {
  const active = new Set(project.cues.map((c) => c.takes.find((t) => t.id === c.activeTakeId)?.audioId));
  const used = new Set(collectProjectAudioIds(project).map((item) => item.id));
  const rank = (m: { id: string; kind: string }) =>
    m.id === project.video.videoId ? 0 : active.has(m.id) || m.id === project.originalAudio.audioId ? 1 : used.has(m.id) ? 2 : 3;
  return inRoom
    .filter((m) => used.has(m.id) || m.kind === 'voice_sample' || m.kind === 'ref_sample')
    .map((m) => ({ id: m.id, rank: rank(m) }))
    .sort((a, b) => a.rank - b.rank)
    .map((m) => m.id);
}

export interface RoomRpcResult {
  ok: boolean;
  error?: string;
  message?: string;
  conflict?: boolean;
  room_id?: string;
  name?: string;
  channel_secret?: string;
  version?: number;
  updated_by?: string;
  updated_at?: string;
  project_json?: DubbingProject;
}

export async function createCollabRoom(
  roomId: string,
  name: string,
  pin: string,
  initialProject: DubbingProject,
  nickname: string,
): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_create_room', {
    p_room_id: roomId.trim().toUpperCase(),
    p_name: name.trim(),
    p_pin: pin.trim(),
    p_project_json: serializeProjectForCloud(initialProject),
    p_created_by: nickname.trim(),
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export async function joinCollabRoom(roomId: string, pin: string): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_join_room', {
    p_room_id: roomId.trim().toUpperCase(),
    p_pin: pin.trim(),
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export async function joinPrimaryStudioRoom(code: string): Promise<RoomRpcResult> {
  return await joinCollabRoom(PRIMARY_ROOM_ID, code.trim().toUpperCase());
}

/** Open studio: nick (+ optional password). No room PIN. */
export async function enterHarakaStudio(nickname: string, password = ''): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_enter_studio', {
    p_nickname: nickname.trim(),
    p_password: password,
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export async function rotateRoomAccessCode(
  roomId: string,
  token: string,
  newCode: string,
): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_rotate_room_pin', {
    p_room_id: roomId.trim().toUpperCase(),
    p_token: token,
    p_new_pin: newCode.trim().toUpperCase(),
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export async function fetchCollabRoom(roomId: string, token: string): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_get_room', {
    p_room_id: roomId.trim().toUpperCase(),
    p_token: token,
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export async function saveCollabRoomProject(
  roomId: string,
  token: string,
  project: DubbingProject,
  expectedVersion: number | null,
  updatedBy: string,
  roomName?: string,
): Promise<RoomRpcResult> {
  const { data, error } = await getSupabase().rpc('haraka_save_room', {
    p_room_id: roomId.trim().toUpperCase(),
    p_token: token,
    p_project_json: serializeProjectForCloud(project),
    p_expected_version: expectedVersion,
    p_updated_by: updatedBy.trim(),
    p_name: roomName ?? null,
  });
  if (error) return { ok: false, error: 'rpc_error', message: readableError(error.message) };
  return data as RoomRpcResult;
}

export interface RoomMediaMeta {
  id: string;
  kind: 'take' | 'sfx' | 'music' | 'original' | 'voice_sample' | 'ref_sample';
  mime_type: string;
  size_bytes: number;
  duration_sec: number;
  label: string;
  uploaded_by: string;
  created_at: string;
}

async function listStoredMedia(roomId: string, token: string): Promise<RoomMediaMeta[] | null> {
  const { data, error } = await getSupabase().rpc('haraka_list_media', {
    p_room_id: roomId.trim().toUpperCase(),
    p_token: token,
  });
  if (error || !data?.ok || !Array.isArray(data.items)) return null;
  return data.items as RoomMediaMeta[];
}

/** Null means the list could not be read, which is not the same as an empty room. */
export async function listRoomMedia(roomId: string, token: string): Promise<RoomMediaMeta[] | null> {
  const items = await listStoredMedia(roomId, token);
  return items && joinParts(items);
}

const RETRY_DELAYS_MS = [1000, 3000];

interface UploadMeta {
  kind: RoomMediaMeta['kind'];
  label?: string;
  durationSec?: number;
}

export async function uploadRoomAudio(session: CollabSession, audioId: string, blob: Blob, meta: UploadMeta): Promise<{ ok: boolean; message?: string }> {
  if (blob.size > MAX_ROOM_FILE_BYTES) {
    return { ok: false, message: `Plik ma ponad ${MAX_ROOM_FILE_BYTES / 1024 / 1024} MB.` };
  }
  const parts = partsForUpload(audioId, blob);
  // An upload stopped halfway goes on from the first missing part.
  const stored = parts.length > 1 ? new Set((await listStoredMedia(session.roomId, session.token))?.map((m) => m.id)) : null;
  for (const part of parts) {
    if (stored?.has(part.id)) continue;
    const res = await uploadOne(session, part.id, part.blob, meta);
    if (!res.ok) return res;
  }
  return { ok: true };
}

async function uploadOne(session: CollabSession, audioId: string, blob: Blob, meta: UploadMeta): Promise<{ ok: boolean; message?: string }> {
  const mime = (blob.type || 'audio/webm').split(';')[0].trim();
  for (let attempt = 0; ; attempt += 1) {
    let message: string;
    try {
      const res = await fetch(HARAKA_MEDIA_FUNCTION_URL, {
        method: 'POST',
        headers: {
          ...mediaHeaders(session, audioId),
          'Content-Type': mime || 'application/octet-stream',
          'x-kind': meta.kind,
          'x-mime-type': mime || 'audio/webm',
          'x-label': encodeURIComponent(meta.label || ''),
          'x-uploader': encodeURIComponent(session.nickname || ''),
          'x-duration': String(meta.durationSec || 0),
        },
        body: blob,
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.ok) return { ok: true };
      message = payload?.message || `Błąd serwera plików (${res.status}).`;
      // The server refused this file; sending it again changes nothing.
      if (res.status < 500 && res.status !== 429) return { ok: false, message };
    } catch (e) {
      message = `${readableError(e instanceof Error ? e.message : 'Failed to fetch')}.`;
    }
    if (attempt >= RETRY_DELAYS_MS.length) return { ok: false, message };
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
  }
}

/** The room token travels in headers only: URLs end up in logs and browser history. */
function mediaHeaders(session: CollabSession, audioId: string): Record<string, string> {
  return { 'x-room-id': session.roomId, 'x-room-token': session.token, 'x-audio-id': audioId };
}

export async function downloadRoomAudio(session: CollabSession, audioId: string): Promise<Blob | null> {
  // The address has to differ for each file: browsers remember answers by address and ignore our headers.
  // With one address for all, the first voice came back under the name of every other one.
  const get = (id: string) =>
    fetch(`${HARAKA_MEDIA_FUNCTION_URL}?audio_id=${encodeURIComponent(id)}`, { method: 'GET', cache: 'no-store', headers: mediaHeaders(session, id) });
  try {
    const res = await get(audioId);
    if (res.ok) return await res.blob();
    if (res.status !== 404) return null;
    const stored = await listStoredMedia(session.roomId, session.token);
    const parts = stored && partsInRoom(audioId, stored.map((m) => m.id));
    if (!parts) return null;
    const blobs: Blob[] = [];
    for (const id of parts) {
      const part = await get(id);
      if (!part.ok) return null;
      blobs.push(await part.blob());
    }
    return new Blob(blobs, { type: blobs[0].type });
  } catch {
    return null;
  }
}

export async function deleteRoomAudio(session: CollabSession, audioId: string): Promise<void> {
  try {
    await fetch(HARAKA_MEDIA_FUNCTION_URL, { method: 'DELETE', headers: mediaHeaders(session, audioId) });
  } catch {
    /* ignore */
  }
}

interface RawVoiceSampleRow {
  id: string;
  room_id: string;
  kind: VoiceSampleKind;
  subject_name: string;
  character_key: string | null;
  audio_id: string | null;
  mime_type: string | null;
  duration_sec: number;
  features_json: VoiceSampleRecord['features'];
  waveform_json: number[];
  uploaded_by: string;
  notes: string;
  created_at: string;
}

function mapRawSample(row: RawVoiceSampleRow): VoiceSampleRecord {
  return {
    id: row.id,
    roomId: row.room_id,
    kind: row.kind,
    subjectName: row.subject_name,
    characterKey: row.character_key,
    audioId: row.audio_id,
    mimeType: row.mime_type,
    durationSec: Number(row.duration_sec) || 0,
    features: row.features_json,
    waveform: Array.isArray(row.waveform_json) ? row.waveform_json : [],
    uploadedBy: row.uploaded_by || '',
    notes: row.notes || '',
    createdAt: Date.parse(row.created_at) || Date.now(),
  };
}

export async function listRoomVoiceSamples(session: CollabSession): Promise<VoiceSampleRecord[]> {
  const { data, error } = await getSupabase().rpc('haraka_list_voice_samples', {
    p_room_id: session.roomId,
    p_token: session.token,
  });
  if (error || !data?.ok || !Array.isArray(data.items)) return [];
  return (data.items as RawVoiceSampleRow[]).map(mapRawSample);
}

export async function upsertRoomVoiceSample(
  session: CollabSession,
  sample: VoiceSampleRecord,
): Promise<VoiceSampleRecord | null> {
  const { data, error } = await getSupabase().rpc('haraka_upsert_voice_sample', {
    p_room_id: session.roomId,
    p_token: session.token,
    p_sample_id: sample.id,
    p_kind: sample.kind,
    p_subject_name: sample.subjectName,
    p_character_key: sample.characterKey ?? null,
    p_audio_id: sample.audioId ?? null,
    p_mime_type: sample.mimeType ?? null,
    p_duration_sec: sample.durationSec,
    p_features_json: sample.features,
    p_waveform_json: sample.waveform,
    p_uploaded_by: sample.uploadedBy || session.nickname,
    p_notes: sample.notes ?? '',
  });
  if (error || !data?.ok || !data.sample) return null;
  return mapRawSample(data.sample as RawVoiceSampleRow);
}

export async function deleteRoomVoiceSample(session: CollabSession, sampleId: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('haraka_delete_voice_sample', {
    p_room_id: session.roomId,
    p_token: session.token,
    p_sample_id: sampleId,
  });
  return !error && Boolean(data?.ok);
}

export interface RoomChannelHandle {
  channel: RealtimeChannel;
  broadcastProject: (project: DubbingProject, version: number, by: string) => void;
  broadcastMediaUploaded: (audioId: string, kind: RoomMediaMeta['kind'], label: string, by: string) => void;
  broadcastCastingUpdated: (action: 'upsert' | 'delete', sampleId: string, by: string) => void;
  broadcastDirectorState: (state: DirectorScreenState) => void;
  updatePresence: (patch: { view: StudioView; selectedCueId: string | null; recordingCueId?: string | null; isDirector: boolean; projectId?: string }) => void;
  disconnect: () => void;
}

export function connectRoomChannel(
  session: CollabSession,
  clientId: string,
  initialPresence: { view: StudioView; selectedCueId: string | null; recordingCueId?: string | null; isDirector: boolean; projectId?: string },
  callbacks: {
    onPeersChange: (peers: CollabPeer[]) => void;
    onProjectBroadcast: (payload: { project: DubbingProject; version: number; by: string; senderId: string }) => void;
    onMediaUploaded: (payload: { audioId: string; kind: RoomMediaMeta['kind']; label: string; by: string; senderId: string }) => void;
    onCastingUpdated: (payload: { action: 'upsert' | 'delete'; sampleId: string; by: string; senderId: string }) => void;
    onDirectorState: (payload: DirectorScreenState & { senderId: string }) => void;
    onStatusChange?: (status: 'connecting' | 'connected' | 'error') => void;
  },
): RoomChannelHandle {
  const topic = `haraka-room-${session.roomId}-${session.token.slice(0, 16)}`;
  const channel = getSupabase().channel(topic, {
    config: {
      presence: { key: clientId },
      broadcast: { self: false, ack: false },
    },
  });

  const emitPeers = () => {
    const raw = channel.presenceState<Omit<CollabPeer, 'clientId'>>();
    const peers: CollabPeer[] = [];
    for (const [key, list] of Object.entries(raw)) {
      const latest = list[list.length - 1];
      if (!latest) continue;
      peers.push({
        clientId: key,
        nickname: latest.nickname || 'Gość',
        color: latest.color || pickPeerColor(key),
        view: latest.view || 'studio',
        selectedCueId: latest.selectedCueId ?? null,
        recordingCueId: latest.recordingCueId ?? null,
        isDirector: Boolean(latest.isDirector),
        projectId: latest.projectId,
        onlineAt: Number(latest.onlineAt) || Date.now(),
      });
    }
    peers.sort((a, b) => Number(b.isDirector) - Number(a.isDirector) || a.nickname.localeCompare(b.nickname, 'pl'));
    callbacks.onPeersChange(peers);
  };

  channel
    .on('presence', { event: 'sync' }, emitPeers)
    .on('presence', { event: 'join' }, emitPeers)
    .on('presence', { event: 'leave' }, emitPeers)
    .on('broadcast', { event: 'project_update' }, ({ payload }) => {
      if (!payload || payload.senderId === clientId || !payload.project) return;
      callbacks.onProjectBroadcast(payload);
    })
    .on('broadcast', { event: 'media_uploaded' }, ({ payload }) => {
      if (!payload || payload.senderId === clientId || !payload.audioId) return;
      callbacks.onMediaUploaded(payload);
    })
    .on('broadcast', { event: 'casting_updated' }, ({ payload }) => {
      if (!payload || payload.senderId === clientId) return;
      callbacks.onCastingUpdated(payload);
    })
    .on('broadcast', { event: 'director_state' }, ({ payload }) => {
      if (!payload || payload.senderId === clientId) return;
      callbacks.onDirectorState(payload);
    });

  callbacks.onStatusChange?.('connecting');
  channel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      callbacks.onStatusChange?.('connected');
      await channel.track({
        nickname: session.nickname,
        color: session.color,
        view: initialPresence.view,
        selectedCueId: initialPresence.selectedCueId,
        isDirector: initialPresence.isDirector,
        projectId: initialPresence.projectId,
        onlineAt: Date.now(),
      });
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      callbacks.onStatusChange?.('error');
    }
  });

  return {
    channel,
    broadcastProject(project, version, by) {
      channel.send({
        type: 'broadcast',
        event: 'project_update',
        payload: {
          project: serializeProjectForCloud(project),
          version,
          by,
          senderId: clientId,
        },
      });
    },
    broadcastMediaUploaded(audioId, kind, label, by) {
      channel.send({
        type: 'broadcast',
        event: 'media_uploaded',
        payload: { audioId, kind, label, by, senderId: clientId },
      });
    },
    broadcastCastingUpdated(action, sampleId, by) {
      channel.send({
        type: 'broadcast',
        event: 'casting_updated',
        payload: { action, sampleId, by, senderId: clientId },
      });
    },
    broadcastDirectorState(state) {
      channel.send({
        type: 'broadcast',
        event: 'director_state',
        payload: { ...state, senderId: clientId },
      });
    },
    updatePresence(patch) {
      channel.track({
        nickname: session.nickname,
        color: session.color,
        view: patch.view,
        selectedCueId: patch.selectedCueId,
        recordingCueId: patch.recordingCueId ?? null,
        isDirector: patch.isDirector,
        projectId: patch.projectId,
        onlineAt: Date.now(),
      });
    },
    disconnect() {
      getSupabase().removeChannel(channel);
    },
  };
}

// ─── Shared Room Multi-Episode Project Library & Series Glossaries ───────────

export interface RoomProjectSummary {
  project_id: string;
  name: string;
  series_id: string | null;
  series_title: string | null;
  episode_code: string | null;
  episode_title: string | null;
  progress_recorded: number;
  progress_approved: number;
  progress_total: number;
  version: number;
  updated_by: string;
  updated_at: string;
}

export interface RoomGlossaryRecord {
  series_key: string;
  entries_json: Array<{ source: string; target: string; note?: string }>;
  updated_by: string;
  updated_at: string;
}

export async function listRoomProjects(session: CollabSession): Promise<{
  ok: boolean;
  projects: RoomProjectSummary[];
  error?: string;
}> {
  const { data, error } = await getSupabase().rpc('haraka_list_room_projects', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
  });
  if (error) return { ok: false, projects: [], error: readableError(error.message) };
  const payload = data as { ok?: boolean; projects?: RoomProjectSummary[]; message?: string };
  if (!payload?.ok) return { ok: false, projects: [], error: payload?.message ?? 'Nie udało się pobrać listy odcinków.' };
  return { ok: true, projects: Array.isArray(payload.projects) ? payload.projects : [] };
}

export async function fetchRoomProject(
  session: CollabSession,
  projectId: string
): Promise<{
  ok: boolean;
  project?: DubbingProject;
  version?: number;
  updatedBy?: string;
  updatedAt?: string;
  error?: string;
}> {
  const { data, error } = await getSupabase().rpc('haraka_get_room_project', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: projectId,
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as {
    ok?: boolean;
    project_json?: DubbingProject;
    version?: number;
    updated_by?: string;
    updated_at?: string;
    message?: string;
  };
  if (!payload?.ok || !payload.project_json) {
    return { ok: false, error: payload?.message ?? 'Ekipa nie ma tego projektu.' };
  }
  return {
    ok: true,
    project: payload.project_json,
    version: payload.version,
    updatedBy: payload.updated_by,
    updatedAt: payload.updated_at,
  };
}

/** Like `fetchRoomProject`, but tells "not in the room yet" apart from a failed request. */
export async function fetchRoomProjectForSync(
  session: CollabSession,
  projectId: string
): Promise<{ project?: DubbingProject; version?: number }> {
  const { data, error } = await getSupabase().rpc('haraka_get_room_project', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: projectId,
  });
  if (error) throw new Error(readableError(error.message));
  const payload = data as { ok?: boolean; error?: string; message?: string; version?: number; project_json?: DubbingProject };
  if (payload?.ok && payload.project_json) return { project: payload.project_json, version: payload.version };
  if (payload?.error === 'not_found') return {};
  throw new Error(payload?.message ?? 'Nie udało się pobrać odcinka z pokoju.');
}

export async function saveRoomProjectToLibrary(
  session: CollabSession,
  project: DubbingProject,
  expectedVersion: number | null = null
): Promise<RoomSyncSaveResult> {
  const { data, error } = await getSupabase().rpc('haraka_save_room_project', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: project.id,
    p_project_json: serializeProjectForCloud(project),
    p_expected_version: expectedVersion,
    p_updated_by: session.nickname.trim(),
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as {
    ok?: boolean;
    version?: number;
    conflict?: boolean;
    message?: string;
    error?: string;
    project_json?: DubbingProject;
  };
  if (!payload?.ok) {
    return {
      ok: false,
      unauthorized: payload?.error === 'unauthorized',
      project: payload?.project_json,
      conflict: Boolean(payload?.conflict),
      version: payload?.version,
      error: payload?.message ?? 'Nie udało się zapisać odcinka do biblioteki pokoju.',
    };
  }
  return { ok: true, version: payload.version };
}

export async function deleteRoomProject(
  session: CollabSession,
  projectId: string
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await getSupabase().rpc('haraka_delete_room_project', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: projectId,
    p_nickname: session.nickname.trim(),
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as { ok?: boolean; message?: string };
  if (!payload?.ok) return { ok: false, error: payload?.message ?? 'Nie udało się usunąć odcinka.' };
  return { ok: true };
}

export async function listRoomGlossaries(session: CollabSession): Promise<{
  ok: boolean;
  glossaries: RoomGlossaryRecord[];
  error?: string;
}> {
  const { data, error } = await getSupabase().rpc('haraka_list_room_glossaries', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
  });
  if (error) return { ok: false, glossaries: [], error: readableError(error.message) };
  const payload = data as { ok?: boolean; glossaries?: RoomGlossaryRecord[]; message?: string };
  if (!payload?.ok) return { ok: false, glossaries: [], error: payload?.message ?? 'Błąd pobierania glosariusza.' };
  return { ok: true, glossaries: Array.isArray(payload.glossaries) ? payload.glossaries : [] };
}

export async function saveRoomGlossary(
  session: CollabSession,
  seriesKey: string,
  entries: Array<{ source: string; target: string; note?: string }>
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await getSupabase().rpc('haraka_save_room_glossary', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_series_key: seriesKey,
    p_entries_json: entries.slice(0, 250),
    p_updated_by: session.nickname.trim(),
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as { ok?: boolean; message?: string };
  if (!payload?.ok) return { ok: false, error: payload?.message ?? 'Nie udało się zapisać glosariusza.' };
  return { ok: true };
}

// ─── Shared Room Custom Series Catalog, Cast Bindings & Episode Status ───────

export interface RoomCatalogStatePayload {
  customSeries: unknown[];
  castBindings: Record<string, Record<string, { actorName: string }>>;
  episodeMeta: Record<
    string,
    {
      stage: 'empty' | 'translate' | 'record' | 'mix' | 'done';
      assignee?: string;
      note?: string;
      updatedBy?: string;
      updatedAt?: number;
    }
  >;
  updatedBy?: string;
  updatedAt?: string | null;
}

export async function fetchRoomCatalogState(session: CollabSession): Promise<{
  ok: boolean;
  state?: RoomCatalogStatePayload;
  error?: string;
}> {
  const { data, error } = await getSupabase().rpc('haraka_get_room_catalog_state', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as {
    ok?: boolean;
    custom_series_json?: unknown[];
    cast_bindings_json?: RoomCatalogStatePayload['castBindings'];
    episode_meta_json?: RoomCatalogStatePayload['episodeMeta'];
    updated_by?: string;
    updated_at?: string | null;
    message?: string;
  };
  if (!payload?.ok) return { ok: false, error: payload?.message ?? 'Błąd odczytu katalogu pokoju.' };
  return {
    ok: true,
    state: {
      customSeries: Array.isArray(payload.custom_series_json) ? payload.custom_series_json : [],
      castBindings: payload.cast_bindings_json && typeof payload.cast_bindings_json === 'object' ? payload.cast_bindings_json : {},
      episodeMeta: payload.episode_meta_json && typeof payload.episode_meta_json === 'object' ? payload.episode_meta_json : {},
      updatedBy: payload.updated_by,
      updatedAt: payload.updated_at,
    },
  };
}

export async function saveRoomCatalogState(
  session: CollabSession,
  state: Pick<RoomCatalogStatePayload, 'customSeries' | 'castBindings' | 'episodeMeta'>
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await getSupabase().rpc('haraka_save_room_catalog_state', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_custom_series_json: state.customSeries,
    p_cast_bindings_json: state.castBindings,
    p_episode_meta_json: state.episodeMeta,
    p_updated_by: session.nickname.trim(),
  });
  if (error) return { ok: false, error: readableError(error.message) };
  const payload = data as { ok?: boolean; message?: string };
  if (!payload?.ok) return { ok: false, error: payload?.message ?? 'Nie udało się zapisać katalogu seriali.' };
  return { ok: true };
}

export interface RoomProjectVersion {
  id: number;
  version: number;
  name: string;
  progress_recorded: number;
  progress_approved: number;
  progress_total: number;
  updated_by: string;
  updated_at: string;
}

export async function listRoomProjectVersions(
  session: CollabSession,
  projectId: string
): Promise<{ ok: true; versions: RoomProjectVersion[] } | { ok: false; error: string }> {
  const { data, error } = await getSupabase().rpc('haraka_list_room_project_versions', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: projectId,
  });
  if (error) {
    // PGRST202: the function is missing because the migration has not been applied yet.
    return { ok: false, error: error.code === 'PGRST202' ? 'serwer nie ma jeszcze włączonej historii.' : readableError(error.message) };
  }
  const payload = data as { ok?: boolean; versions?: RoomProjectVersion[]; message?: string };
  if (!payload?.ok) return { ok: false, error: payload?.message ?? 'nie udało się pobrać listy.' };
  return { ok: true, versions: Array.isArray(payload.versions) ? payload.versions : [] };
}

export async function fetchRoomProjectVersion(session: CollabSession, projectId: string, versionId: number): Promise<DubbingProject> {
  const { data, error } = await getSupabase().rpc('haraka_get_room_project_version', {
    p_room_id: session.roomId.trim().toUpperCase(),
    p_token: session.token,
    p_project_id: projectId,
    p_version_id: versionId,
  });
  if (error) throw new Error(readableError(error.message));
  const payload = data as { ok?: boolean; project_json?: DubbingProject; message?: string };
  if (!payload?.ok || !payload.project_json) throw new Error(payload?.message ?? 'Nie udało się pobrać wersji.');
  return payload.project_json;
}

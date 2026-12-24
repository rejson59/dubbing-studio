import type { BrowserContext, Page } from '@playwright/test';
import { createBlankProject } from '../src/lib/demoProject';
import type { DubCharacter, DubCue, DubbingProject } from '../src/types/dubbing';

const ROOM = 'TEST-ROOM';

interface Row {
  version: number;
  project: DubbingProject;
}

/** In-memory stand-in for the room RPCs, with the same version check as the database. */
export class FakeRoom {
  readonly projects = new Map<string, Row>();
  readonly versions: Array<{ id: number; project_id: string; project: DubbingProject; updated_by: string }> = [];
  /** Files sent to the room. */
  readonly media = new Map<string, Buffer>();
  /** The file function does not start: even the preflight fails, as in December 2026. */
  mediaDown = false;
  /** Rows of the voice sample table, by id. */
  readonly voices = new Map<string, Record<string, unknown>>();
  offline = false;
  saves = 0;

  constructor(readonly head: DubbingProject) {
    this.projects.set(head.id, { version: 1, project: structuredClone(head) });
  }

  private rpc(name: string, body: Record<string, unknown>): unknown {
    const id = String(body.p_project_id ?? '');
    const row = this.projects.get(id);
    switch (name) {
      case 'haraka_get_room':
        return { ok: true, version: 1, name: 'Test', project_json: this.head };
      case 'haraka_get_room_project':
        return row ? { ok: true, version: row.version, project_json: row.project } : { ok: false, error: 'not_found' };
      case 'haraka_save_room_project': {
        const expected = body.p_expected_version as number | null;
        if (expected !== null && expected !== (row?.version ?? 0)) {
          return { ok: false, conflict: true, version: row?.version, project_json: row?.project };
        }
        if (row) this.versions.push({ id: this.versions.length + 1, project_id: id, project: row.project, updated_by: 'Ola' });
        const version = (row?.version ?? 0) + 1;
        this.projects.set(id, { version, project: body.p_project_json as DubbingProject });
        this.saves += 1;
        return { ok: true, version };
      }
      case 'haraka_list_media':
        return { ok: true, items: [...this.media].map(([mediaId, file]) => ({ id: mediaId, kind: 'original', size_bytes: file.length })) };
      case 'haraka_delete_room_project':
        this.projects.delete(id);
        return { ok: true };
      case 'haraka_list_room_projects':
        return {
          ok: true,
          projects: [...this.projects].map(([project_id, r]) => ({
            project_id,
            name: r.project.title,
            series_id: r.project.seriesId ?? null,
            series_title: null,
            episode_code: r.project.episodeCode ?? null,
            episode_title: null,
            progress_recorded: 0,
            progress_approved: 0,
            progress_total: r.project.cues.length,
            version: r.version,
            updated_by: 'Ola',
            updated_at: new Date(r.project.updatedAt).toISOString(),
          })),
        };
      case 'haraka_list_room_project_versions':
        return {
          ok: true,
          versions: this.versions
            .filter((v) => v.project_id === id)
            .map((v) => ({
              id: v.id,
              version: v.id,
              name: v.project.title,
              progress_recorded: 0,
              progress_approved: 0,
              progress_total: v.project.cues.length,
              updated_by: v.updated_by,
              updated_at: '2026-12-01T10:00:00Z',
            })),
        };
      case 'haraka_get_room_project_version':
        return { ok: true, project_json: this.versions.find((v) => v.id === body.p_version_id)?.project };
      case 'haraka_list_voice_samples':
        return { ok: true, items: [...this.voices.values()] };
      case 'haraka_upsert_voice_sample': {
        const old = this.voices.get(String(body.p_sample_id));
        const sample = {
          created_at: '2026-12-01T10:00:00Z',
          ...old,
          id: body.p_sample_id,
          ...Object.fromEntries(Object.entries(body).map(([k, v]) => [k.replace('p_', ''), v])),
        };
        this.voices.set(String(body.p_sample_id), sample);
        return { ok: true, sample };
      }
      case 'haraka_list_contact_messages':
        return [];
      default:
        return { ok: true, version: 1, items: [], projects: [] };
    }
  }

  async connect(context: BrowserContext, nickname: string): Promise<void> {
    await isolate(context);
    await context.route(/\/rest\/v1\/rpc\//, async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (this.offline) return route.abort('internetdisconnected');
      const name = new URL(request.url()).pathname.split('/rpc/')[1];
      return route.fulfill({ json: this.rpc(name, request.postDataJSON() ?? {}), headers });
    });
    await context.route(/\/functions\/v1\/haraka-media/, async (route) => {
      if (this.mediaDown) return route.abort('failed');
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (this.offline) return route.abort('internetdisconnected');
      const id = request.headers()['x-audio-id'];
      if (request.method() === 'POST') {
        this.media.set(id, request.postDataBuffer() ?? Buffer.alloc(0));
        return route.fulfill({ json: { ok: true }, headers });
      }
      // Browsers cache by address, so the address alone has to say which file it is.
      const body = this.media.get(new URL(request.url()).searchParams.get('audio_id') ?? '');
      return body
        ? route.fulfill({ body, contentType: 'application/octet-stream', headers })
        : route.fulfill({ status: 404, json: { ok: false }, headers });
    });
    await context.addInitScript(
      ([room, nick]) => {
        localStorage.setItem('haraka_nickname_v1', nick);
        localStorage.setItem('haraka_active_room_session_v1', JSON.stringify({ roomId: room, token: 'x'.repeat(32), nickname: nick }));
      },
      [ROOM, nickname]
    );
  }
}

/** Tests never reach the real backend. */
export async function isolate(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => route.abort()
  );
  await context.routeWebSocket(/.*/, () => {});
  await context.addInitScript(() => {
    localStorage.setItem('haraka_studio_guide_seen_v2', '1');
    // On a computer this slow the studio separates voices only when asked, so other tests run undisturbed.
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
  });
}

export function makeProject(): DubbingProject {
  const at = Date.UTC(2026, 0, 1);
  const base = createBlankProject('Odcinek z pokoju');
  const role = (id: string, name: string, actorName?: string): DubCharacter => ({
    id,
    name,
    actorName,
    role: '',
    color: '#38d9a9',
    avatarEmoji: '',
    demoPitchHz: 200,
    muted: false,
    solo: false,
    volume: 1,
    pan: 0,
    armed: false,
  });
  const line = (n: number, characterId: string): DubCue => ({
    id: `q${n}`,
    characterId,
    text: `Kwestia numer ${n}`,
    startSec: n * 2,
    durationSec: 1.5,
    pauseAfterSec: 0,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0,
    fadeOutSec: 0,
    clipGain: 1,
    updatedAt: at,
  });
  return {
    ...base,
    id: 'ep-room',
    characters: [role('c1', 'Ivy', 'Kuba'), role('c2', 'Mal')],
    cues: [line(1, 'c1'), line(2, 'c2'), line(3, 'c1')],
    createdAt: at,
    updatedAt: at,
  };
}

/** Projects as they are stored in this browser. */
export function storedProjects(page: Page): Promise<DubbingProject[]> {
  return page.evaluate(
    () =>
      new Promise<DubbingProject[]>((resolve, reject) => {
        const open = indexedDB.open('dubbing-studio-db-v1');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('projects').objectStore('projects').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result as DubbingProject[]);
          };
        };
      })
  );
}

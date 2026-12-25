import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeIncomingCloudProject, serializeProjectForCloud, type RoomProjectSummary } from '../src/lib/collabClient.ts';
import { createBlankProject } from '../src/lib/demoProject.ts';
import { createMeetProject, isVideoFile, matchMeetClip, titleFromFileName } from '../src/lib/meetClips.ts';
import { buildProjectRows } from '../src/lib/projectList.ts';
import { picturesForEpisode } from '../src/lib/seriesCatalog.ts';
import { projectPictures } from '../src/lib/projectPicture.ts';
import { RoomSyncQueue } from '../src/lib/roomSyncQueue.ts';

const at = (iso: string) => Date.parse(iso);
const inRoom = (id: string, patch: Partial<RoomProjectSummary> = {}): RoomProjectSummary => ({
  project_id: id,
  name: 'Z pokoju',
  series_id: null,
  series_title: null,
  episode_code: null,
  episode_title: null,
  progress_recorded: 1,
  progress_approved: 0,
  progress_total: 4,
  version: 1,
  updated_by: 'Ola',
  updated_at: '2026-12-20T10:00:00Z',
  ...patch,
});

describe('Meet clips', () => {
  it('recognises the character in many spellings of the file name', () => {
    const cases: Record<string, string> = {
      'Meet Ivy.mp4': 'MEET-IVY',
      'Meet (Sox).mp4': 'MEET-SOX',
      'meet_mal-1080p.MP4': 'MEET-MAL',
      'MeetRico (1).mov': 'MEET-RICO',
      'Paws of Purity _ Meet Ivy... [CoR7eEG5EUg].mp4': 'MEET-IVY',
      'Meet Malachi.mp4': 'MEET-MAL',
    };
    for (const [name, code] of Object.entries(cases)) assert.equal(matchMeetClip(name)?.episodeCode, code, name);
  });

  it('leaves other films alone', () => {
    for (const name of ['Meet the crew.mp4', 'Meeting Ivy.mp4', 'Pilot.mp4']) assert.equal(matchMeetClip(name), null, name);
    assert.equal(titleFromFileName('Mój_film  final.mp4'), 'Mój film final');
    assert.equal(isVideoFile({ name: 'a.MKV', type: '' }), true);
    assert.equal(isVideoFile({ name: 'a.wav', type: 'audio/wav' }), false);
  });

  it('gives a clip its cast and the same id for everybody', () => {
    const clip = matchMeetClip('Meet Sox.mp4')!;
    const project = createMeetProject(clip, { sox: { actorName: 'Kuba' } });
    assert.equal(project.id, createMeetProject(clip).id);
    assert.equal(project.characters.find((c) => c.name === 'Sox')?.actorName, 'Kuba');
  });
});

describe('Project list', () => {
  const local = (id: string, title: string, updated: string) => ({ ...createBlankProject(title), id, updatedAt: at(updated) });

  it('shows a project once, with the newer data', () => {
    const mine = local('a', 'Mój tytuł', '2026-12-21T10:00:00Z');
    const old = local('b', 'Stary', '2026-12-01T10:00:00Z');
    const rows = buildProjectRows([mine, old], [inRoom('a'), inRoom('b'), inRoom('c', { name: 'Projekt bez nazwy' })], mine);
    assert.deepEqual(rows.map((r) => [r.id, r.title, r.shared]), [
      ['a', 'Mój tytuł', true],
      ['b', 'Z pokoju', true],
      ['c', 'Projekt bez nazwy', true],
    ]);
    assert.equal(rows[1].total, 4);
  });

  it('hides the empty project the app starts with', () => {
    const blank = local('x', 'Nowy projekt', '2026-12-21T10:00:00Z');
    assert.equal(buildProjectRows([blank], [], blank).length, 0);
  });
});

it('a project deleted from the room can be created again', async () => {
  const project = { ...createBlankProject('Meet Mal'), id: 'mal' };
  const cloud = new Map([['mal', 3]]);
  const queue = new RoomSyncQueue({
    load: async (id) => (cloud.has(id) ? { project, version: cloud.get(id) } : {}),
    save: async (p, expected) => {
      if ((cloud.get(p.id) ?? 0) !== expected) return { ok: false, conflict: true };
      cloud.set(p.id, expected + 1);
      return { ok: true, version: expected + 1 };
    },
    merge: (mine) => mine,
    onRemote: () => {},
  });
  queue.enqueue(project);
  await queue.flush();
  cloud.delete('mal');
  queue.enqueue(project);
  await queue.flush();
  assert.equal(cloud.get('mal'), 1);
  queue.stop();
});

describe('project pictures', () => {
  it('sends one frame to the room and prefers the detailed one', () => {
    const p = createBlankProject('Film');
    p.video = { videoId: 'vid-1', thumbnails: ['data:black', 'data:a-lot-of-detail', 'data:some'] };
    const cloud = serializeProjectForCloud(p);
    assert.deepEqual(cloud.video.thumbnails, []);
    assert.equal(cloud.video.poster, 'data:a-lot-of-detail');
    assert.deepEqual(projectPictures(cloud.video), ['data:a-lot-of-detail']);
    assert.equal(projectPictures({ ...cloud.video, youtubeId: 'dQw4w9WgXcQ' }).length, 4);
    const cavTrailer = picturesForEpisode('calling-all-villains', 'TRAILER', { thumbnails: ['data:explosion-frame'] });
    assert.match(cavTrailer[0]!, /OfficialTrailer/);
    assert.equal(cavTrailer.at(-1), 'data:explosion-frame');
    const govPilot = picturesForEpisode('gameoverse', 'S01E01', { thumbnails: ['data:end-credits'] });
    assert.match(govPilot[0]!, /Gameoverse_Pilot_thumbnail_with_Logo/);
    const govTrailer = picturesForEpisode('gameoverse', 'TRAILER', { youtubeId: 'V2Gx9icNQiA', thumbnails: ['data:dino'] });
    assert.match(govTrailer[0]!, /TeaserThumbnail/);
    // Someone without frames does not wipe the picture out.
    assert.equal(serializeProjectForCloud(cloud).video.poster, 'data:a-lot-of-detail');
    assert.equal(mergeIncomingCloudProject({ ...p, video: { videoId: 'vid-1' } }, cloud).video.poster, 'data:a-lot-of-detail');
  });
});

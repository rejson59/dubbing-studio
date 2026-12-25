import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { arrangeProjectList } from '../src/lib/auditionProjects.ts';
import { matchCavFilm, createCavPilotProject, createCavTrailerProject, CAV_PILOT_PROJECT_ID, CAV_TRAILER_PROJECT_ID } from '../src/lib/callingAllVillains.ts';
import {
  matchGameoverseFilm,
  createGameoversePilotProject,
  createGameoverseTrailerProject,
  GAMEOVERSE_PILOT_PROJECT_ID,
  GAMEOVERSE_TRAILER_PROJECT_ID,
} from '../src/lib/gameoverse.ts';
import { arrangeFolders, folderIsOpen, PROJECT_FOLDERS, upsertFolderOpen } from '../src/lib/projectFolders.ts';
import { createPawsTrailerProject } from '../src/lib/pawsOfPurityTrailerProject.ts';
import type { ProjectRow } from '../src/lib/projectList.ts';

const rowOf = (p: ReturnType<typeof createPawsTrailerProject>): ProjectRow => ({
  id: p.id,
  title: p.title,
  recorded: 0,
  approved: 0,
  total: p.cues.length,
  updatedAt: 1,
  episodeCode: p.episodeCode,
  seriesId: p.seriesId,
  local: p,
  shared: false,
});

describe('Calling All Villains folder', () => {
  it('knows the trailer and pilot by file name, and a bare Pilot dropped on the folder', () => {
    assert.equal(matchCavFilm('Calling All Villains - Official Trailer.mp4')?.projectId, CAV_TRAILER_PROJECT_ID);
    assert.equal(matchCavFilm('Wzywam wszystkich złoczyńców — Pilot.mp4')?.projectId, CAV_PILOT_PROJECT_ID);
    assert.equal(matchCavFilm('Pilot.mp4'), null);
    assert.equal(matchCavFilm('Pilot.mp4', true)?.projectId, CAV_PILOT_PROJECT_ID);
    assert.equal(matchCavFilm('Zwiastun.mp4', true)?.projectId, CAV_TRAILER_PROJECT_ID);
    assert.equal(matchCavFilm('Paws of Purity - Pilot.mp4', true), null);
    assert.equal(matchCavFilm('Gameoverse - Pilot.mp4', true), null);
  });

  it('knows Gameoverse trailer and pilot by file name', () => {
    assert.equal(matchGameoverseFilm('GAMEOVERSE [OFFICIAL TRAILER].mp4')?.projectId, GAMEOVERSE_TRAILER_PROJECT_ID);
    assert.equal(matchGameoverseFilm('Gameoverse - Pilot.mp4')?.projectId, GAMEOVERSE_PILOT_PROJECT_ID);
    assert.equal(matchGameoverseFilm('Pilot.mp4'), null);
    assert.equal(matchGameoverseFilm('Pilot.mp4', true)?.projectId, GAMEOVERSE_PILOT_PROJECT_ID);
    assert.equal(matchGameoverseFilm('Zwiastun.mp4', true)?.projectId, GAMEOVERSE_TRAILER_PROJECT_ID);
    assert.equal(matchGameoverseFilm('Calling All Villains - Pilot.mp4', true), null);
    assert.equal(matchGameoverseFilm('Paws of Purity - Pilot.mp4', true), null);
    const trailer = createGameoverseTrailerProject();
    const pilot = createGameoversePilotProject();
    assert.equal(trailer.id, GAMEOVERSE_TRAILER_PROJECT_ID);
    assert.equal(trailer.video.youtubeId, 'V2Gx9icNQiA');
    assert.equal(pilot.id, GAMEOVERSE_PILOT_PROJECT_ID);
    assert.ok(pilot.characters.some((c) => c.name.startsWith('Kit')));
  });

  it('makes empty trailer and pilot projects ready for an MP4', () => {
    const trailer = createCavTrailerProject();
    const pilot = createCavPilotProject();
    assert.equal(trailer.id, CAV_TRAILER_PROJECT_ID);
    assert.equal(trailer.title, 'Zwiastun');
    assert.equal(trailer.seriesId, 'calling-all-villains');
    assert.equal(trailer.cues.length, 0);
    assert.equal(pilot.id, CAV_PILOT_PROJECT_ID);
    assert.equal(pilot.episodeCode, 'S01E01');
    assert.equal(pilot.video.youtubeId, '3AFJtcP2cp0');
    assert.ok(pilot.characters.some((c) => c.name === 'Mr. Puzzles'));
  });

  it('puts Paws and Calling All Villains in their own folders, with empty slots until a file is added', () => {
    const paws = createPawsTrailerProject();
    const entries = arrangeProjectList([rowOf(paws)], []);
    const { folders, loose } = arrangeFolders(entries);
    assert.equal(PROJECT_FOLDERS.length, 3);
    assert.equal(folders[0]!.folder.title, 'Łapy Oczyszczenia');
    assert.equal(folders[1]!.folder.title, 'Wzywam wszystkich złoczyńców');
    assert.equal(folders[1]!.folder.englishTitle, 'Calling All Villains');
    assert.equal(folders[2]!.folder.title, 'Gameoverse');
    assert.ok(folders[0]!.entries.length >= 1);
    assert.deepEqual(folders[1]!.missingSlots.map((s) => s.title), ['Zwiastun', 'Pilot']);
    assert.deepEqual(folders[2]!.missingSlots.map((s) => s.title), ['Zwiastun', 'Pilot']);
    assert.equal(folders[0]!.folder.slots[0]!.youtubeId, 'utFLIzgzaZo');
    assert.equal(folders[1]!.folder.slots[1]!.youtubeId, '3AFJtcP2cp0');
    assert.equal(folders[2]!.folder.slots[0]!.youtubeId, 'V2Gx9icNQiA');
    assert.equal(loose.length, 0);
  });

  it('remembers which project folders the user left open or closed', () => {
    assert.equal(folderIsOpen(null, 'gameoverse'), true);
    const closed = upsertFolderOpen(null, 'gameoverse', false);
    assert.equal(folderIsOpen(closed, 'gameoverse'), false);
    assert.equal(folderIsOpen(closed, 'paws-of-purity'), true);
    const reopened = upsertFolderOpen(closed, 'gameoverse', true);
    assert.equal(folderIsOpen(reopened, 'gameoverse'), true);
    assert.equal(folderIsOpen('not-json', 'gameoverse'), true);
  });
});

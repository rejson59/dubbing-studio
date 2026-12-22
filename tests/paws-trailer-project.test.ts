import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createPawsTrailerProject,
  PAWS_TRAILER_PROJECT_ID,
  PAWS_TRAILER_TITLE,
  PAWS_TRAILER_YOUTUBE_ID,
} from '../src/lib/pawsOfPurityTrailerProject.ts';

describe('pawsOfPurityTrailerProject', () => {
  it('creates a standalone Polish-named trailer project with muted YouTube preview and full cast', () => {
    const project = createPawsTrailerProject();
    assert.equal(project.id, PAWS_TRAILER_PROJECT_ID);
    assert.equal(project.title, PAWS_TRAILER_TITLE);
    assert.ok(project.title.includes('Łapy Oczyszczenia'));
    assert.equal(project.seriesId, 'paws-of-purity');
    assert.equal(project.episodeCode, 'TRAILER');
    assert.equal(project.video.youtubeId, PAWS_TRAILER_YOUTUBE_ID);
    assert.equal(project.video.youtubeMuted, true);
    assert.equal(project.characters.length, 8);
    assert.equal(project.cues.length, 0);
    assert.ok(project.durationSec >= 90);
  });
});

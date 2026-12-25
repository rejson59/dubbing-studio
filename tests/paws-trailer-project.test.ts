import assert from 'node:assert/strict';
import { matchMeetClip } from '../src/lib/meetClips.ts';
import { findOverlappingCueIds } from '../src/lib/timelineActions.ts';
import { hasDraftTimes, timeTrailer } from '../src/lib/trailerScript.ts';
import { describe, it } from 'node:test';
import {
  createPawsPilotProject,
  createPawsTrailerProject,
  matchPawsFilm,
  pawsProjectIdOfYouTube,
  withKnownBroadcast,
  PAWS_PILOT_PROJECT_ID,
  PAWS_TRAILER_PROJECT_ID,
  PAWS_TRAILER_TITLE,
  PAWS_TRAILER_YOUTUBE_ID,
} from '../src/lib/pawsOfPurityTrailerProject.ts';

describe('pawsOfPurityTrailerProject', () => {
  it('creates a standalone Polish-named trailer project with muted YouTube preview and full cast', () => {
    const project = createPawsTrailerProject();
    assert.equal(project.id, PAWS_TRAILER_PROJECT_ID);
    assert.equal(project.title, PAWS_TRAILER_TITLE);
    assert.equal(project.seriesId, 'paws-of-purity');
    assert.equal(project.episodeCode, 'TRAILER');
    assert.equal(project.video.youtubeId, PAWS_TRAILER_YOUTUBE_ID);
    assert.equal(project.video.youtubeMuted, true);
    assert.equal(project.characters.length, 8);
    assert.equal(project.cues.length, 28);
    assert.ok(project.durationSec === 130);
  });

  it('has the whole Pilot ready under its own id', () => {
    const pilot = createPawsPilotProject();
    assert.equal(pilot.id, PAWS_PILOT_PROJECT_ID);
    assert.equal(pilot.title, 'Pilot');
    assert.equal(pilot.episodeCode, 'S01E01');
    assert.equal(pilot.cues.length, 404);
    assert.equal(pilot.video.youtubeId, 'isk2kWKeQBA');
    assert.equal(pilot.durationSec, 1538);
  });

  it('knows both films by file name and by link', () => {
    assert.equal(matchPawsFilm('Paws of Purity | Trailer.mp4')?.projectId, PAWS_TRAILER_PROJECT_ID);
    assert.equal(matchPawsFilm('Paws_of_Purity-Final_Trailer_1080p.webm')?.projectId, PAWS_TRAILER_PROJECT_ID);
    assert.equal(matchPawsFilm('20261108-Paws of Purity - Pilot [isk2kWKeQBA].mp4')?.projectId, PAWS_PILOT_PROJECT_ID);
    assert.equal(matchPawsFilm('Paws of Purity - Pilot_2160p.mp4')?.projectId, PAWS_PILOT_PROJECT_ID);
    assert.equal(matchPawsFilm('Paws of Purity - Pilot_2160p.mp4')?.shareLabel, 'Pilot');
    for (const other of ['Paws of Purity Kickstarter Trailer.mp4', 'Other Show Pilot.mp4', 'Paws of Purity - Intro.mp4', 'Meet Ivy.mp4']) assert.equal(matchPawsFilm(other), null, other);
    assert.equal(matchMeetClip('Paws of Purity | Trailer.mp4'), null);
    assert.equal(pawsProjectIdOfYouTube('isk2kWKeQBA'), PAWS_PILOT_PROJECT_ID);
    assert.equal(pawsProjectIdOfYouTube('CoR7eEG5EUg'), 'paws-of-purity-meet-ivy-pl');
  });

  it('keeps YouTube on a 4K drop so the crew can watch without the file', () => {
    const local = { videoId: 'vid-local', fileName: 'Paws of Purity - Pilot_2160p.mp4' };
    const base = { ...createPawsPilotProject(), video: local };
    const next = withKnownBroadcast(base, 'Paws of Purity - Pilot_2160p.mp4');
    assert.equal(next.video.videoId, 'vid-local');
    assert.equal(next.video.youtubeId, 'isk2kWKeQBA');
    assert.equal(next.video.youtubeTitle, 'Pilot');
    assert.equal(next.video.youtubeMuted, true);
    assert.equal(withKnownBroadcast(base, 'other.mp4').video.youtubeId, undefined);
  });

  it('puts the trailer lines where the film says them, once', () => {
    const draft = createPawsTrailerProject();
    assert.equal(findOverlappingCueIds(draft.cues).size, 0);
    assert.ok(hasDraftTimes(draft));
    // Captions cut in other places, with a wrong word, a missing line and one nobody wrote down.
    const words = draft.cues.filter((c) => c.textAlt !== 'Huh?').flatMap((c) => c.textAlt!.replace('Howl', 'House').split(' '));
    const heard = [];
    for (let i = 0; i < words.length; i += 4) heard.push({ start: 6 + i * 0.5, end: 8 + i * 0.5, text: words.slice(i, i + 4).join(' ') });
    heard.push({ start: 126, end: 127, text: 'Goodbye' });
    const timed = timeTrailer({ ...draft, cues: draft.cues.map((c, i) => (i === 0 ? { ...c, takes: [{ id: 't' } as never] } : c)) }, heard)!;
    assert.equal(timed.cues.length, 28);
    assert.equal(timed.cues[0].startSec, 6);
    assert.equal(timed.cues[0].takes.length, 1);
    let at = 0;
    draft.cues.forEach((c, i) => {
      assert.equal(timed.cues[i].text, c.text);
      assert.ok(timed.cues[i].startSec >= at, c.text);
      at = timed.cues[i].startSec;
      if (c.textAlt === 'Huh?') return;
      const expected = 6 + words.join(' ').slice(0, words.join(' ').indexOf(c.textAlt!.replace('Howl', 'House'))).split(' ').length * 0.5 - 0.5;
      assert.ok(Math.abs(timed.cues[i].startSec - expected) < 1.6, `${c.text}: ${timed.cues[i].startSec}, ${expected}`);
    });
    assert.ok(!hasDraftTimes(timed));
    assert.equal(timeTrailer(timed, heard), null);
    assert.equal(timeTrailer(draft, [{ start: 1, end: 5, text: 'Something else is said here' }]), null);
  });

  it('lines up the Polish script with Polish captions in a local MP4, even after YouTube times', () => {
    const draft = createPawsTrailerProject();
    const shifted = draft.cues.map((c) => ({ start: c.startSec + 2.4, end: c.startSec + 2.4 + c.durationSec, text: c.text }));
    const timed = timeTrailer(draft, shifted)!;
    assert.ok(Math.abs(timed.cues[0]!.startSec - (draft.cues[0]!.startSec + 2.4)) < 0.35);
    assert.equal(timed.cues[0]!.text, draft.cues[0]!.text);
    const youtubeTimes = timeTrailer(draft, draft.cues.map((c) => ({ start: c.startSec, end: c.startSec + c.durationSec, text: c.textAlt! })))!;
    const fromFile = timeTrailer(youtubeTimes, shifted)!;
    assert.ok(Math.abs(fromFile.cues[0]!.startSec - (draft.cues[0]!.startSec + 2.4)) < 0.35);
  });
});

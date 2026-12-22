import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createTappedCue, parseYouTubeInfoMessage } from '../src/lib/youtube.ts';
import { buildCloudAvatarMap, isValidAvatarUrl } from '../src/lib/avatarStore.ts';
import { buildProjectDiscordSummary, buildSeriesDiscordSummary } from '../src/lib/discordSummary.ts';
import { SERIES_CATALOG, createEpisodeTemplateProject, type CatalogTeamState } from '../src/lib/seriesCatalog.ts';

describe('Studio upgrades: YT infoDelivery, Live Cue Tapper, Cloud Avatars, Discord Summary', () => {
  it('parses YouTube iframe infoDelivery messages safely', () => {
    const parsed = parseYouTubeInfoMessage(
      JSON.stringify({ event: 'infoDelivery', info: { duration: 124.5, currentTime: 18.2, playerState: 1 } }),
    );
    assert.deepEqual(parsed, { durationSec: 124.5, currentTimeSec: 18.2, playerState: 1 });
    assert.equal(parseYouTubeInfoMessage('not-json'), null);
    assert.equal(parseYouTubeInfoMessage({ event: 'other', info: { duration: 10 } }), null);
  });

  it('creates clean tapped cues with sensible minimum duration', () => {
    const cue = createTappedCue({ id: 'cue-1', characterId: 'mylo-1', startSec: 12.34, endSec: 15.1 });
    assert.equal(cue.startSec, 12.34);
    assert.equal(cue.durationSec, 2.76);
    assert.equal(cue.reviewStatus, 'todo');

    const quickTap = createTappedCue({ id: 'cue-2', characterId: 'sox-2', startSec: 4, endSec: 4.05 });
    assert.equal(quickTap.durationSec, 2.2);
  });

  it('validates synced avatar URLs and builds merged cloud avatar map', () => {
    assert.equal(isValidAvatarUrl('https://example.com/mylo.png'), true);
    assert.equal(isValidAvatarUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
    assert.equal(isValidAvatarUrl('javascript:alert(1)'), false);
    assert.equal(isValidAvatarUrl('http://insecure.example/a.png'), false);

    const map = buildCloudAvatarMap({
      'paws-of-purity': {
        mylo: { avatarUrl: 'https://example.com/mylo.png' },
        bad: { avatarUrl: 'javascript:alert(1)' },
      },
    });
    assert.equal(map.mylo, 'https://example.com/mylo.png');
    assert.equal(map.bad, undefined);
  });

  it('formats Discord status summaries for projects and series', () => {
    const paws = SERIES_CATALOG[0];
    const trailerSeason = paws.seasons.find((s) => s.seasonNumber === 0)!;
    const trailer = trailerSeason.episodes[0];
    const proj = createEpisodeTemplateProject(paws, trailerSeason, trailer, {
      castBindings: { mylo: { actorName: 'Kacper' } },
    });
    const projText = buildProjectDiscordSummary(proj);
    assert.ok(projText.includes('Łapy Oczyszczenia'));
    assert.ok(projText.includes('Kacper'));
    assert.ok(projText.includes('utFLIzgzaZo'));

    const state: CatalogTeamState = {
      customSeries: [],
      castBindings: { 'paws-of-purity': { mylo: { actorName: 'Kacper' } } },
      episodeMeta: {
        'paws-of-purity:TRAILER': { stage: 'record', assignee: 'Ania' },
      },
    };
    const seriesText = buildSeriesDiscordSummary(paws, state);
    assert.ok(seriesText.includes('Kacper'));
    assert.ok(seriesText.includes('TRAILER'));
    assert.ok(seriesText.includes('Ania'));
  });
});

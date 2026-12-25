import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CAV_YOUTUBE_PRESETS,
  GAMEOVERSE_YOUTUBE_PRESETS,
  PAWS_OF_PURITY_YOUTUBE_PRESETS,
  STUDIO_YOUTUBE_PRESETS,
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  youtubeThumbnailUrls,
} from '../src/lib/youtube.ts';
import { SERIES_CATALOG, createEpisodeTemplateProject } from '../src/lib/seriesCatalog.ts';
import { CASTING_SERIES_OPTIONS } from '../src/lib/castRoster.ts';

describe('YouTube muted trailer & Paws of Purity priority', () => {
  it('extracts YouTube video IDs from watch, youtu.be, shorts, embed, and bare IDs', () => {
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=utFLIzgzaZo'), 'utFLIzgzaZo');
    assert.equal(extractYouTubeVideoId('https://youtu.be/isk2kWKeQBA?si=abc123'), 'isk2kWKeQBA');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/Wc7kwrCIfRs'), 'Wc7kwrCIfRs');
    assert.equal(extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/utFLIzgzaZo'), 'utFLIzgzaZo');
    assert.equal(extractYouTubeVideoId('Wc7kwrCIfRs'), 'Wc7kwrCIfRs');
    assert.equal(extractYouTubeVideoId('https://example.com/not-youtube'), null);
    assert.equal(extractYouTubeVideoId(''), null);
  });

  it('builds privacy-enhanced muted embed URLs for dubbing', () => {
    const url = buildYouTubeEmbedUrl('utFLIzgzaZo', { muted: true, startSec: 12.7 });
    assert.ok(url.startsWith('https://www.youtube-nocookie.com/embed/utFLIzgzaZo?'));
    assert.ok(url.includes('mute=1'));
    assert.ok(url.includes('enablejsapi=1'));
    assert.ok(url.includes('start=12'));
    assert.ok(url.includes('controls=0'));
  });

  it('puts Paws of Purity first in series catalog and casting, and seeds YouTube IDs', () => {
    assert.equal(SERIES_CATALOG[0].id, 'paws-of-purity');
    assert.equal(CASTING_SERIES_OPTIONS[0].id, 'paws-of-purity');
    assert.ok(PAWS_OF_PURITY_YOUTUBE_PRESETS.length >= 3);

    const paws = SERIES_CATALOG[0];
    const trailerSeason = paws.seasons.find((s) => s.seasonNumber === 0);
    assert.ok(trailerSeason, 'Expected Zwiastun & Intro section for Paws of Purity');
    const trailer = trailerSeason!.episodes.find((e) => e.code === 'TRAILER');
    assert.equal(trailer?.youtubeId, 'utFLIzgzaZo');

    const tpl = createEpisodeTemplateProject(paws, trailerSeason!, trailer!);
    assert.equal(tpl.video.youtubeId, 'utFLIzgzaZo');
    assert.equal(tpl.video.youtubeMuted, true);
  });

  it('lists official YouTube thumbs (maxres first) and presets for every series', () => {
    const urls = youtubeThumbnailUrls('V2Gx9icNQiA');
    assert.equal(urls[0], 'https://i.ytimg.com/vi/V2Gx9icNQiA/maxresdefault.jpg');
    assert.ok(urls.some((u) => u.endsWith('/hqdefault.jpg')));
    assert.deepEqual(youtubeThumbnailUrls('nope'), []);
    assert.ok(CAV_YOUTUBE_PRESETS.some((p) => p.id === '3AFJtcP2cp0'));
    assert.ok(GAMEOVERSE_YOUTUBE_PRESETS.some((p) => p.id === 'V2Gx9icNQiA'));
    assert.ok(STUDIO_YOUTUBE_PRESETS.length > PAWS_OF_PURITY_YOUTUBE_PRESETS.length);
  });
});

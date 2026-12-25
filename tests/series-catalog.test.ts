import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBlankSeriesTemplateProject,
  createEpisodeTemplateProject,
  findCatalogEpisode,
  makeEpisodeMetaKey,
  mergeSeriesCatalogs,
  SERIES_CATALOG,
} from '../src/lib/seriesCatalog.ts';

describe('SERIES_CATALOG & empty episode templates', () => {
  it('lists Paws of Purity first, then Calling All Villains and Gameoverse, with unique IDs and episode codes', () => {
    const ids = SERIES_CATALOG.map((s) => s.id);
    assert.deepEqual(ids, ['paws-of-purity', 'calling-all-villains', 'gameoverse']);

    const paws = SERIES_CATALOG[0];
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 0)?.episodes.length, 2);
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 1)?.episodes.length, 2);

    const cavTrailer = findCatalogEpisode('calling-all-villains', 'TRAILER');
    const govPilot = findCatalogEpisode('gameoverse', 'S01E01');
    assert.match(cavTrailer?.posterUrl ?? '', /OfficialTrailer/);
    assert.match(govPilot?.posterUrl ?? '', /Gameoverse_Pilot_thumbnail_with_Logo/);
    assert.equal(findCatalogEpisode('calling-all-villains', 'NOPE'), undefined);

    for (const series of SERIES_CATALOG) {
      const seenCodes = new Set<string>();
      for (const season of series.seasons) {
        for (const ep of season.episodes) {
          assert.ok(ep.code.length > 0 && ep.title.length > 0);
          assert.equal(seenCodes.has(ep.code), false, `duplicate episode code ${ep.code} in ${series.id}`);
          seenCodes.add(ep.code);
        }
      }
    }
  });

  it('creates clean empty templates with optional pre-seeded character cast', () => {
    const paws = SERIES_CATALOG[0];
    const s1 = paws.seasons.find((s) => s.seasonNumber === 1)!;
    const ep1 = s1.episodes[0];

    const withCast = createEpisodeTemplateProject(paws, s1, ep1, { includeCast: true });
    assert.equal(withCast.cues.length, 0);
    assert.equal(withCast.sfxClips.length, 0);
    assert.equal(withCast.markers.length, 0);
    assert.equal(withCast.video.videoId, undefined);
    assert.equal(withCast.seriesId, 'paws-of-purity');
    assert.equal(withCast.episodeCode, 'S01E01');
    assert.ok(withCast.characters.length >= 6);
    assert.ok(withCast.title.includes(ep1.title));

    const bare = createEpisodeTemplateProject(paws, s1, ep1, { includeCast: false });
    assert.equal(bare.characters.length, 0);
    assert.equal(bare.cues.length, 0);

    const blankSeries = createBlankSeriesTemplateProject(SERIES_CATALOG[0], 'Zwiastun PL');
    assert.equal(blankSeries.seriesId, 'paws-of-purity');
    assert.equal(blankSeries.episodeCode, undefined);
    assert.equal(blankSeries.cues.length, 0);
    assert.ok(blankSeries.characters.length >= 6);
  });

  it('merges custom series/seasons/episodes and applies fixed actor cast bindings', () => {
    const merged = mergeSeriesCatalogs(SERIES_CATALOG, [
      {
        id: 'paws-of-purity',
        title: 'Paws of Purity',
        tagline: '',
        accentColor: '#e35b64',
        badge: 'Sezon 1',
        defaultAltLang: 'en',
        characters: [
          {
            key: 'custom-cameo',
            name: 'Gość Specjalny',
            role: 'Epizod',
            color: '#fff',
            avatarEmoji: '🌟',
            demoPitchHz: 180,
          },
        ],
        seasons: [
          {
            seasonNumber: 9,
            label: 'Sezon 9',
            episodes: [{ code: 'S09E01', number: 1, title: 'Nowy odcinek' }],
          },
        ],
      },
      {
        id: 'my-show',
        title: 'Mój Serial',
        tagline: 'Test',
        accentColor: '#e35b64',
        badge: 'Własny',
        defaultAltLang: 'en',
        characters: [],
        seasons: [{ seasonNumber: 1, label: 'Sezon 1', episodes: [] }],
      },
    ]);

    assert.equal(merged.length, 4);
    const paws = merged.find((s) => s.id === 'paws-of-purity')!;
    assert.ok(paws.seasons.some((se) => se.seasonNumber === 9 && se.episodes[0].code === 'S09E01'));
    assert.ok(paws.characters.some((c) => c.key === 'custom-cameo'));

    const s1 = paws.seasons.find((s) => s.seasonNumber === 1)!;
    const ep = createEpisodeTemplateProject(paws, s1, s1.episodes[0], {
      includeCast: true,
      castBindings: {
        ivy: { actorName: 'Kasia' },
      },
    });
    const lead = ep.characters.find((c) => c.name.startsWith('Ivy'));
    assert.equal(lead?.actorName, 'Kasia');
    assert.equal(makeEpisodeMetaKey('paws-of-purity', 's01e01'), 'paws-of-purity:S01E01');
  });
});

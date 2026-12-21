import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBlankSeriesTemplateProject,
  createEpisodeTemplateProject,
  findExistingProjectForEpisode,
  makeEpisodeMetaKey,
  mergeSeriesCatalogs,
  SERIES_CATALOG,
} from '../src/lib/seriesCatalog.ts';

describe('SERIES_CATALOG & empty episode templates', () => {
  it('contains Paws of Purity (#1), Hazbin Hotel S1, and Helluva Boss with unique IDs and episode codes', () => {
    const ids = SERIES_CATALOG.map((s) => s.id);
    assert.deepEqual(ids, ['paws-of-purity', 'hazbin-hotel', 'helluva-boss']);

    const paws = SERIES_CATALOG[0];
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 0)?.episodes.length, 2);
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 1)?.episodes.length, 2);

    const hazbin = SERIES_CATALOG[1];
    assert.equal(hazbin.seasons.find((s) => s.seasonNumber === 1)?.episodes.length, 8);
    assert.equal(hazbin.seasons.find((s) => s.seasonNumber === 0)?.episodes.length, 1);

    const helluva = SERIES_CATALOG[2];
    assert.equal(helluva.seasons.find((s) => s.seasonNumber === 1)?.episodes.length, 8);
    assert.equal(helluva.seasons.find((s) => s.seasonNumber === 2)?.episodes.length, 12);
    assert.equal(helluva.seasons.find((s) => s.seasonNumber === 3)?.episodes.length, 8);
    assert.equal(helluva.seasons.find((s) => s.seasonNumber === 99)?.episodes.length, 14);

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
    const hazbin = SERIES_CATALOG[1];
    const s1 = hazbin.seasons.find((s) => s.seasonNumber === 1)!;
    const ep1 = s1.episodes[0];

    const withCast = createEpisodeTemplateProject(hazbin, s1, ep1, { includeCast: true });
    assert.equal(withCast.cues.length, 0);
    assert.equal(withCast.sfxClips.length, 0);
    assert.equal(withCast.markers.length, 0);
    assert.deepEqual(withCast.video, {});
    assert.equal(withCast.seriesId, 'hazbin-hotel');
    assert.equal(withCast.episodeCode, 'S01E01');
    assert.ok(withCast.characters.length >= 6);
    assert.ok(withCast.title.includes('Overture'));

    const bare = createEpisodeTemplateProject(hazbin, s1, ep1, { includeCast: false });
    assert.equal(bare.characters.length, 0);
    assert.equal(bare.cues.length, 0);

    const blankSeries = createBlankSeriesTemplateProject(SERIES_CATALOG[0], 'Zwiastun PL');
    assert.equal(blankSeries.seriesId, 'paws-of-purity');
    assert.equal(blankSeries.episodeCode, undefined);
    assert.equal(blankSeries.cues.length, 0);
    assert.ok(blankSeries.characters.length >= 6);

    const existing = findExistingProjectForEpisode([withCast, blankSeries], 'hazbin-hotel', 's01e01');
    assert.equal(existing?.id, withCast.id);
    assert.equal(findExistingProjectForEpisode([withCast], 'helluva-boss', 'S01E01'), null);
  });

  it('merges custom series/seasons/episodes and applies fixed actor cast bindings', () => {
    const merged = mergeSeriesCatalogs(SERIES_CATALOG, [
      {
        id: 'hazbin-hotel',
        title: 'Hazbin Hotel',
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
            defaultVoicePreset: 'clean',
            demoPitchHz: 180,
          },
        ],
        seasons: [
          {
            seasonNumber: 2,
            label: 'Sezon 2',
            episodes: [{ code: 'S02E01', number: 1, title: 'Nowy odcinek' }],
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
    const hazbin = merged.find((s) => s.id === 'hazbin-hotel')!;
    assert.ok(hazbin.seasons.some((se) => se.seasonNumber === 2 && se.episodes[0].code === 'S02E01'));
    assert.ok(hazbin.characters.some((c) => c.key === 'custom-cameo'));

    const s1 = hazbin.seasons.find((s) => s.seasonNumber === 1)!;
    const ep = createEpisodeTemplateProject(hazbin, s1, s1.episodes[0], {
      includeCast: true,
      castBindings: {
        charlie: { actorName: 'Kasia', defaultVoicePreset: 'studio_pro' },
      },
    });
    const charlie = ep.characters.find((c) => c.name.toLowerCase().includes('charlie'));
    assert.equal(charlie?.actorName, 'Kasia');
    assert.equal(charlie?.defaultVoicePreset, 'studio_pro');
    assert.equal(makeEpisodeMetaKey('hazbin-hotel', 's01e01'), 'hazbin-hotel:S01E01');
  });
});

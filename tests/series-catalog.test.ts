import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBlankSeriesTemplateProject,
  createEpisodeTemplateProject,
  makeEpisodeMetaKey,
  mergeSeriesCatalogs,
  SERIES_CATALOG,
} from '../src/lib/seriesCatalog.ts';

describe('SERIES_CATALOG & empty episode templates', () => {
  it('contains Paws of Purity (#1) and Helluva Boss with unique IDs and episode codes', () => {
    const ids = SERIES_CATALOG.map((s) => s.id);
    assert.deepEqual(ids, ['paws-of-purity', 'helluva-boss']);

    const paws = SERIES_CATALOG[0];
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 0)?.episodes.length, 2);
    assert.equal(paws.seasons.find((s) => s.seasonNumber === 1)?.episodes.length, 2);

    const helluva = SERIES_CATALOG[1];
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
    const helluva = SERIES_CATALOG[1];
    const s1 = helluva.seasons.find((s) => s.seasonNumber === 1)!;
    const ep1 = s1.episodes[0];

    const withCast = createEpisodeTemplateProject(helluva, s1, ep1, { includeCast: true });
    assert.equal(withCast.cues.length, 0);
    assert.equal(withCast.sfxClips.length, 0);
    assert.equal(withCast.markers.length, 0);
    assert.deepEqual(withCast.video, {});
    assert.equal(withCast.seriesId, 'helluva-boss');
    assert.equal(withCast.episodeCode, 'S01E01');
    assert.ok(withCast.characters.length >= 6);
    assert.ok(withCast.title.includes(ep1.title));

    const bare = createEpisodeTemplateProject(helluva, s1, ep1, { includeCast: false });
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
        id: 'helluva-boss',
        title: 'Helluva Boss',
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

    assert.equal(merged.length, 3);
    const helluva = merged.find((s) => s.id === 'helluva-boss')!;
    assert.ok(helluva.seasons.some((se) => se.seasonNumber === 9 && se.episodes[0].code === 'S09E01'));
    assert.ok(helluva.characters.some((c) => c.key === 'custom-cameo'));

    const s1 = helluva.seasons.find((s) => s.seasonNumber === 1)!;
    const ep = createEpisodeTemplateProject(helluva, s1, s1.episodes[0], {
      includeCast: true,
      castBindings: {
        blitzo: { actorName: 'Kasia', defaultVoicePreset: 'studio_pro' },
      },
    });
    const lead = ep.characters.find((c) => c.name.startsWith('Blitz'));
    assert.equal(lead?.actorName, 'Kasia');
    assert.equal(lead?.defaultVoicePreset, 'studio_pro');
    assert.equal(makeEpisodeMetaKey('helluva-boss', 's01e01'), 'helluva-boss:S01E01');
  });
});

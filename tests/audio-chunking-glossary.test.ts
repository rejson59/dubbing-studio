import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateMonoWavBytes,
  mergeChunkedDubCues,
  planAudioChunkRanges,
} from '../src/lib/audioChunking.ts';
import {
  formatGlossaryForPrompt,
  getDefaultGlossary,
  parseGlossaryText,
  resolveGlossaryKey,
  stringifyGlossaryEntries,
} from '../src/lib/seriesGlossary.ts';
import { formatCooldownRemaining } from '../src/lib/teamAiPool.ts';

describe('audioChunking (long episodes 20–60+ min)', () => {
  it('keeps short clips as a single chunk', () => {
    const sr = 16000;
    const samples = new Float32Array(sr * 120); // 2 min
    const ranges = planAudioChunkRanges(samples, sr, { targetSec: 240, maxSec: 300 });
    assert.equal(ranges.length, 1);
    assert.equal(ranges[0].startSec, 0);
    assert.equal(ranges[0].endSec, 120);
  });

  it('splits a 25-minute episode cleanly near quiet pauses within maxSec', () => {
    const sr = 1000; // lightweight rate for fast test
    const totalSec = 25 * 60; // 1500s
    const samples = new Float32Array(sr * totalSec);
    // Fill with steady speech-like amplitude
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin(i * 0.25) * 0.25;
    }
    // Insert clear silence pauses around 230s, 470s, 710s, 950s, 1190s
    for (const pauseSec of [230, 470, 710, 950, 1190]) {
      samples.fill(0, pauseSec * sr, (pauseSec + 2) * sr);
    }

    const ranges = planAudioChunkRanges(samples, sr, { targetSec: 240, maxSec: 300, searchWindowSec: 30 });
    assert.ok(ranges.length >= 6 && ranges.length <= 8, `unexpected chunk count: ${ranges.length}`);
    assert.equal(ranges[0].startSec, 0);
    assert.equal(ranges[ranges.length - 1].endSec, totalSec);

    for (const r of ranges) {
      assert.ok(r.endSec - r.startSec <= 300.01, `chunk exceeded maxSec: ${r.endSec - r.startSec}`);
      assert.ok(r.endSample > r.startSample);
    }
    // First cut should align right inside the inserted 230–232s silence pause
    assert.ok(ranges[0].endSec >= 229.9 && ranges[0].endSec <= 232.1, `first cut missed pause: ${ranges[0].endSec}`);
  });

  it('merges chunk cues, shifts timestamps, and deduplicates overlap seams', () => {
    const merged = mergeChunkedDubCues([
      {
        offsetSec: 0,
        cues: [
          { startSec: 1.0, endSec: 3.0, text: 'Cześć wszystkim', textAlt: 'Hello everyone' },
          { startSec: 238.5, endSec: 240.0, text: 'Idziemy tam', textAlt: 'Let us go there' },
        ],
      },
      {
        offsetSec: 238.0,
        cues: [
          { startSec: 0.6, endSec: 2.3, text: 'Idziemy tam teraz!', textAlt: 'Let us go there' },
          { startSec: 4.0, endSec: 6.5, text: 'Dobra, chodźmy.', textAlt: 'Alright, come on.' },
        ],
      },
    ]);

    assert.equal(merged.length, 3);
    assert.equal(merged[0].startSec, 1.0);
    assert.equal(merged[1].text, 'Idziemy tam teraz!');
    assert.equal(merged[2].startSec, 242.0);
    assert.equal(merged[2].endSec, 244.5);
  });

  it('estimates mono PCM16 WAV byte size accurately', () => {
    assert.equal(estimateMonoWavBytes(240, 16000), 240 * 16000 * 2 + 44);
  });
});

describe('seriesGlossary & cooldown formatting', () => {
  it('resolves series key and provides starter glossaries for requested series', () => {
    assert.equal(resolveGlossaryKey({ id: 'p1', seriesId: 'paws-of-purity' }), 'paws-of-purity');
    assert.equal(resolveGlossaryKey({ id: 'p1' }), 'project:p1');
    assert.ok(getDefaultGlossary('paws-of-purity').length >= 1);
    assert.ok(getDefaultGlossary('calling-all-villains').some((e) => e.source === 'Calling All Villains'));
    assert.ok(getDefaultGlossary('gameoverse').some((e) => e.source === 'Farcade'));
  });

  it('round-trips glossary entries text and builds bounded prompt block', () => {
    const parsed = parseGlossaryText(`
      # Komentarz
      Clean Slate = Czysta Karta | nazwa programu
      Overseer -> Nadzorca
      clean slate = duplikat
      niepoprawna linia
    `);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].source, 'Clean Slate');
    assert.equal(parsed[0].target, 'Czysta Karta');
    assert.equal(parsed[0].note, 'nazwa programu');
    assert.equal(parsed[1].source, 'Overseer');

    const text = stringifyGlossaryEntries(parsed);
    assert.match(text, /Clean Slate = Czysta Karta \| nazwa programu/);

    const prompt = formatGlossaryForPrompt(parsed, 120);
    assert.match(prompt, /"Clean Slate" -> "Czysta Karta"/);
    assert.ok(prompt.length <= 120);
  });

  it('formats live cooldown remaining cleanly', () => {
    const now = Date.UTC(2026, 11, 21, 12, 0, 0);
    assert.equal(formatCooldownRemaining(null, now), null);
    assert.equal(formatCooldownRemaining(new Date(now - 1000).toISOString(), now), null);
    assert.equal(formatCooldownRemaining(new Date(now + 42_000).toISOString(), now), '42s');
    assert.equal(formatCooldownRemaining(new Date(now + 125_000).toISOString(), now), '2m 5s');
  });
});

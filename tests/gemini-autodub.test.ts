import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildGeminiFallbackModels,
  bytesToBase64,
  encodePcm16MonoWav,
  extractJsonObject,
  isGeminiOverloadedStatus,
  normalizeGeminiAutoDubPayload,
  parseGeminiTimestamp,
} from '../src/lib/geminiAutoDub.ts';

describe('geminiAutoDub pure helpers', () => {
  it('encodes mono PCM16 WAV with valid RIFF/WAVE headers and sample clamping', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1.5, -1.5]);
    const wav = encodePcm16MonoWav(samples, 16000);
    assert.equal(wav.byteLength, 44 + samples.length * 2);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.subarray(start, start + len));
    assert.equal(ascii(0, 4), 'RIFF');
    assert.equal(ascii(8, 4), 'WAVE');
    assert.equal(ascii(12, 4), 'fmt ');
    assert.equal(ascii(36, 4), 'data');

    const dv = new DataView(wav.buffer);
    assert.equal(dv.getUint16(20, true), 1); // PCM
    assert.equal(dv.getUint16(22, true), 1); // mono
    assert.equal(dv.getUint32(24, true), 16000);
    assert.equal(dv.getInt16(44 + 6, true), 0x7fff); // clamped +1.5
    assert.equal(dv.getInt16(44 + 8, true), -0x8000); // clamped -1.5

    const b64 = bytesToBase64(new Uint8Array([72, 101, 108, 108, 111]));
    assert.equal(b64, 'SGVsbG8=');
  });

  it('parses flexible timestamps and fenced JSON responses', () => {
    assert.equal(parseGeminiTimestamp(12.5), 12.5);
    assert.equal(parseGeminiTimestamp('12,25'), 12.25);
    assert.equal(parseGeminiTimestamp('01:05.5'), 65.5);
    assert.equal(parseGeminiTimestamp('00:02:03.250'), 123.25);
    assert.equal(parseGeminiTimestamp('invalid'), null);

    const fenced = '```json\n{"sourceLang":"en","cues":[{"startSec":0,"endSec":2,"text":"Cześć"}]}\n```';
    const obj = extractJsonObject(fenced);
    assert.equal(obj.sourceLang, 'en');
    assert.ok(Array.isArray(obj.cues));
  });

  it('normalizes Gemini payload, remaps speakers densely, resolves overlaps, and keeps originals', () => {
    const raw = {
      sourceLang: 'english',
      speakers: [
        { index: 2, label: 'Charlie' },
        { index: 5, label: 'Alastor' },
      ],
      cues: [
        {
          startSec: '00:01.0',
          endSec: '00:03.2',
          speakerIndex: 2,
          text: 'Cześć, witaj w hotelu!',
          textAlt: 'Hey, welcome to the hotel!',
        },
        {
          startSec: 2.9,
          endSec: 5.0,
          speakerIndex: 5,
          text: 'Z przyjemnością pomogę!',
          textAlt: 'Happy to be of service!',
        },
      ],
    };

    const res = normalizeGeminiAutoDubPayload(raw, {
      autoTranslate: true,
      adaptLength: true,
      keepOriginalAlt: true,
      maxDurationSec: 10,
    });

    assert.equal(res.sourceLang, 'en');
    assert.equal(res.speakers.length, 2);
    assert.equal(res.speakers[0].label, 'Charlie');
    assert.equal(res.speakers[0].speakerIndex, 0);
    assert.equal(res.speakers[1].label, 'Alastor');
    assert.equal(res.speakers[1].speakerIndex, 1);

    assert.equal(res.cues.length, 2);
    assert.equal(res.cues[0].speakerIndex, 0);
    assert.equal(res.cues[1].speakerIndex, 1);
    assert.ok(res.cues[1].start >= res.cues[0].end, 'expected overlap resolved');
    assert.equal(res.cues[0].textAlt, 'Hey, welcome to the hotel!');
    assert.equal(res.cues[1].textAlt, 'Happy to be of service!');
  });

  it('builds deduplicated Gemini fallback model chains and detects transient overload statuses', () => {
    const chain = buildGeminiFallbackModels('gemini-4-hydrogen', 4);
    assert.equal(chain[0], 'gemini-4-hydrogen');
    assert.equal(new Set(chain).size, chain.length);
    assert.equal(chain.length, 4);
    assert.ok(chain.includes('gemini-3.5-flash-lite'));
    assert.ok(chain.includes('gemini-3-flash-preview'));

    const defaultChain = buildGeminiFallbackModels('gemini-3.5-flash-lite', 3);
    assert.equal(defaultChain[0], 'gemini-3.5-flash-lite');
    assert.equal(defaultChain[1], 'gemini-3-flash-preview');

    assert.equal(isGeminiOverloadedStatus(503), true);
    assert.equal(isGeminiOverloadedStatus(502), true);
    assert.equal(isGeminiOverloadedStatus(504), true);
    assert.equal(isGeminiOverloadedStatus(401), false);
    assert.equal(isGeminiOverloadedStatus(429), false);
    assert.equal(isGeminiOverloadedStatus(400), false);
  });
});

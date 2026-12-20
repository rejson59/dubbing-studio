import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  adaptPolishForDubbing,
  cleanSubtitleArtifacts,
  detectTextLanguage,
  pickTranslationModel,
  resolveOverlappingDubbingCues,
} from '../src/lib/dubbingAdapter.ts';
import { detectEmbeddedSubtitles } from '../src/lib/embeddedSubtitles.ts';
import {
  assignSpeakersByVoice,
  detectSpeechSegmentsVad,
  estimateSegmentPitchHz,
} from '../src/lib/speakerDiarization.ts';

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const totalPayload = payloads.reduce((s, p) => s + p.byteLength, 0);
  const out = new Uint8Array(8 + totalPayload);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.byteLength, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  let off = 8;
  for (const p of payloads) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function u32(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val, false);
  return b;
}

function packLang(code3: string): Uint8Array {
  const val =
    ((code3.charCodeAt(0) - 0x60) << 10) |
    ((code3.charCodeAt(1) - 0x60) << 5) |
    (code3.charCodeAt(2) - 0x60);
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, val, false);
  return b;
}

function encodeTx3gSample(text: string): Uint8Array {
  const enc = new TextEncoder().encode(text);
  const out = new Uint8Array(2 + enc.byteLength);
  new DataView(out.buffer).setUint16(0, enc.byteLength, false);
  out.set(enc, 2);
  return out;
}

function buildSyntheticMp4WithSubtitles(lines: Array<{ text: string; durMs: number }>, lang3 = 'eng'): Blob {
  const ftyp = box('ftyp', new TextEncoder().encode('isom\x00\x00\x02\x00isom'));
  const samples = lines.map((l) => encodeTx3gSample(l.text));
  const mdatPayloadLen = samples.reduce((s, x) => s + x.byteLength, 0);
  const mdat = new Uint8Array(8 + mdatPayloadLen);
  new DataView(mdat.buffer).setUint32(0, mdat.byteLength, false);
  mdat.set(new TextEncoder().encode('mdat'), 4);

  const offsets: number[] = [];
  let cursor = ftyp.byteLength + 8;
  let rel = 8;
  for (const s of samples) {
    offsets.push(cursor);
    mdat.set(s, rel);
    rel += s.byteLength;
    cursor += s.byteLength;
  }

  // mdhd version 0: 1B version + 3B flags + 4B creation + 4B mod + 4B timescale + 4B duration + 2B lang + 2B predef
  const mdhdPayload = new Uint8Array(24);
  mdhdPayload.set(u32(1000), 12);
  mdhdPayload.set(u32(lines.reduce((s, l) => s + l.durMs, 0)), 16);
  mdhdPayload.set(packLang(lang3), 20);
  const mdhd = box('mdhd', mdhdPayload);

  // hdlr: 4B ver/flags + 4B predef + 4B handler_type ('sbtl') + 12B reserved + name
  const hdlrPayload = new Uint8Array(25);
  hdlrPayload.set(new TextEncoder().encode('sbtl'), 8);
  const hdlr = box('hdlr', hdlrPayload);

  // stsd: 4B ver/flags + 4B count(1) + tx3g sample entry
  const stsd = box('stsd', u32(0), u32(1), box('tx3g', new Uint8Array(16)));
  const stts = box('stts', u32(0), u32(lines.length), ...lines.flatMap((l) => [u32(1), u32(l.durMs)]));
  const stsc = box('stsc', u32(0), u32(1), u32(1), u32(1), u32(1));
  const stsz = box('stsz', u32(0), u32(0), u32(samples.length), ...samples.map((s) => u32(s.byteLength)));
  const stco = box('stco', u32(0), u32(offsets.length), ...offsets.map((o) => u32(o)));

  const stbl = box('stbl', stsd, stts, stsc, stsz, stco);
  const minf = box('minf', stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  const trak = box('trak', mdia);
  const moov = box('moov', trak);

  return new Blob([ftyp, mdat, moov], { type: 'video/mp4' });
}

function makeSine(freqHz: number, durSec: number, sr = 16000, amp = 0.5): Float32Array {
  const n = Math.floor(durSec * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sr);
  }
  return out;
}

describe('dubbingAdapter', () => {
  it('cleans subtitle tags and detects languages', () => {
    assert.equal(cleanSubtitleArtifacts('<i>[music]</i> - Hello ,   world ! ♪'), 'Hello, world!');
    assert.equal(detectTextLanguage('Cześć, jak się masz? To świetny dzień!'), 'pl');
    assert.equal(detectTextLanguage('What is the plan with this project?'), 'en');
    assert.equal(detectTextLanguage('Das ist nicht mein Problem und ich gehe.'), 'de');
    assert.equal(detectTextLanguage('Привіт, як справи?'), 'uk');
    assert.equal(detectTextLanguage('こんにちは世界'), 'ja');
  });

  it('selects verified public NLLB-200 or M2M-100 models for PL and null for PL source', () => {
    assert.equal(pickTranslationModel('pl'), null);
    assert.equal(pickTranslationModel('en')?.id, 'Xenova/nllb-200-distilled-600M');
    assert.equal(pickTranslationModel('en')?.srcLang, 'eng_Latn');
    assert.equal(pickTranslationModel('en')?.tgtLang, 'pol_Latn');
    assert.equal(pickTranslationModel('de', 'nllb')?.srcLang, 'deu_Latn');
    assert.equal(pickTranslationModel('ja')?.srcLang, 'jpn_Jpan');
    assert.equal(pickTranslationModel('en', 'm2m100')?.id, 'Xenova/m2m100_418M');
    assert.equal(pickTranslationModel('en', 'm2m100')?.srcLang, 'en');
    assert.equal(pickTranslationModel('en', 'm2m100')?.tgtLang, 'pl');
  });

  it('shortens verbose Polish dubbing lines when CPS exceeds 21 and resolves overlaps', () => {
    const res = adaptPolishForDubbing('W tym momencie tak naprawdę nie mam pojęcia dlatego że to dziwne', 2.0, 21);
    assert.ok(res.shortened);
    assert.ok(res.adaptedCps < res.originalCps);

    const fixed = resolveOverlappingDubbingCues([
      { start: 0, end: 2.5, text: 'A' },
      { start: 1.8, end: 3.0, text: 'B' },
    ]);
    assert.ok(fixed[0].end <= fixed[1].start);
  });
});

describe('embeddedSubtitles', () => {
  it('extracts tx3g subtitles and language from a real binary MP4 container', async () => {
    const mp4 = buildSyntheticMp4WithSubtitles(
      [
        { text: 'Hello everyone!', durMs: 1800 },
        { text: 'Watch out for the pigeon.', durMs: 2200 },
      ],
      'eng'
    );
    const res = await detectEmbeddedSubtitles(mp4, 'sample.mp4');
    assert.equal(res.container, 'mp4');
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].language, 'en');
    assert.equal(res.tracks[0].codec, 'tx3g');
    assert.equal(res.cues.length, 2);
    assert.equal(res.cues[0].text, 'Hello everyone!');
    assert.equal(res.cues[0].start, 0);
    assert.equal(res.cues[0].end, 1.8);
    assert.equal(res.cues[1].text, 'Watch out for the pigeon.');
    assert.equal(res.cues[1].start, 1.8);
    assert.equal(res.cues[1].end, 4.0);
  });

  it('detects subtitle codec signature inside an EBML MKV header', async () => {
    const ebmlHeader = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00]);
    const payload = new TextEncoder().encode('...S_TEXT/UTF8...');
    const mkv = new Blob([ebmlHeader, payload], { type: 'video/x-matroska' });
    const res = await detectEmbeddedSubtitles(mkv, 'movie.mkv');
    assert.equal(res.container, 'mkv');
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].codec, 'S_TEXT/UTF8');
    assert.equal(res.cues.length, 0);
  });
});

describe('speakerDiarization', () => {
  it('estimates pitch, detects speech segments with VAD, and clusters 2 distinct voices', () => {
    const sr = 16000;
    const low = makeSine(125, 1.2, sr);
    const sil = new Float32Array(Math.floor(0.8 * sr));
    const high = makeSine(270, 1.2, sr);

    const lowPitch = estimateSegmentPitchHz(low, sr);
    const highPitch = estimateSegmentPitchHz(high, sr);
    assert.ok(lowPitch && Math.abs(lowPitch - 125) < 10, `expected ~125 Hz, got ${lowPitch}`);
    assert.ok(highPitch && Math.abs(highPitch - 270) < 15, `expected ~270 Hz, got ${highPitch}`);

    const track = new Float32Array(low.length + sil.length + high.length);
    track.set(low, 0);
    track.set(high, low.length + sil.length);

    const vad = detectSpeechSegmentsVad(track, sr);
    assert.equal(vad.length, 2);

    const diarized = assignSpeakersByVoice(
      track,
      sr,
      [
        { start: vad[0].start, end: vad[0].end, text: 'Low voice line' },
        { start: vad[1].start, end: vad[1].end, text: 'High voice line' },
      ],
      'auto'
    );
    assert.equal(diarized.profiles.length, 2);
    assert.notEqual(diarized.segments[0].speakerIndex, diarized.segments[1].speakerIndex);
    assert.ok(diarized.profiles[0].avgPitchHz < diarized.profiles[1].avgPitchHz);
  });
});

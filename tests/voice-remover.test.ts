import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { replacedInterval, voicelessCurve } from '../src/lib/backgroundTrack.ts';
import { fromSpectrum, parseRemoverModel, removeVoice, SEGMENT, segmentStarts, spectrum, type Stereo } from '../src/lib/voiceRemover.ts';
import type { DubCue } from '../src/types/dubbing.ts';

const noise = (n: number, seed: number) => {
  let x = seed;
  return Float32Array.from({ length: n }, () => ((x = (x * 16807) % 2147483647) / 2147483647 - 0.5) * 0.8);
};
const worst = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe('removing the voice from a film', () => {
  it('gets the same sound back from its spectrum', () => {
    // Without the highest tones, which the network does not use.
    const smooth = (x: Float32Array) => x.map((v, i) => (v + (x[i - 1] ?? 0)) / 2);
    // The very edges are weak, as in the original network; joined segments fade there.
    const middle = (x: Float32Array) => x.subarray(2048, SEGMENT - 2048);
    const sound: Stereo = [smooth(noise(SEGMENT, 1)), smooth(noise(SEGMENT, 2))];
    const back = fromSpectrum(spectrum(sound)).map(middle);
    assert.ok(worst(middle(sound[0]), back[0]) < 1e-3, `left ${worst(middle(sound[0]), back[0])}`);
    assert.ok(worst(middle(sound[1]), back[1]) < 1e-3, `right ${worst(middle(sound[1]), back[1])}`);
  });

  it('covers the whole film with segments and joins them without a seam', async () => {
    const length = Math.round(SEGMENT * 2.4);
    const starts = segmentStarts(length);
    assert.equal(starts.at(-1)! + SEGMENT, length);
    const sound: Stereo = [noise(length, 3), noise(length, 4)];
    const half = async (s: Stereo) => s.map((ch) => ch.map((v) => v / 2)) as Stereo;
    const out = await removeVoice(sound, half);
    assert.ok(worst(out[0], sound[0].map((v) => v / 2)) < 1e-6);
    const short: Stereo = [noise(5000, 5), noise(5000, 6)];
    assert.equal((await removeVoice(short, half))[0].length, 5000);
  });

  it('leaves silence alone', async () => {
    const out = await removeVoice([new Float32Array(100), new Float32Array(100)], async () => assert.fail('asked the network'));
    assert.ok(out[0].every((v) => v === 0));
  });

  it('reads the published model', () => {
    const file = gunzipSync(readFileSync(new URL('../public/voice-remover.bin', import.meta.url)));
    const { graph, weights } = parseRemoverModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
    assert.equal(weights.length, 107228160);
    assert.ok(graph.length > 1_000_000);
  });

  it('replaces the whole original line, also under a longer dub', () => {
    const cue = { startSec: 2, durationSec: 1 } as DubCue;
    const span = replacedInterval(cue, 2, 2);
    assert.deepEqual([span.start, span.end], [1.85, 4.15]);
    const curve = voicelessCurve(5000, 1000, [span]);
    assert.deepEqual([curve[1800], curve[2000], curve[3900], curve[4200]], [0, 1, 1, 0]);
    assert.ok(curve[1880] > 0 && curve[1880] < 1);
  });
});

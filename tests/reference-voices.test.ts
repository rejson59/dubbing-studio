import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { measureIntegratedLufs } from '../src/lib/loudness.ts';
import { checkClips, joinVoiceClips, levelVoice, VOICE_LUFS } from '../src/lib/referenceVoices.ts';
import { findLeadVoice, withoutVoices, type VoiceWindow } from '../src/lib/voiceEmbedding.ts';

const print = (angle: number) => Float32Array.from({ length: 256 }, (_, i) => (i === 0 ? Math.cos(angle) : i === 1 ? Math.sin(angle) : 0));
const tone = (seconds: number, gain: number, hz = 180) =>
  Float32Array.from({ length: seconds * 16000 }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / 16000) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * i) / 16000)));

describe('original voice samples', () => {
  it('rejects a line that belongs to somebody else', () => {
    const clip = (key: string, ...angles: number[]) => ({ key, windows: angles.map(print) });
    const { checks } = checkClips([
      clip('mal', 0, 0.1),
      clip('mal', 0.05),
      clip('mal', 1.2, 1.25), // Howl under Mal's name
      clip('howl', 1.2),
      clip('howl', 1.3, 1.25),
      clip('howl'),
    ]);
    assert.deepEqual(checks.map((c) => c.ok), [true, true, false, true, true, false]);
    assert.equal(checks[2].other?.key, 'howl');
  });

  it('rejects a line that another character finishes', () => {
    const clip = (key: string, ...angles: number[]) => ({ key, windows: angles.map(print) });
    const { checks } = checkClips([clip('sox', 0, 0, 0), clip('sox', 0, 0, 0, 1), clip('ivy', 1), clip('ivy', 1, 1)]);
    assert.deepEqual(checks.map((c) => c.ok), [true, false, true, true]);
    assert.ok(checks[1].own > 0.9, 'the average alone would let it through');
  });

  it('does not take the voice of a known character as the lead of a clip', () => {
    const windows: VoiceWindow[] = [1.2, 1.21, 1.22, 1.23, 1.24, 0, 0.01, 0.02].map((a, i) => ({ startSec: i, endSec: i + 1.6, embedding: print(a) }));
    assert.equal(findLeadVoice(windows)!.windows[0].startSec < 5, true);
    assert.equal(findLeadVoice(withoutVoices(windows, [print(1.22)]))!.windows[0].startSec >= 5, true);
  });

  it('gives quiet and loud lines the same level without clipping', () => {
    const quiet = levelVoice(tone(3, 0.01));
    const loud = levelVoice(tone(3, 0.9));
    for (const v of [quiet, loud]) assert.ok(Math.abs(measureIntegratedLufs(v, 16000) - VOICE_LUFS) < 0.6);
    const joined = joinVoiceClips([tone(3, 0.02), tone(3, 0.8), tone(40, 0.5)]);
    assert.ok(joined.length < 7 * 16000, 'the 40 s line does not fit');
    const part = (from: number) => measureIntegratedLufs(joined.slice(from * 16000, (from + 2) * 16000), 16000);
    assert.ok(Math.abs(part(0.5) - part(3.6)) < 1);
    assert.ok(joined.every((x) => Math.abs(x) < 0.96));
  });

  it('one loud click does not keep the voice quiet', () => {
    const voice = tone(4, 0.02);
    voice[20000] = 1;
    assert.ok(Math.abs(measureIntegratedLufs(levelVoice(voice), 16000) - VOICE_LUFS) < 1.5);
  });
});

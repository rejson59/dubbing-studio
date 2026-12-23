import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupPeople } from '../src/lib/castingTools.ts';
import { joinSpans } from '../src/lib/leadSpans.ts';
import { matchMeetClip, meetClipOfProject } from '../src/lib/meetClips.ts';
import { cosine, embedVoice, findLeadVoice, parseVoiceModel, VOICE_RATE, type VoiceWindow } from '../src/lib/voiceEmbedding.ts';
import { extractVoiceFeatures } from '../src/lib/voiceMatcher.ts';
import type { VoiceSampleRecord } from '../src/types/dubbing.ts';

const unit = (angle: number) => Float32Array.from({ length: 256 }, (_, i) => (i === 0 ? Math.cos(angle) : i === 1 ? Math.sin(angle) : 0));

describe('voice model', () => {
  it('reads the weights and tells a low tone from a high one', () => {
    const file = readFileSync(new URL('../public/voice-model.bin', import.meta.url));
    const model = parseVoiceModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
    const tone = (hz: number, gain: number) =>
      Float32Array.from({ length: VOICE_RATE * 2 }, (_, i) => {
        let sum = 0;
        for (let h = 1; h < 12; h++) sum += Math.sin((2 * Math.PI * hz * h * i) / VOICE_RATE) / h;
        return sum * gain;
      });
    const low = embedVoice(model, tone(100, 0.2));
    assert.equal(low.length, 256);
    assert.ok(Math.abs(cosine(low, low) - 1) < 1e-6);
    assert.ok(cosine(low, embedVoice(model, tone(100, 0.1))) > cosine(low, embedVoice(model, tone(280, 0.2))));
    assert.throws(() => parseVoiceModel(new ArrayBuffer(100)));
  });
});

describe('original voice from a clip', () => {
  const windows = (angles: number[]): VoiceWindow[] =>
    angles.map((a, i) => ({ startSec: i * 0.8, endSec: i * 0.8 + 1.6, embedding: unit(a) }));

  it('picks the voice heard the most and skips the others', () => {
    const lead = findLeadVoice(windows([1.5, 0, 0.1, 0.05, 1.5, 1.4, 0, 0.1]))!;
    assert.deepEqual(lead.windows.map((w) => Math.round(w.startSec / 0.8)).sort(), [1, 2, 3, 6, 7]);
    assert.ok(cosine(lead.embedding, unit(0.05)) > 0.99);
    assert.equal(findLeadVoice(windows([0, 1.5])), null);
  });

  it('joins overlapping parts in the order of the clip, up to the limit', () => {
    const samples = new Float32Array(1000).fill(1);
    assert.equal(joinSpans(samples, 100, [[4, 6], [1, 3], [2, 4]], 60).length, 500);
    assert.equal(joinSpans(samples, 100, [[4, 6], [0, 2], [7, 9]], 4).length, 400);
    assert.equal(joinSpans(samples, 100, [[9, 12]], 60).length, 100);
  });

  it('knows which character a "Meet" clip belongs to', () => {
    assert.equal(matchMeetClip('Meet Mal.mp4')?.characterKey, 'malachi');
    assert.equal(matchMeetClip('Meet Howl.mp4')?.characterKey, 'mr-howl');
    assert.equal(meetClipOfProject({ episodeCode: 'MEET-SOX', video: {} })?.characterKey, 'sox');
    assert.equal(meetClipOfProject({ episodeCode: 'S01E01', video: { fileName: 'pilot.mp4' } }), null);
  });
});

describe('casting people', () => {
  it('joins the samples of one person', () => {
    const features = extractVoiceFeatures(new Float32Array(16000), 16000);
    const sample = (id: string, subjectName: string, durationSec: number, angle?: number): VoiceSampleRecord => ({
      id, subjectName, durationSec, kind: 'collaborator', waveform: [], uploadedBy: '', createdAt: 0, audioId: id,
      features: { ...features, ...(angle === undefined ? {} : { voiceprint: Array.from(unit(angle)) }) },
    });
    const people = groupPeople([sample('a', 'Nusky', 3, 0), sample('b', ' nusky ', 9, 0.2), sample('c', 'Nusky', 20), sample('d', 'Ola', 5)]);
    assert.equal(people.length, 2);
    assert.equal(people[0].audioId, 'b');
    assert.equal(people[0].durationSec, 12);
    assert.ok(cosine(people[0].features.voiceprint!, unit(0.1)) > 0.999);
    assert.equal(people[1].features.voiceprint, undefined);
  });
});

import type { VoiceFeatures } from '../types/dubbing';
import { decodeMediaBlobToMono16k } from './castingRefExtractor';
import { encodePcm16MonoWav } from './geminiAutoDub';
import { joinSpans } from './leadSpans';
import { VOICE_RATE } from './voiceEmbedding';
import { computeBarsFromMono, extractVoiceFeatures } from './voiceMatcher';
import type { VoiceJob, VoiceReply, VoiceResult } from './voiceWorker';

type Progress = (share: number) => void;

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (r: VoiceResult | null) => void; reject: (e: Error) => void; onProgress?: Progress }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./voiceWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
    const job = waiting.get(data.id);
    if (!job) return;
    if ('progress' in data) {
      job.onProgress?.(data.progress);
      return;
    }
    waiting.delete(data.id);
    if ('error' in data) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  worker.onerror = () => {
    for (const job of waiting.values()) job.reject(new Error('Pomiar głosu przerwał się. Spróbuj ponownie.'));
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function run(task: VoiceJob['task'], samples: Float32Array, onProgress?: Progress): Promise<VoiceResult | null> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject, onProgress });
    const job: VoiceJob = { id, task, samples, modelUrl: new URL('voice-model.bin', document.baseURI).href };
    getWorker().postMessage(job);
  });
}

export interface MeasuredVoice {
  features: VoiceFeatures;
  waveform: number[];
  durationSec: number;
}

/** Measures a recording of one person. Expects mono audio at 16 kHz. */
export async function measureMono(mono: Float32Array, onProgress?: Progress): Promise<MeasuredVoice> {
  const result = await run('voice', mono, onProgress);
  return {
    features: { ...extractVoiceFeatures(mono, VOICE_RATE), voiceprint: result?.voiceprint },
    waveform: computeBarsFromMono(mono, 64),
    durationSec: Number((mono.length / VOICE_RATE).toFixed(2)),
  };
}

export async function measureBlob(blob: Blob, onProgress?: Progress): Promise<MeasuredVoice> {
  const { mono } = await decodeMediaBlobToMono16k(blob);
  if (mono.length < VOICE_RATE / 2) throw new Error('Próbka jest za krótka. Nagraj co najmniej kilka sekund mowy.');
  return measureMono(mono, onProgress);
}

/** Longer clips are measured from their first minutes only. */
const MAX_CLIP_SEC = 300;

/** Cuts the most heard voice out of a clip about one character. */
export async function cutLeadVoice(blob: Blob, onProgress?: Progress): Promise<(MeasuredVoice & { wav: Blob }) | null> {
  const { mono } = await decodeMediaBlobToMono16k(blob);
  const clip = mono.subarray(0, MAX_CLIP_SEC * VOICE_RATE);
  const lead = await run('lead', clip.slice(), onProgress);
  if (!lead) return null;
  const voice = joinSpans(clip, VOICE_RATE, lead.spans, 30);
  return {
    features: { ...extractVoiceFeatures(voice, VOICE_RATE), voiceprint: lead.voiceprint },
    waveform: computeBarsFromMono(voice, 64),
    durationSec: Number((voice.length / VOICE_RATE).toFixed(2)),
    wav: toWav(voice),
  };
}

export function toWav(mono: Float32Array): Blob {
  return new Blob([encodePcm16MonoWav(mono, VOICE_RATE).buffer as ArrayBuffer], { type: 'audio/wav' });
}

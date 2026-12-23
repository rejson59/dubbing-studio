import type { VoiceFeatures } from '../types/dubbing';
import { decodeMediaBlobToMono16k, type CleanCueSelection } from './castingRefExtractor';
import { encodePcm16MonoWav } from './geminiAutoDub';
import { joinSpans } from './leadSpans';
import { checkClips, joinVoiceClips, levelVoice } from './referenceVoices';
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

function run(task: VoiceJob['task'], samples: Float32Array, onProgress?: Progress, extra: Pick<VoiceJob, 'lines' | 'others'> = {}): Promise<VoiceResult | null> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject, onProgress });
    const job: VoiceJob = { ...extra, id, task, samples, modelUrl: new URL('voice-model.bin', document.baseURI).href };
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

export type CutVoice = MeasuredVoice & { wav: Blob };

/** Less voice than this says too little about a person. */
const MIN_VOICE_SEC = 3;

/** Cuts the most heard voice out of a clip about one character. `others`: voiceprints of characters we already know. */
export async function cutLeadVoice(blob: Blob, onProgress?: Progress, others: number[][] = []): Promise<CutVoice | null> {
  const { mono } = await decodeMediaBlobToMono16k(blob);
  const clip = mono.subarray(0, MAX_CLIP_SEC * VOICE_RATE);
  const lead = await run('lead', clip.slice(), onProgress, { others });
  if (!lead) return null;
  const voice = levelVoice(joinSpans(clip, VOICE_RATE, lead.spans, 30));
  const features = { ...extractVoiceFeatures(voice, VOICE_RATE), voiceprint: lead.voiceprint };
  if (features.voicedDurationSec < MIN_VOICE_SEC) return null;
  return { features, waveform: computeBarsFromMono(voice, 64), durationSec: Number((voice.length / VOICE_RATE).toFixed(2)), wav: toWav(voice) };
}

export interface ScriptVoice extends CutVoice {
  characterKey: string;
  characterName: string;
  usedLines: number;
}

/**
 * Cuts the original voice of every character that speaks in the script.
 * Each line is compared with the others first, so a line of somebody else does not get into the sample.
 */
export async function cutScriptVoices(
  blob: Blob,
  selections: readonly CleanCueSelection[],
  known: Readonly<Record<string, number[]>> = {},
  onProgress?: Progress
): Promise<ScriptVoice[]> {
  const { mono } = await decodeMediaBlobToMono16k(blob);
  const lines = selections.flatMap((s) => s.cues.map((c) => ({ key: s.characterKey, from: c.startSec, to: c.startSec + c.durationSec })));
  const usable = lines.filter((l) => l.to * VOICE_RATE <= mono.length);
  const measured = await run('lines', mono, onProgress, { lines: usable.map((l) => [l.from, l.to]) });
  const { checks } = checkClips(usable.map((l, i) => ({ key: l.key, windows: measured?.lines?.[i] ?? [] })), known);
  const out: ScriptVoice[] = [];
  for (const { characterKey, characterName } of selections) {
    const good = usable
      .map((line, i) => ({ line, check: checks[i] }))
      .filter(({ line, check }) => line.key === characterKey && check.ok)
      .sort((a, b) => b.check.own - a.check.own);
    const voice = joinVoiceClips(good.map(({ line }) => mono.slice(Math.round(line.from * VOICE_RATE), Math.round(line.to * VOICE_RATE))));
    if (voice.length < MIN_VOICE_SEC * VOICE_RATE) continue;
    const result = await measureMono(voice);
    if (result.features.voicedDurationSec < MIN_VOICE_SEC / 2) continue;
    out.push({ ...result, wav: toWav(voice), characterKey, characterName, usedLines: good.length });
  }
  return out;
}

export function toWav(mono: Float32Array): Blob {
  return new Blob([encodePcm16MonoWav(mono, VOICE_RATE).buffer as ArrayBuffer], { type: 'audio/wav' });
}

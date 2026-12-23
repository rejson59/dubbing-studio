import { averageEmbedding, dropSilence, embedWindows, findLeadVoice, parseVoiceModel, VOICE_RATE, withoutVoices, type VoiceModel } from './voiceEmbedding.ts';

/** `lines`: only these parts, each measured separately. `others`: voiceprints of people who are not the lead. */
export type VoiceJob = {
  id: number;
  task: 'voice' | 'lead' | 'lines';
  modelUrl: string;
  samples: Float32Array;
  lines?: Array<[number, number]>;
  others?: number[][];
};
/** `spans`: where the lead voice speaks, in seconds, most typical first. `lines`: voiceprints of each asked part. */
export type VoiceResult = { voiceprint: number[]; spans: Array<[number, number]>; lines?: number[][][] };
export type VoiceReply = { id: number } & ({ progress: number } | { result: VoiceResult | null } | { error: string });

let model: Promise<VoiceModel> | null = null;

function loadModel(url: string): Promise<VoiceModel> {
  model ??= fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error('Nie udało się pobrać modelu głosu. Sprawdź internet i spróbuj ponownie.');
      return res.arrayBuffer();
    })
    .then(parseVoiceModel)
    .catch((e) => {
      model = null;
      throw e;
    });
  return model;
}

const round = (v: Float32Array) => Array.from(v, (x) => Number(x.toFixed(4)));

self.onmessage = async ({ data }: MessageEvent<VoiceJob>) => {
  const reply = (body: { progress: number } | { result: VoiceResult | null } | { error: string }) =>
    self.postMessage({ id: data.id, ...body } as VoiceReply);
  try {
    const loaded = await loadModel(data.modelUrl);
    const onProgress = (done: number, total: number) => reply({ progress: done / total });
    if (data.task === 'voice') {
      const windows = embedWindows(loaded, dropSilence(data.samples), { onProgress });
      reply({ result: { voiceprint: round(averageEmbedding(windows.map((w) => w.embedding))), spans: [] } });
      return;
    }
    if (data.task === 'lines') {
      const spans = data.lines ?? [];
      const lines = spans.map(([from, to], i) => {
        const part = data.samples.subarray(Math.round(from * VOICE_RATE), Math.round(to * VOICE_RATE));
        const windows = embedWindows(loaded, part).map((w) => round(w.embedding));
        onProgress(i + 1, spans.length);
        return windows;
      });
      reply({ result: { voiceprint: [], spans: [], lines } });
      return;
    }
    const windows = embedWindows(loaded, data.samples, { skipQuiet: true, onProgress });
    const lead = findLeadVoice(withoutVoices(windows, data.others ?? []));
    // Only the middle of each window: its edges may already hold someone else.
    const spans = lead?.windows.map((w): [number, number] => [w.startSec + 0.4, w.endSec - 0.4]) ?? [];
    reply({ result: lead && { voiceprint: round(lead.embedding), spans } });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : 'Nie udało się zmierzyć głosu.' });
  }
};

import { averageEmbedding, dropSilence, embedWindows, findLeadVoice, parseVoiceModel, type VoiceModel } from './voiceEmbedding.ts';

export type VoiceJob = { id: number; task: 'voice' | 'lead'; modelUrl: string; samples: Float32Array };
/** `spans`: where the lead voice speaks, in seconds, most typical first. */
export type VoiceResult = { voiceprint: number[]; spans: Array<[number, number]> };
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
    const lead = findLeadVoice(embedWindows(loaded, data.samples, { skipQuiet: true, onProgress }));
    // Only the middle of each window: its edges may already hold someone else.
    const spans = lead?.windows.map((w): [number, number] => [w.startSec + 0.4, w.endSec - 0.4]) ?? [];
    reply({ result: lead && { voiceprint: round(lead.embedding), spans } });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : 'Nie udało się zmierzyć głosu.' });
  }
};

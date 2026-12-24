import * as ort from 'onnxruntime-web/wasm';
import { FRAMES, fromSpectrum, parseRemoverModel, removeVoice, SEGMENT, spectrum, type Stereo } from './voiceRemover.ts';

export type RemoverJob = { modelUrl: string; sound: Stereo };
export type RemoverReply = { progress: number } | { background: Stereo } | { error: string };

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = {
  wasm: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
  mjs: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', import.meta.url).href,
};

async function loadNetwork(url: string): Promise<ort.InferenceSession> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('Nie udało się pobrać modelu do usuwania głosu.');
  const { graph, weights } = parseRemoverModel(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'],
    externalData: [{ path: 'voice-remover.data', data: weights }],
    enableCpuMemArena: false,
    enableMemPattern: false,
  });
}

self.onmessage = async ({ data }: MessageEvent<RemoverJob>) => {
  const reply = (body: RemoverReply, transfer: Transferable[] = []) => self.postMessage(body, { transfer });
  try {
    const network = await loadNetwork(data.modelUrl);
    const background = await removeVoice(
      data.sound,
      async (segment) => {
        const mix = new Float32Array(2 * SEGMENT);
        mix.set(segment[0]);
        mix.set(segment[1], SEGMENT);
        const { time, freq } = await network.run({
          mix: new ort.Tensor('float32', mix, [1, 2, SEGMENT]),
          mag: new ort.Tensor('float32', spectrum(segment), [1, 4, 2048, FRAMES]),
        });
        const wave = time.data as Float32Array;
        return fromSpectrum(freq.data as Float32Array).map((ch, c) => ch.map((v, i) => v + wave[c * SEGMENT + i])) as Stereo;
      },
      (done, total) => reply({ progress: done / total })
    );
    reply({ background }, background.map((ch) => ch.buffer));
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : 'Nie udało się usunąć głosu z filmu.' });
  }
};

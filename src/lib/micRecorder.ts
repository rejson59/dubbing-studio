import { getAudioContext, getStudioMicConstraints, getStudioRecorderConfig, RAW_MIC_KEY } from './audioEngine';

export interface ActiveMicSession {
  stop: () => Promise<Blob>;
  cancel: () => void;
  /** `performance.now()` of the first recorded sound. */
  startedAt: () => number;
}

export async function startMicSession(
  onLevel?: (rms01: number) => void,
  deviceId?: string
): Promise<ActiveMicSession> {
  const rawMode = (() => {
    try {
      return localStorage.getItem(RAW_MIC_KEY) !== '0';
    } catch {
      return true;
    }
  })();

  const stream = await navigator.mediaDevices.getUserMedia(getStudioMicConstraints(rawMode, deviceId));
  const { mime, options } = getStudioRecorderConfig();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, options);
  } catch (e) {
    // Without this the microphone would stay on after an unsupported format.
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  let rafId = 0;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;

  if (onLevel) {
    try {
      const ctx = getAudioContext();
      sourceNode = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      sourceNode.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyser) return;
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / data.length);
        onLevel(Math.min(1, rms * 3.5));
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      /* metering optional */
    }
  }

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    try {
      sourceNode?.disconnect();
    } catch {
      /* ignore */
    }
    stream.getTracks().forEach((t) => t.stop());
    analyser = null;
    sourceNode = null;
  };

  let startedAt = performance.now();
  recorder.onstart = () => {
    startedAt = performance.now();
  };
  try {
    recorder.start(120);
  } catch (e) {
    cleanup();
    throw e;
  }

  return {
    startedAt: () => startedAt,
    stop: () =>
      new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          cleanup();
          const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
          resolve(blob);
        };
        recorder.onerror = (ev) => {
          cleanup();
          reject(new Error(`Błąd nagrywania mikrofonu: ${String(ev)}`));
        };
        if (recorder.state !== 'inactive') recorder.stop();
        else {
          cleanup();
          resolve(new Blob(chunks, { type: mime || 'audio/webm' }));
        }
      }),
    cancel: () => {
      try {
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        /* ignore */
      }
      cleanup();
    },
  };
}

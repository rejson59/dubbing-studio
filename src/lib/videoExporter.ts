import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { AspectRatio, DubbingProject, SubtitleStyle } from '../types/dubbing';
import { getAudioContext, mixProjectAudio } from './audioEngine';
import { loadMediaBlob } from './audioStore';
import { drawProceduralStage, drawSubtitleOverlay, findActiveCue } from './stageRenderer';
import { calcProjectTotalDuration } from './timecode';

export interface VideoExportOptions {
  resolution: '720p' | '1080p';
  fps: 24 | 30 | 60;
  aspectRatio: AspectRatio;
  fitMode?: 'contain' | 'cover';
  targetLufs?: number | null;
  burnSubtitles: boolean;
  subtitleStyle: SubtitleStyle;
  preferMp4: boolean;
  startSec?: number;
  endSec?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number, stage: string) => void;
}

export interface VideoExportResult {
  blob: Blob;
  ext: 'mp4' | 'webm';
  mimeType: string;
  engine: 'webcodecs-mp4' | 'mediarecorder-webm';
  durationSec: number;
}

function getDimensions(ratio: AspectRatio, resolution: '720p' | '1080p'): { width: number; height: number } {
  const short = resolution === '1080p' ? 1080 : 720;
  const long = resolution === '1080p' ? 1920 : 1280;
  return ratio === '9:16' ? { width: short, height: long } : { width: long, height: short };
}

function drawVideoFitted(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  w: number,
  h: number,
  fitMode: 'contain' | 'cover'
) {
  ctx.fillStyle = '#070405';
  ctx.fillRect(0, 0, w, h);
  const vw = video.videoWidth || w;
  const vh = video.videoHeight || h;
  const scale = fitMode === 'cover' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  if (Math.abs(video.currentTime - timeSec) < 0.01) return;
  await new Promise<void>((resolve) => {
    const t = window.setTimeout(() => resolve(), 600);
    video.onseeked = () => {
      window.clearTimeout(t);
      resolve();
    };
    video.currentTime = Math.max(0, Math.min(video.duration || timeSec, timeSec));
  });
}

async function supportsWebCodecsMp4(width: number, height: number, fps: number): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined' || typeof VideoFrame === 'undefined' || typeof AudioData === 'undefined') {
    return false;
  }
  try {
    const vc = await VideoEncoder.isConfigSupported({
      codec: 'avc1.4d0028',
      width,
      height,
      bitrate: 4_500_000,
      framerate: fps,
    });
    const ac = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 160_000,
    });
    return Boolean(vc.supported && ac.supported);
  } catch {
    return false;
  }
}

export async function exportDubbedVideo(
  project: DubbingProject,
  opts: VideoExportOptions
): Promise<VideoExportResult> {
  const { width, height } = getDimensions(opts.aspectRatio, opts.resolution);
  const startSec = Math.max(0, opts.startSec ?? 0);
  const rawEnd = opts.endSec ?? calcProjectTotalDuration(project);
  const endSec = Math.max(startSec + 0.5, rawEnd);
  const totalDur = endSec - startSec;
  const charMap = new Map(project.characters.map((c) => [c.id, c]));

  opts.onProgress?.(4, 'Miksowanie ścieżek audio i normalizacja LUFS…');
  const mix = await mixProjectAudio(project, { kind: 'master' }, 48000, { startSec, endSec }, opts.targetLufs);
  if (opts.signal?.aborted) throw new Error('Anulowano eksport.');

  // Optional uploaded source video element
  let videoEl: HTMLVideoElement | null = null;
  let videoUrl: string | null = null;
  if (project.video.videoId) {
    const blob = await loadMediaBlob(project.video.videoId);
    if (blob) {
      videoUrl = URL.createObjectURL(blob);
      videoEl = document.createElement('video');
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.src = videoUrl;
      await new Promise<void>((resolve) => {
        videoEl!.onloadeddata = () => resolve();
        videoEl!.onerror = () => resolve();
      });
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const fitMode = opts.fitMode ?? project.video.fitMode ?? 'contain';

  const renderAt = async (globalTime: number) => {
    const activeCue = findActiveCue(project.cues, globalTime);
    const activeChar = activeCue ? charMap.get(activeCue.characterId) : undefined;
    if (videoEl && videoEl.readyState >= 2) {
      await seekVideo(videoEl, globalTime);
      drawVideoFitted(ctx, videoEl, width, height, fitMode);
    } else {
      drawProceduralStage(ctx, width, height, globalTime, project, activeCue, activeChar);
    }
    if (opts.burnSubtitles) {
      drawSubtitleOverlay(ctx, width, height, activeCue, activeChar, opts.subtitleStyle, project.showSpeakerInSubs);
    }
  };

  try {
    const canMp4 = opts.preferMp4 && (await supportsWebCodecsMp4(width, height, opts.fps));
    if (canMp4) {
      opts.onProgress?.(12, 'Kodowanie MP4 (WebCodecs H.264 + AAC)…');
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height },
        audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 },
        fastStart: 'in-memory',
      });

      const vEnc = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => console.error('VideoEncoder error', e),
      });
      vEnc.configure({
        codec: 'avc1.4d0028',
        width,
        height,
        bitrate: opts.resolution === '1080p' ? 6_000_000 : 3_800_000,
        framerate: opts.fps,
      });

      const aEnc = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => console.error('AudioEncoder error', e),
      });
      aEnc.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160_000 });

      // Feed audio in 1024-sample AAC frames
      const buf = mix.buffer;
      const L = buf.getChannelData(0);
      const R = buf.numberOfChannels >= 2 ? buf.getChannelData(1) : L;
      const chunkLen = 1024;
      for (let off = 0; off < L.length; off += chunkLen) {
        if (opts.signal?.aborted) throw new Error('Anulowano eksport.');
        const count = Math.min(chunkLen, L.length - off);
        const planar = new Float32Array(count * 2);
        planar.set(L.subarray(off, off + count), 0);
        planar.set(R.subarray(off, off + count), count);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((off / 48000) * 1_000_000),
          data: planar,
        });
        aEnc.encode(audioData);
        audioData.close();
      }
      await aEnc.flush();

      const totalFrames = Math.ceil(totalDur * opts.fps);
      for (let f = 0; f < totalFrames; f += 1) {
        if (opts.signal?.aborted) throw new Error('Anulowano eksport.');
        const localT = f / opts.fps;
        await renderAt(startSec + localT);
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round(localT * 1_000_000),
          duration: Math.round((1 / opts.fps) * 1_000_000),
        });
        vEnc.encode(frame, { keyFrame: f % (opts.fps * 2) === 0 });
        frame.close();

        if (vEnc.encodeQueueSize > 8) {
          await new Promise<void>((r) => setTimeout(r, 8));
        }
        if (f % 6 === 0) {
          opts.onProgress?.(12 + Math.round((f / totalFrames) * 82), `Renderowanie klatki ${f + 1}/${totalFrames}…`);
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }
      await vEnc.flush();
      muxer.finalize();
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      opts.onProgress?.(100, 'Gotowe!');
      return { blob, ext: 'mp4', mimeType: 'video/mp4', engine: 'webcodecs-mp4', durationSec: totalDur };
    }

    // Graceful real-time MediaRecorder WebM fallback
    opts.onProgress?.(15, 'Nagrywanie strumienia WebM (MediaRecorder)…');
    const audioCtx = getAudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const src = audioCtx.createBufferSource();
    src.buffer = mix.buffer;
    src.connect(dest);

    const stream = canvas.captureStream(opts.fps);
    dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));

    const mime =
      ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      ) || 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opts.resolution === '1080p' ? 6_000_000 : 3_200_000 });
    const chunks: BlobPart[] = [];
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const done = new Promise<Blob>((resolve, reject) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: mime }));
      rec.onerror = () => reject(new Error('Błąd nagrywania MediaRecorder.'));
    });

    rec.start(250);
    src.start(0);
    const t0 = performance.now();

    while (true) {
      if (opts.signal?.aborted) {
        src.stop();
        rec.stop();
        throw new Error('Anulowano eksport.');
      }
      const elapsed = (performance.now() - t0) / 1000;
      if (elapsed >= totalDur) break;
      await renderAt(startSec + elapsed);
      opts.onProgress?.(15 + Math.round((elapsed / totalDur) * 80), `Eksport w czasie rzeczywistym (${elapsed.toFixed(1)}s / ${totalDur.toFixed(1)}s)…`);
      await new Promise<void>((r) => setTimeout(r, Math.max(12, Math.round(1000 / opts.fps))));
    }

    try {
      src.stop();
    } catch {
      /* ignore */
    }
    rec.stop();
    const blob = await done;
    opts.onProgress?.(100, 'Gotowe!');
    return { blob, ext: 'webm', mimeType: mime, engine: 'mediarecorder-webm', durationSec: totalDur };
  } finally {
    if (videoEl) videoEl.src = '';
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }
}

export async function probeBrowserCapabilities(): Promise<{
  webCodecsMp4: boolean;
  mediaRecorderAudioMime: string;
  mediaRecorderVideoMime: string;
  hasMicApi: boolean;
}> {
  const webCodecsMp4 = await supportsWebCodecsMp4(1280, 720, 30);
  const mediaRecorderAudioMime =
    typeof MediaRecorder !== 'undefined'
      ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m)) || 'brak'
      : 'brak';
  const mediaRecorderVideoMime =
    typeof MediaRecorder !== 'undefined'
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || 'brak'
      : 'brak';
  return {
    webCodecsMp4,
    mediaRecorderAudioMime,
    mediaRecorderVideoMime,
    hasMicApi: Boolean(navigator.mediaDevices?.getUserMedia),
  };
}

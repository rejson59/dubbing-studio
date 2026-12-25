import type { AudioCodec } from 'mediabunny';
import type { DubbingProject } from '../types/dubbing.ts';

export interface DubbedFilm {
  blob: Blob;
  ext: 'mp4' | 'webm';
}

interface Options {
  targetLufs?: number | null;
  signal?: AbortSignal;
  onProgress?: (pct: number, stage: string) => void;
}

/** Sound of the finished film: what is muted for listening is heard here, and invented voices are not. */
export function filmSoundOf(project: DubbingProject): DubbingProject {
  return {
    ...project,
    demoAudioEnabled: false,
    originalAudio: { ...project.originalAudio, muted: false, solo: false },
    music: { ...project.music, solo: false },
    characters: project.characters.map((c) => ({ ...c, muted: false, solo: false })),
  };
}

/** Lines in which the finished film still speaks the original language. */
export async function linesWithoutDub(project: DubbingProject, hasFile: (audioId: string) => Promise<boolean>): Promise<DubbingProject['cues']> {
  const ready = await Promise.all(
    project.cues.map((cue) => {
      const id = (cue.takes.find((t) => t.id === cue.activeTakeId) ?? (cue.takes.length === 1 ? cue.takes[0] : cue.takes.find((t) => t.starred)))?.audioId;
      return id ? hasFile(id) : false;
    })
  );
  return project.cues.filter((_, i) => !ready[i]);
}

/** The film ends with its picture, even when the project is longer. */
function cutTo(sound: AudioBuffer, sec: number): AudioBuffer {
  const length = Math.max(1, Math.round(sec * sound.sampleRate));
  if (sound.length <= length) return sound;
  const cut = new AudioBuffer({ length, numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate });
  for (let c = 0; c < sound.numberOfChannels; c += 1) cut.copyToChannel(sound.getChannelData(c).subarray(0, length), c);
  return cut;
}

/**
 * The same film with another sound. The picture is copied packet by packet, so nothing is compressed again:
 * quality, size and frames stay exactly as in the file.
 */
export async function replaceFilmSound(film: Blob, sound: AudioBuffer, { signal, onProgress }: Omit<Options, 'targetLufs'> = {}): Promise<DubbedFilm> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(film), formats: [mb.MP4, mb.QTFF, mb.WEBM, mb.MATROSKA] });
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    const codec = await track?.getCodec();
    const decoderConfig = await track?.getDecoderConfig();
    if (!track || !codec || !decoderConfig) throw new Error('Nie umiem odczytać obrazu z tego pliku. Wgraj film jako MP4.');

    const web = codec === 'vp8' || codec === 'vp9' || codec === 'av1';
    const fromWebm = [mb.WEBM, mb.MATROSKA].includes((await input.getFormat()) as never);
    const ext = web && fromWebm ? 'webm' : 'mp4';
    const audioCodec: AudioCodec = ext === 'webm' ? 'opus' : 'aac';
    const quality = new mb.Quality(256_000);
    const canEncode = () => mb.canEncodeAudio(audioCodec, { numberOfChannels: 2, sampleRate: sound.sampleRate, quality });
    if (!(await canEncode())) {
      // Firefox and some Linux browsers cannot make AAC by themselves.
      if (audioCodec === 'aac') (await import('@mediabunny/aac-encoder')).registerAacEncoder();
      if (!(await canEncode())) throw new Error('Ta przeglądarka nie umie zapisać dźwięku filmu. Użyj Chrome albo Edge.');
    }

    const output = new mb.Output({
      format: ext === 'webm' ? new mb.WebMOutputFormat() : new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new mb.BufferTarget(),
    });
    // Some films start a moment before zero; then the sound has to wait as long.
    const shift = Math.max(0, -(await track.getFirstTimestamp()));
    const picture = new mb.EncodedVideoPacketSource(codec);
    output.addVideoTrack(picture, { transformationMatrix: await track.getTransformationMatrix() });
    const voice = new mb.AudioBufferSource({ codec: audioCodec, quality }, { startTimestamp: shift });
    output.addAudioTrack(voice, { languageCode: 'pol' });
    try {
      await output.start();
      const lengthSec = Math.max(0.1, await track.computeDuration());
      const copyPicture = async () => {
        let meta: { decoderConfig: VideoDecoderConfig } | undefined = { decoderConfig };
        let count = 0;
        for await (const packet of new mb.EncodedPacketSink(track).packets()) {
          signal?.throwIfAborted();
          await picture.add(shift > 0 ? packet.clone({ timestamp: Math.max(0, packet.timestamp + shift) }) : packet, meta);
          meta = undefined;
          if ((count += 1) % 50 === 0) onProgress?.(Math.min(99, Math.round((packet.timestamp / lengthSec) * 100)), 'Składam film…');
        }
        picture.close();
      };
      const addSound = async () => {
        await voice.add(cutTo(sound, lengthSec));
        voice.close();
      };
      await Promise.all([copyPicture(), addSound()]);
      await output.finalize();
    } catch (e) {
      if (output.state !== 'finalized') await output.cancel().catch(() => {});
      throw signal?.aborted ? new Error('Anulowano pobieranie.') : e;
    }
    const bytes = output.target.buffer;
    if (!bytes) throw new Error('Nie udało się złożyć filmu.');
    return { blob: new Blob([bytes], { type: `video/${ext}` }), ext };
  } finally {
    input.dispose();
  }
}

/** The film from the project with the voices of the crew and the effects and music of the original. */
export async function exportDubbedFilm(project: DubbingProject, { targetLufs, ...options }: Options = {}): Promise<DubbedFilm & { warnings: string[] }> {
  const [{ mixProjectAudio }, { loadMediaBlob }] = await Promise.all([import('./audioEngine.ts'), import('./audioStore.ts')]);
  const film = project.video.videoId ? await loadMediaBlob(project.video.videoId) : null;
  if (!film) throw new Error('Na tym urządzeniu nie ma filmu z tego projektu. Wgraj go albo poczekaj, aż pobierze się z pokoju.');
  options.onProgress?.(1, 'Miksuję głosy, efekty i muzykę…');
  const range = project.video.durationSec ? { startSec: 0, endSec: project.video.durationSec } : undefined;
  const mix = await mixProjectAudio(filmSoundOf(project), { kind: 'master' }, 48000, range, targetLufs);
  options.signal?.throwIfAborted();
  const result = await replaceFilmSound(film, mix.buffer, options);
  options.onProgress?.(100, 'Gotowe!');
  return { ...result, warnings: mix.warnings ?? [] };
}

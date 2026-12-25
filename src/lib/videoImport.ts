import type { DubbingProject } from '../types/dubbing.ts';
import { computeWaveformBars, decodeBlobToAudioBuffer } from './audioEngine.ts';
import { saveMediaBlob } from './audioStore.ts';
import { PART_BYTES } from './roomFiles.ts';
import { getCueEffectiveDuration, uid } from './timecode.ts';
import { extractVideoMetadataAndThumbnails } from './videoThumbnails.ts';

export type ImportProgress = {
  stage: string;
  percent: number;
};

export type VideoUploadJob = {
  name: string;
  stage: string;
  percent: number | null;
  done: number;
  total: number;
};

/** Overall percent when several files are imported one after another. */
export function importBatchPercent(fileIndex: number, fileCount: number, filePercent: number): number {
  const n = Math.max(1, fileCount);
  const i = Math.min(Math.max(0, fileIndex), n - 1);
  const p = Math.min(100, Math.max(0, filePercent));
  return Math.round(((i + p / 100) / n) * 100);
}

export interface ImportedVideo {
  videoId: string;
  /** Set when the sound is kept in a file of its own. */
  soundId?: string;
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
  thumbnails: string[];
  /** Missing when the sound cannot be decoded; the player then uses the sound of the video itself. */
  waveform?: number[];
}

/**
 * Checks the file first and stores it only when the browser can open it.
 * `sound` is the audio of the same film in a separate file, for films too big to decode whole.
 */
export async function importVideoFile(
  file: File,
  sound?: Blob | null,
  onProgress?: (p: ImportProgress) => void
): Promise<ImportedVideo> {
  const say = (stage: string, percent: number) => onProgress?.({ stage, percent: Math.max(0, Math.min(100, Math.round(percent))) });
  say('Odczytuję film…', 4);
  const meta = await extractVideoMetadataAndThumbnails(file, undefined, (done, total) => {
    const t = Math.max(1, total);
    say('Robię miniatury klatek…', 8 + (done / t) * 52);
  });
  let waveform: number[] | undefined;
  // Long videos (e.g. a 25-minute episode) are not decoded, to keep memory use low.
  // The same goes for a very big separate sound; the player uses the film's own sound then.
  if (sound ? sound.size <= PART_BYTES : file.size <= 120 * 1024 * 1024) {
    say('Sprawdzam dźwięk…', 64);
    try {
      const decoded = await decodeBlobToAudioBuffer(sound ?? file);
      if (decoded.numberOfChannels > 0 && decoded.duration > 0.1) waveform = computeWaveformBars(decoded, 160);
    } catch {
      /* unusual audio codec */
    }
  }
  const videoId = uid('vid');
  say('Zapisuję na tym komputerze…', 82);
  await saveMediaBlob(videoId, file);
  let soundId: string | undefined;
  if (sound && waveform) {
    soundId = uid('orig');
    say('Zapisuję osobną ścieżkę dźwięku…', 92);
    await saveMediaBlob(soundId, sound);
  }
  say('Film gotowy', 100);
  return { videoId, soundId, fileName: file.name, ...meta, waveform };
}

export function withVideo(project: DubbingProject, v: ImportedVideo): DubbingProject {
  const lastCueEnd = project.cues.reduce((m, c) => Math.max(m, c.startSec + getCueEffectiveDuration(c)), 0);
  const { youtubeId, youtubeTitle, youtubeMuted, sharedSourceUrl } = project.video;
  return {
    ...project,
    aspectRatio: v.height > v.width ? '9:16' : '16:9',
    durationSec: Math.max(lastCueEnd, v.durationSec),
    video: {
      // Kept for people who do not have the file: they still see the YouTube preview.
      ...(youtubeId ? { youtubeId, youtubeTitle, youtubeMuted } : {}),
      ...(sharedSourceUrl ? { sharedSourceUrl } : {}),
      videoId: v.videoId,
      fileName: v.fileName,
      durationSec: v.durationSec,
      width: v.width,
      height: v.height,
      thumbnails: v.thumbnails,
      hasAudioTrack: true,
      fitMode: 'contain',
    },
    originalAudio: {
      ...project.originalAudio,
      audioId: v.waveform ? (v.soundId ?? v.videoId) : undefined,
      waveform: v.waveform,
      durationSec: v.durationSec,
    },
  };
}

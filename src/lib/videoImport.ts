import type { DubbingProject } from '../types/dubbing';
import { computeWaveformBars, decodeBlobToAudioBuffer } from './audioEngine';
import { saveMediaBlob } from './audioStore';
import { getCueEffectiveDuration, uid } from './timecode';
import { extractVideoMetadataAndThumbnails } from './videoThumbnails';

/** The room accepts files up to 25 MB; bigger videos stay on this computer. */
export const MAX_ROOM_FILE_BYTES = 24 * 1024 * 1024;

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
export async function importVideoFile(file: File, sound?: Blob | null): Promise<ImportedVideo> {
  const meta = await extractVideoMetadataAndThumbnails(file);
  let waveform: number[] | undefined;
  // Long videos (e.g. a 25-minute episode) are not decoded, to keep memory use low.
  // Sound too big for the room would be missing for the crew; the player uses the film's own sound then.
  if (sound ? sound.size <= MAX_ROOM_FILE_BYTES : file.size <= 120 * 1024 * 1024) {
    try {
      const decoded = await decodeBlobToAudioBuffer(sound ?? file);
      if (decoded.numberOfChannels > 0 && decoded.duration > 0.1) waveform = computeWaveformBars(decoded, 160);
    } catch {
      /* unusual audio codec */
    }
  }
  const videoId = uid('vid');
  await saveMediaBlob(videoId, file);
  let soundId: string | undefined;
  if (sound && waveform) {
    soundId = uid('orig');
    await saveMediaBlob(soundId, sound);
  }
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

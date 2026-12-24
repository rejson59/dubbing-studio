import { useEffect, useRef } from 'react';
import { loadMediaBlob } from '../lib/audioStore';
import { extractVideoMetadataAndThumbnails } from '../lib/videoThumbnails';
import type { DubbingProject } from '../types/dubbing';

/** Frames are not sent to the room, so a film that came from there gets its own on this device. */
export function useFilmFrames(project: DubbingProject, mediaRevision: number, onFrames: (videoId: string, frames: string[]) => void): void {
  const { videoId, thumbnails } = project.video;
  const missing = Boolean(videoId) && !thumbnails?.length;
  const triedRef = useRef(new Set<string>());
  const onFramesRef = useRef(onFrames);
  onFramesRef.current = onFrames;

  useEffect(() => {
    if (!videoId || !missing || triedRef.current.has(videoId)) return;
    // The player loads the film first.
    const timer = window.setTimeout(async () => {
      try {
        const film = await loadMediaBlob(videoId);
        if (!film || triedRef.current.has(videoId)) return;
        triedRef.current.add(videoId);
        const { thumbnails: frames } = await extractVideoMetadataAndThumbnails(film);
        if (frames.length > 0) onFramesRef.current(videoId, frames);
      } catch {
        /* the film still plays, only without frames on the timeline */
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [videoId, missing, mediaRevision]);
}

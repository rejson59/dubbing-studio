import type { VideoMediaMeta } from '../types/dubbing.ts';
import { youtubeThumbnailUrls } from './youtube.ts';

/** The frame with the most detail: a black or blurred one makes the smallest JPEG. */
export function posterFrom(frames: string[] = []): string | undefined {
  return frames.reduce<string | undefined>((best, f) => (f.length > (best?.length ?? 0) ? f : best), undefined);
}

/** Pictures that can stand for a project, best first; the next one is used when one does not load. */
export function projectPictures(video: VideoMediaMeta | undefined): string[] {
  const poster = posterFrom(video?.thumbnails) ?? video?.poster;
  return [...(video?.youtubeId ? youtubeThumbnailUrls(video.youtubeId) : []), ...(poster ? [poster] : [])];
}

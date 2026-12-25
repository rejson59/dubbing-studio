import type { VideoMediaMeta } from '../types/dubbing.ts';
import { youtubeThumbnailUrls } from './youtube.ts';

/** The frame with the most detail: a black or blurred one makes the smallest JPEG. */
export function posterFrom(frames: string[] = []): string | undefined {
  return frames.reduce<string | undefined>((best, f) => (f.length > (best?.length ?? 0) ? f : best), undefined);
}

/** Official YouTube/wiki cover, then YT thumbs, then a frame from the uploaded MP4. */
export function projectPictures(
  video: VideoMediaMeta | undefined,
  cover?: { posterUrl?: string; youtubeId?: string },
): string[] {
  const poster = posterFrom(video?.thumbnails) ?? video?.poster;
  const ytId = video?.youtubeId || cover?.youtubeId;
  return [
    ...(cover?.posterUrl ? [cover.posterUrl] : []),
    ...(ytId ? youtubeThumbnailUrls(ytId) : []),
    ...(poster ? [poster] : []),
  ];
}

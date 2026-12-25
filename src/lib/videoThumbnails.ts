/**
 * Extract lightweight filmstrip thumbnails from an uploaded local video blob
 * so the timeline Video track displays real frames.
 */
export async function extractVideoMetadataAndThumbnails(
  blob: Blob,
  thumbCount?: number,
  onProgress?: (done: number, total: number) => void
): Promise<{ durationSec: number; width: number; height: number; thumbnails: string[] }> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Nie udało się odczytać metadanych wideo.'));
    });

    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const thumbnails: string[] = [];

    if (durationSec > 0.2) {
      const tw = 192;
      const th = Math.max(54, Math.min(120, Math.round((tw * height) / Math.max(1, width))));
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const autoCount = Math.min(48, Math.max(12, Math.ceil(durationSec / 30)));
        const count = thumbCount ? Math.min(thumbCount, Math.max(3, Math.ceil(durationSec / 2))) : autoCount;
        onProgress?.(0, count);
        for (let i = 0; i < count; i += 1) {
          const target = Math.min(durationSec - 0.05, (durationSec * (i + 0.35)) / count);
          try {
            await new Promise<void>((res) => {
              const timer = window.setTimeout(() => res(), 1800);
              video.onseeked = () => {
                window.clearTimeout(timer);
                res();
              };
              video.currentTime = Math.max(0, target);
            });
            ctx.drawImage(video, 0, 0, tw, th);
            thumbnails.push(canvas.toDataURL('image/jpeg', 0.78));
            onProgress?.(i + 1, count);
            await new Promise<void>((r) => window.setTimeout(r, 0));
          } catch {
            break;
          }
        }
      }
    }

    return { durationSec, width, height, thumbnails };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

/**
 * Phones start a film only straight from a tap. By the time the sound is mixed the tap is long over,
 * so every play button calls this first: the element is then allowed to start later by itself.
 */
export function wakeFilm(): void {
  const film = document.querySelector<HTMLVideoElement>('video[data-picture]');
  if (!film?.paused) return;
  const wasMuted = film.muted;
  film.muted = true;
  film.play().catch(() => {});
  film.pause();
  film.muted = wasMuted;
}

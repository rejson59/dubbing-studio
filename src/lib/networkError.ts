const OFFLINE = /(?:TypeError: )?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|fetch failed)(?: \([^)]*\))?/gi;

/** Browsers report every blocked request in English ("Failed to fetch"); say what it means. */
export function readableError(text: string): string {
  return text.replace(OFFLINE, 'brak połączenia z serwerem').replace(/^brak/, 'Brak');
}

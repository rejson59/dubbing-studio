export type ShortcutGroupId = 'nawigacja' | 'odtwarzanie' | 'nagrywanie' | 'edycja' | 'widok';

export interface ShortcutEntry {
  keys: string;
  description: string;
  group: ShortcutGroupId;
}

export const SHORTCUT_GROUPS: Array<{ id: ShortcutGroupId; label: string }> = [
  { id: 'odtwarzanie', label: 'Odtwarzanie i nawigacja' },
  { id: 'nagrywanie', label: 'Nagrywanie i kabina' },
  { id: 'edycja', label: 'Edycja osi czasu' },
  { id: 'widok', label: 'Widok i pomoc' },
];

export const SHORTCUTS: ShortcutEntry[] = [
  { keys: 'Spacja', description: 'Odtwórz / pauza od pozycji kursora', group: 'odtwarzanie' },
  { keys: '← / →', description: 'Przejdź do poprzedniej / następnej kwestii', group: 'odtwarzanie' },
  { keys: 'Shift + ← / →', description: 'Krok klatkowy (−1 / +1 klatka)', group: 'odtwarzanie' },
  { keys: 'L', description: 'Zapętlanie aktywnej kwestii (ADR Loop)', group: 'odtwarzanie' },
  { keys: 'Home / End', description: 'Skocz na początek / koniec osi czasu', group: 'odtwarzanie' },
  { keys: 'R', description: 'Nagraj / zatrzymaj dubel dla aktywnej kwestii', group: 'nagrywanie' },
  { keys: 'T', description: 'Otwórz Teleprompter (tryb ciągły i szybkie nagrywanie)', group: 'nagrywanie' },
  { keys: 'Shift + N', description: 'Skocz do następnej nienagranej kwestii', group: 'nagrywanie' },
  { keys: 'B', description: 'Otwórz Bank Nagrań Ogólnych (Scratchpad)', group: 'nagrywanie' },
  { keys: 'S / Ctrl + B', description: 'Podziel aktywną kwestię na kursorze (Split)', group: 'edycja' },
  { keys: 'C', description: 'Włącz / wyłącz tryb Żyletki (kliknij klip, aby przeciąć)', group: 'edycja' },
  { keys: 'Shift + klik', description: 'Zaznacz wiele kwestii naraz na osi czasu', group: 'edycja' },
  { keys: 'Ctrl + A', description: 'Zaznacz wszystkie kwestie w projekcie', group: 'edycja' },
  { keys: '[ / ]', description: 'Ustaw zakres sceny In / Out (pod eksport wycinka)', group: 'edycja' },
  { keys: 'N', description: 'Dodaj nową kwestię na pozycji kursora', group: 'edycja' },
  { keys: 'Ctrl + C / Ctrl + V', description: 'Kopiuj / wklej kwestię na pozycji kursora', group: 'edycja' },
  { keys: 'D / Ctrl + D', description: 'Duplikuj aktywną kwestię', group: 'edycja' },
  { keys: 'M', description: 'Dodaj znacznik (marker) na pozycji kursora', group: 'edycja' },
  { keys: 'Ctrl + Z', description: 'Cofnij ostatnią zmianę (do 45 kroków)', group: 'edycja' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', description: 'Ponów cofniętą zmianę', group: 'edycja' },
  { keys: 'Delete / Backspace', description: 'Usuń aktywną kwestię', group: 'edycja' },
  { keys: 'Shift + Delete', description: 'Usuń i dosuń kolejne kwestie (Ripple Delete)', group: 'edycja' },
  { keys: 'PPM (prawy klik)', description: 'Menu kontekstowe na kwestii, ścieżce, wideo i SFX', group: 'edycja' },
  { keys: 'Ctrl + Scroll', description: 'Przybliżanie / oddalanie osi czasu', group: 'edycja' },
  { keys: 'Ctrl / Cmd + K', description: 'Paleta poleceń (szukaj bez polskich znaków)', group: 'widok' },
  { keys: 'Ctrl / Cmd + E', description: 'Otwórz okno Eksportu (WAV / MP4 / WebM / SRT)', group: 'widok' },
  { keys: 'Ctrl / Cmd + S', description: 'Zapisz migawkę wersji projektu (Snapshot)', group: 'widok' },
  { keys: 'F', description: 'Pełny ekran podglądu wideo', group: 'widok' },
  { keys: '?', description: 'Skróty klawiszowe, QA i diagnostyka', group: 'widok' },
];

export function filterShortcuts(entries: ShortcutEntry[], query: string): ShortcutEntry[] {
  const norm = (s: string) =>
    (s || '')
      .toLocaleLowerCase('pl-PL')
      .replace(/ł/g, 'l')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  const q = norm(query);
  if (!q) return entries;
  return entries.filter((e) => norm(`${e.keys} ${e.description}`).includes(q));
}

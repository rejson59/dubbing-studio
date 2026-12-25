import type { DubCue, StudioView } from '../types/dubbing.ts';
import { getCueEffectiveDuration } from './timecode.ts';

export const GUIDE_SEEN_KEY = 'haraka_studio_guide_seen_v2';
export const RECENT_COMMANDS_KEY = 'haraka_recent_commands_v1';

export type GuideActionTarget =
  | { kind: 'view'; view: StudioView }
  | { kind: 'modal'; modal: 'export' | 'qa' | 'teleprompter' | 'palette' | 'trailer' };

export interface GuideTourStep {
  id: string;
  badge: string;
  title: string;
  summary: string;
  tips: string[];
  actionLabel: string;
  actionTarget: GuideActionTarget;
  accent: string;
}

export interface WhatsNewGroup {
  id: string;
  title: string;
  subtitle: string;
  accent: string;
  items: string[];
}

export const GUIDE_TOUR_STEPS: GuideTourStep[] = [
  {
    id: 'trailer',
    badge: 'Krok 1 · Szybki start',
    title: 'Osobny projekt na zwiastun (bez zacinania 4K)',
    summary:
      'Zaczynamy od „Zwiastuna”. Projekt ma już podpięty wyciszony podgląd YouTube oraz pełną obsadę 8 postaci — chodzi płynnie nawet na słabszym sprzęcie.',
    tips: [
      'W oknie „Projekty” znajdziesz zielony przycisk otwierający zwiastun jednym kliknięciem.',
      'Jeśli pracujesz na ciężkim pliku MP4 4K, użyj przełącznika jakości podglądu pod wideo (Auto / Płynny / Pełny) — eksport i tak zawsze idzie w pełnej jakości.',
    ],
    actionLabel: 'Otwórz projekt zwiastuna',
    actionTarget: { kind: 'modal', modal: 'trailer' },
    accent: '#63e6be',
  },
  {
    id: 'script',
    badge: 'Krok 2 · Scenariusz PL',
    title: 'Statystyki, CSV, Discord i czyszczenie spacji',
    summary:
      'W zakładce Scenariusz masz teraz pasek statystyk na żywo (słowa, czas dialogu, śr. CPS, top postać), sortowanie po CPS i szybkie akcje jednym kliknięciem.',
    tips: [
      'Sortuj po „CPS ↓”, żeby błyskawicznie znaleźć kwestie za szybkie do przeczytania.',
      'Przycisk „Wyczyść spacje” usuwa podwójne spacje, spacje przed przecinkami i poprawia myślniki dialogowe.',
      'Wyeksportuj scenariusz do pliku .CSV (Excel/Sheets) albo skopiuj ładny Markdown na Discorda.',
    ],
    actionLabel: 'Przejdź do Scenariusza',
    actionTarget: { kind: 'view', view: 'script' },
    accent: '#e35b64',
  },
  {
    id: 'booth',
    badge: 'Krok 3 · Kabina Aktora',
    title: 'Spokojne nagrywanie + Teleprompter',
    summary:
      'Kabina Aktora chowa techniczną oś czasu. Masz tu wielki tekst, wyszukiwarkę kwestii, odliczanie 3-2-1, auto-przeskok, tryb Fokus oraz przycisk pobierania Paczki roli (.txt).',
    tips: [
      'Skróty w Kabinie: O (oryginał), P (odsłuchaj dubel), A (zatwierdź OK), X (powtórka), J/K (następna/poprzednia).',
      'Przycisk „Fokus” ukrywa panel boczny i powiększa tekst — idealny na drugi monitor lub tablet.',
      'W Teleprompterze (T) dodaliśmy badge emocji, tekst EN, odliczanie 3-2-1 i tryb Lustro (Mirror).',
    ],
    actionLabel: 'Wejdź do Kabiny',
    actionTarget: { kind: 'view', view: 'booth' },
    accent: '#ffa94d',
  },
  {
    id: 'cast',
    badge: 'Krok 4 · Obsada i Casting',
    title: 'Paczki roli na telefon i podsumowanie na Discorda',
    summary:
      'Każda karta postaci w zakładce Obsada ma teraz przycisk „Rola” (pobiera .txt gotowy do czytania na telefonie), a u góry skopiujesz całą listę obsady i postępów na Discorda.',
    tips: [
      'Użyj wyszukiwarki i sortowania „Najmniej nagrane (%)”, żeby szybko sprawdzić, kogo jeszcze brakuje.',
      'W „Obsadzie” możesz też jednym kliknięciem wyciszyć lub odmutować wszystkie postacie.',
      'W zakładce „Casting” porównasz głosy ekipy z oryginalnymi głosami postaci, wyciętymi z filmów „Meet”.',
    ],
    actionLabel: 'Przejdź do Obsady',
    actionTarget: { kind: 'view', view: 'cast' },
    accent: '#d0bfff',
  },
  {
    id: 'qa',
    badge: 'Krok 5 · Jakość i Bezpieczeństwo',
    title: 'Kontrola jakości (QA), zapis Ctrl+S i paleta Ctrl+K',
    summary:
      'Studio samo pilnuje błędów: pustych kwestii, nakładających się dialogów, przesterów, za długich linii i zbędnych spacji. Większość naprawisz jednym kliknięciem.',
    tips: [
      'Kliknij chip „QA: N” w górnym pasku, żeby od razu zobaczyć błędy, filtrować je i skopiować raport.',
      'Skrót Ctrl+S (Cmd+S) zapisuje wersję, do której wrócisz z menu projektu.',
      'Paleta Ctrl+K rozumie polskie słowa bez diakrytyków i pamięta ostatnio używane polecenia.',
    ],
    actionLabel: 'Otwórz Kontrolę jakości (QA)',
    actionTarget: { kind: 'modal', modal: 'qa' },
    accent: '#74c0fc',
  },
  {
    id: 'export',
    badge: 'Krok 6 · Eksport & Discord',
    title: 'Pełna jakość eksportu + nowe formaty',
    summary:
      'W oknie Eksportu zawsze dostajesz oryginalny obraz i pełne audio. Oprócz MP4/WebM/WAV/SRT/VTT/ASS masz teraz Arkusz .CSV, Raport QA (.TXT) oraz Status na Discorda.',
    tips: [
      'Nazwy plików poprawnie zamieniają polskie znaki (np. „łapy-oczyszczenia-zwiastun-pl”).',
      'W oknie Eksportu widzisz szacowany rozmiar pliku WAV oraz ostrzeżenie, gdy zakres In/Out jest odwrócony.',
      'Aby zarchiwizować cały projekt z nagraniami audio, wybierz „Pobierz kopię” w menu projektu.',
    ],
    actionLabel: 'Otwórz okno Eksportu',
    actionTarget: { kind: 'modal', modal: 'export' },
    accent: '#faa2c1',
  },
];

export const WHATS_NEW_GROUPS: WhatsNewGroup[] = [
  {
    id: 'speed-trailer',
    title: 'Szybkość podglądu i zwiastun',
    subtitle: 'Zero zacinania przy 4K i gotowy start',
    accent: '#63e6be',
    items: [
      'Osobny projekt „Zwiastun” z wyciszonym podglądem YouTube (w kodzie i w Supabase).',
      'Tryb jakości podglądu (Auto / Płynny / Pełny) — naprawia 2 FPS przy 4K, eksport bez zmian w 100% jakości.',
    ],
  },
  {
    id: 'script-polish',
    title: 'Scenariusz i narzędzia PL',
    subtitle: 'Szybsza praca tłumacza i reżysera',
    accent: '#e35b64',
    items: [
      'Pasek statystyk na żywo (kwestie, słowa, czas dialogu, śr. CPS, top postać, długie linie).',
      'Sortowanie listy kwestii (Czas / Postać / CPS ↓), przycisk „Wyczyść filtry” i masowe „Zatwierdź nagrane”.',
      'Eksport .CSV (Excel/Sheets), kopiowanie scenariusza Markdown na Discorda oraz „Wyczyść spacje”.',
      'W Inspektorze: licznik słów i znaków oraz przycisk „Złam na 2 linie” dla zbyt długich napisów.',
    ],
  },
  {
    id: 'booth-prompter',
    title: 'Kabina Aktora, Teleprompter i Brudnopis',
    subtitle: 'Wygodniejsze nagrywanie głosów',
    accent: '#ffa94d',
    items: [
      'Kabina PRO: wyszukiwarka w kolejce, szacowany pozostały czas nagrań, skala czcionki A−/A+, tryb Fokus i Paczka roli (.txt).',
      'Teleprompter: badge emocji, czas startu, podgląd tekstu EN, odliczanie 3-2-1 i tryb Lustro (Mirror).',
      'Brudnopis (Scratchpad): wgrywanie własnych plików audio, wyszukiwarka i zmiana nazwy w locie.',
    ],
  },
  {
    id: 'cast-qa-export',
    title: 'Obsada, QA, Eksport i Inbox',
    subtitle: 'Pełna koordynacja ekipy',
    accent: '#74c0fc',
    items: [
      'Obsada: wyszukiwarka, sortowanie, Paczka roli (.txt), „Obsada na Discorda” i „Wycisz/Odmutuj wszystkie”.',
      'QA: nowe reguły TOO_LONG_LINE i WHITESPACE_ISSUE, filtry ważności, wyszukiwarka, „Kopiuj raport QA” i klikalny chip QA w nagłówku.',
      'Inbox zgłoszeń: wyszukiwarka, filtr roli, eksport zgłoszeń do .CSV (Excel/Sheets).',
      'Paleta Ctrl+K: 10+ nowych komend + sekcja „Ostatnio używane” + skrót Ctrl+S na zapis wersji.',
    ],
  },
  {
    id: 'landing',
    title: 'Strona główna (harakastudio.vercel.app)',
    subtitle: 'Lepsza rekrutacja bez ujawniania /studio',
    accent: '#d0bfff',
    items: [
      'Nowa sekcja „3 proste kroki, żeby dołączyć” oraz rozwijany akordeon FAQ (5 pytań).',
      'Przycisk „Kopiuj link” przy zaproszeniu Discord, link FAQ w menu i przycisk „Góra” w stopce.',
      'Lokalny 5-sekundowy „Test mikrofalówki” dla nowych aktorów.',
    ],
  },
];

export const TOP_SHORTCUTS_CHEATSHEET: Array<{ keys: string; desc: string }> = [
  { keys: 'Spacja', desc: 'Odtwórz / pauza' },
  { keys: 'R', desc: 'Nagraj / zatrzymaj dubel' },
  { keys: 'T', desc: 'Teleprompter (1 długie nagranie)' },
  { keys: 'Shift + N', desc: 'Skocz do następnej nienagranej kwestii' },
  { keys: 'Ctrl + K', desc: 'Paleta poleceń (bez polskich znaków)' },
  { keys: 'Ctrl + S', desc: 'Zapisz wersję projektu' },
  { keys: 'Ctrl + E', desc: 'Otwórz okno Eksportu' },
  { keys: 'S / Ctrl + B', desc: 'Podziel kwestię na kursorze (Split)' },
  { keys: 'Ctrl + Scroll', desc: 'Zoom osi czasu (zwykły scroll = poziomo)' },
  { keys: '?', desc: 'Wszystkie skróty i kontrola jakości QA' },
];

export interface BoothLineClock {
  slotSec: number;
  elapsedSec: number;
  remainingSec: number;
  ratio: number;
  over: boolean;
}

/** Live countdown against the picture window of the current line. */
export function boothLineClock(recSec: number, slotSec: number): BoothLineClock {
  const slot = Math.max(0, Number.isFinite(slotSec) ? slotSec : 0);
  const elapsed = Math.max(0, Number.isFinite(recSec) ? recSec : 0);
  const remaining = slot - elapsed;
  const ratio = slot > 0 ? elapsed / slot : 0;
  return {
    slotSec: slot,
    elapsedSec: elapsed,
    remainingSec: remaining,
    ratio,
    over: remaining < -0.05,
  };
}

export interface BoothTimeEstimate {
  pendingCount: number;
  todoCount: number;
  retakeCount: number;
  dialogueSec: number;
  estimatedSessionMin: number;
}

/**
 * Estimates how many lines still need recording/retakes and realistic studio time
 * (assuming ~2.4x overhead per line for reading, breaths, and second takes, min 12s/line).
 */
export function calcRemainingBoothTime(cues: readonly DubCue[]): BoothTimeEstimate {
  let todoCount = 0;
  let retakeCount = 0;
  let dialogueSec = 0;
  let sessionSec = 0;

  for (const cue of cues) {
    const isTodo = cue.takes.length === 0;
    const isRetake = cue.reviewStatus === 'retake';
    if (!isTodo && !isRetake) continue;
    if (isTodo) todoCount += 1;
    else if (isRetake) retakeCount += 1;
    const dur = getCueEffectiveDuration(cue);
    dialogueSec += dur;
    sessionSec += Math.max(12, dur * 2.4 + 6);
  }

  return {
    pendingCount: todoCount + retakeCount,
    todoCount,
    retakeCount,
    dialogueSec: Math.round(dialogueSec),
    estimatedSessionMin: sessionSec > 0 ? Math.max(1, Math.round(sessionSec / 60)) : 0,
  };
}

export interface InboxMessageLike {
  id: string;
  nickname: string;
  contact: string;
  role: string;
  message: string;
  sample_url: string | null;
  status: 'new' | 'invited' | 'archived';
  created_at: string;
}

export function filterInboxMessages<T extends InboxMessageLike>(
  items: readonly T[],
  opts: { status?: 'all' | T['status']; role?: string; query?: string }
): T[] {
  const q = (opts.query ?? '').trim().toLocaleLowerCase('pl-PL');
  const status = opts.status ?? 'all';
  const role = opts.role ?? 'all';

  return items.filter((it) => {
    if (status !== 'all' && it.status !== status) return false;
    if (role !== 'all' && it.role !== role) return false;
    if (q) {
      const hay = `${it.nickname} ${it.contact} ${it.role} ${it.message}`.toLocaleLowerCase('pl-PL');
      return hay.includes(q);
    }
    return true;
  });
}

function csvCell(val: string | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportInboxToCsv(items: readonly InboxMessageLike[]): string {
  const header = ['Data', 'Status', 'Nick', 'Rola', 'Kontakt', 'Próbka URL', 'Wiadomość'];
  const statusLabels: Record<InboxMessageLike['status'], string> = {
    new: 'Nowe',
    invited: 'Zaproszony',
    archived: 'Archiwum',
  };
  const rows = items.map((it) =>
    [
      new Date(it.created_at).toLocaleString('pl-PL'),
      statusLabels[it.status],
      it.nickname,
      it.role,
      it.contact,
      it.sample_url ?? '',
      it.message,
    ]
      .map(csvCell)
      .join(';')
  );
  return '\uFEFF' + [header.map(csvCell).join(';'), ...rows].join('\r\n') + '\r\n';
}

export function recordRecentCommand(prev: readonly string[], commandId: string, max = 5): string[] {
  if (!commandId) return [...prev].slice(0, max);
  return [commandId, ...prev.filter((id) => id !== commandId)].slice(0, max);
}

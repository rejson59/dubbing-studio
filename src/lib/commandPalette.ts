export interface CommandDef {
  id: string;
  label: string;
  group: string;
  keywords?: string[];
  shortcut?: string;
}

export function normalizePl(text: string): string {
  return (text || '')
    .toLocaleLowerCase('pl-PL')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchCommands(commands: CommandDef[], query: string): CommandDef[] {
  const q = normalizePl(query);
  if (!q) return commands;
  const scored = commands
    .map((cmd) => {
      const label = normalizePl(cmd.label);
      const group = normalizePl(cmd.group);
      const kws = (cmd.keywords ?? []).map(normalizePl);
      let score = 0;
      if (label === q) score = 100;
      else if (label.startsWith(q)) score = 90;
      else if (label.split(' ').some((w) => w.startsWith(q))) score = 75;
      else if (label.includes(q)) score = 60;
      else if (kws.some((k) => k === q)) score = 55;
      else if (kws.some((k) => k.startsWith(q) || k.includes(q))) score = 45;
      else if (group.includes(q)) score = 30;
      return { cmd, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.cmd.label.localeCompare(b.cmd.label, 'pl'));
  return scored.map((x) => x.cmd);
}

export const STUDIO_COMMANDS: CommandDef[] = [
  { id: 'playback.toggle', label: 'Odtwórz / pauza', group: 'Transport', keywords: ['play', 'pause', 'start'], shortcut: 'Spacja' },
  { id: 'playback.loop', label: 'Przełącz zapętlanie kwestii (ADR Loop)', group: 'Transport', keywords: ['loop', 'petla', 'adr'], shortcut: 'L' },
  { id: 'record.toggle', label: 'Nagraj / zatrzymaj aktywną kwestię', group: 'Nagrywanie', keywords: ['mic', 'mikrofon', 'rec', 'dubel'], shortcut: 'R' },
  { id: 'record.teleprompter', label: 'Otwórz Teleprompter (nagranie ciągłe)', group: 'Nagrywanie', keywords: ['prompter', 'ciagle', 'tekst'], shortcut: 'T' },
  { id: 'record.scratchpad', label: 'Bank nagrań ogólnych (Scratchpad)', group: 'Nagrywanie', keywords: ['bank', 'dzikie', 'adlib', 'wild'], shortcut: 'B' },
  { id: 'cue.nextUnrecorded', label: 'Skocz do następnej nienagranej kwestii', group: 'Nawigacja', keywords: ['brak', 'nienagrana', 'next'], shortcut: 'Shift+N' },
  { id: 'cue.add', label: 'Dodaj nową kwestię na kursorze', group: 'Edycja', keywords: ['nowa', 'add', 'line'], shortcut: 'N' },
  { id: 'cue.split', label: 'Podziel kwestię na kursorze (Split)', group: 'Edycja', keywords: ['tnij', 'podziel', 'split', 'cut'], shortcut: 'S' },
  { id: 'cue.duplicate', label: 'Duplikuj aktywną kwestię', group: 'Edycja', keywords: ['kopiuj', 'duplicate'], shortcut: 'D' },
  { id: 'cue.delete', label: 'Usuń aktywną kwestię', group: 'Edycja', keywords: ['skasuj', 'usun', 'delete'], shortcut: 'Shift+Del' },
  { id: 'cue.lock', label: 'Zablokuj / odblokuj kwestię', group: 'Edycja', keywords: ['lock', 'klodka', 'zamroz'] },
  { id: 'ai.autoDub', label: 'Auto-napisy z klipu / głosów postaci i tłumaczenie PL', group: 'AI / Napisy', keywords: ['auto', 'napisy', 'whisper', 'tlumacz', 'translate', 'polski', 'ai', 'subtitles', 'voice'] },
  { id: 'marker.add', label: 'Dodaj znacznik (marker)', group: 'Edycja', keywords: ['marker', 'znacznik', 'flaga'], shortcut: 'M' },
  { id: 'edit.undo', label: 'Cofnij', group: 'Edycja', keywords: ['undo'], shortcut: 'Ctrl+Z' },
  { id: 'edit.redo', label: 'Ponów', group: 'Edycja', keywords: ['redo'], shortcut: 'Ctrl+Shift+Z' },
  { id: 'view.studio', label: 'Widok: Studio (Oś czasu + Monitor)', group: 'Widok', keywords: ['daw', 'timeline', 'glowny'] },
  { id: 'view.booth', label: 'Widok: Kabina Aktora (Proste nagrywanie roli)', group: 'Widok', keywords: ['kabina', 'booth', 'aktor', 'prosty', 'nagrywanie', 'rola'] },
  { id: 'view.tasks', label: 'Widok: Zadania (Moje kwestie i recenzja)', group: 'Widok', keywords: ['zadania', 'moje', 'kwestie', 'recenzja', 'rezyser', 'termin', 'review'] },
  { id: 'view.script', label: 'Widok: Scenariusz i napisy SRT', group: 'Widok', keywords: ['script', 'srt', 'vtt', 'tabela'] },
  { id: 'view.cast', label: 'Widok: Obsada i role postaci', group: 'Widok', keywords: ['cast', 'postacie', 'aktorzy', 'role'] },
  { id: 'view.casting', label: 'Widok: Casting (Dopasowanie głosu %)', group: 'Widok', keywords: ['casting', 'lapy', 'oczyszczenia', 'dopasowanie', 'probka', 'glos', 'matcher', 'procent'] },
  { id: 'audio.autoMaster', label: 'Auto-Mastering sceny (wyrównanie głosów + -14 LUFS)', group: 'Audio / DSP', keywords: ['master', 'lufs', 'wyrownaj', 'glosnosc', 'auto', 'brzmienie'] },
  { id: 'audio.lufs14', label: 'Ustaw docelową głośność: -14 LUFS (YouTube)', group: 'Audio / DSP', keywords: ['lufs', '14', 'youtube', 'glosnosc'] },
  { id: 'audio.lufs16', label: 'Ustaw docelową głośność: -16 LUFS (Shorts / TikTok)', group: 'Audio / DSP', keywords: ['lufs', '16', 'shorts', 'tiktok', 'podcast'] },
  { id: 'stage.aspectToggle', label: 'Przełącz proporcje obrazu (16:9 ↔ 9:16)', group: 'Widok', keywords: ['proporcje', 'aspect', 'shorts', 'pionowy', '16:9', '9:16'] },
  { id: 'stage.safeZones', label: 'Pokaż / ukryj strefy bezpieczne (Safe Zones)', group: 'Widok', keywords: ['safe', 'zones', 'strefy', 'siatka', 'ramka'] },
  { id: 'stage.adrStreamer', label: 'Włącz / wyłącz wskaźnik wejścia (ADR Streamer)', group: 'Widok', keywords: ['adr', 'streamer', 'pasek', 'odliczanie'] },
  { id: 'script.cleanTypography', label: 'Wyczyść spacje i interpunkcję PL w całym scenariuszu', group: 'Edycja', keywords: ['spacje', 'interpunkcja', 'typografia', 'wyczysc', 'popraw', 'tekst'] },
  { id: 'script.copyDiscord', label: 'Kopiuj podsumowanie projektu na Discorda', group: 'Współpraca', keywords: ['discord', 'status', 'kopiuj', 'raport', 'postep'] },
  { id: 'project.openTrailer', label: 'Otwórz projekt: Łapy Oczyszczenia — Zwiastun (PL)', group: 'Projekt', keywords: ['zwiastun', 'trailer', 'lapy', 'oczyszczenia', 'paws', 'purity'] },
  { id: 'project.history', label: 'Wróć do starszej wersji projektu', group: 'Projekt', keywords: ['historia', 'wersje', 'przywroc', 'cofnij', 'kto'] },
  { id: 'project.snapshot', label: 'Zapisz wersję projektu', group: 'Projekt', keywords: ['migawka', 'snapshot', 'zapisz', 'wersja', 'backup'], shortcut: 'Ctrl+S' },
  { id: 'collab.open', label: 'Pokój współpracy na żywo (Wspólny ekran + PIN)', group: 'Współpraca', keywords: ['pokoj', 'room', 'collab', 'wspolpraca', 'link', 'pin', 'ekipa', 'live', 'online', 'haraka'] },
  { id: 'collab.inbox', label: 'Skrzynka zgłoszeń ze strony (Inbox)', group: 'Współpraca', keywords: ['inbox', 'skrzynka', 'wiadomosci', 'zgloszenia', 'kontakt'] },
  { id: 'inspector.cue', label: 'Inspektor: Kwestia i duble', group: 'Widok', keywords: ['kwestia', 'trim', 'fade', 'take'] },
  { id: 'inspector.fx', label: 'Inspektor: Efekty głosu DSP i EQ', group: 'Widok', keywords: ['voice', 'eq', 'pitch', 'reverb', 'efekty'] },
  { id: 'inspector.mixer', label: 'Inspektor: Mikser, Muzyka, Ducking i LUFS', group: 'Widok', keywords: ['mixer', 'glosnosc', 'lufs', 'muzyka', 'ducking'] },
  { id: 'inspector.sfx', label: 'Inspektor: Pad efektów SFX', group: 'Widok', keywords: ['sfx', 'dzwieki', 'boom', 'whoosh'] },
  { id: 'project.projects', label: 'Projekty (wgraj filmy, otwórz, duplikuj, usuń)', group: 'Projekt', keywords: ['projekty', 'wgraj', 'film', 'wideo', 'mp4', 'meet', 'odcinki', 'kopia', 'backup'] },
  { id: 'project.discordBot', label: 'Bot Discord i powiadomienia', group: 'Współpraca', keywords: ['discord', 'bot', 'webhook'] },
  { id: 'project.export', label: 'Eksportuj (WAV / Stems / MP4 / WebM / SRT)', group: 'Projekt', keywords: ['export', 'render', 'mp4', 'wav', 'srt'], shortcut: 'Ctrl+E' },
  { id: 'help.guide', label: 'Przewodnik i „Co nowego?” (Tutorial krok po kroku)', group: 'Pomoc', keywords: ['tutorial', 'przewodnik', 'pomoc', 'nowosci', 'jak', 'start', 'guide', 'help', 'co nowego'] },
  { id: 'project.qa', label: 'Kontrola jakości projektu (QA)', group: 'Projekt', keywords: ['qa', 'audyt', 'bledy', 'sprawdz'], shortcut: '?' },
];

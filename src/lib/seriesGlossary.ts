/**
 * Per-series dubbing glossary for consistent terminology, names, and forms of address
 * across episodes. Stored locally per series and synced to Supabase room glossaries
 * when connected to `Haruka studio`.
 */

import type { DubbingProject } from '../types/dubbing.ts';

export interface GlossaryEntry {
  source: string;
  target: string;
  note?: string;
}

const STORAGE_PREFIX = 'haraka_series_glossary_v1:';

export const DEFAULT_SERIES_GLOSSARIES: Record<string, GlossaryEntry[]> = {
  'hazbin-hotel': [
    { source: 'Hazbin Hotel', target: 'Hazbin Hotel', note: 'nazwa hotelu (nie tłumacz)' },
    { source: 'Radio Demon', target: 'Radiowy Demon', note: 'pseudonim Alastora' },
    { source: 'Overlord', target: 'Suweren / Overlord', note: 'zachowaj spójność w odcinku' },
    { source: 'Extermination', target: 'Eksterminacja', note: 'coroczna czystka' },
    { source: 'Exorcist', target: 'Egzorcysta', note: 'żołnierz Nieba' },
    { source: 'Angelic Steel', target: 'anielska stal', note: 'broń niszcząca dusze' },
    { source: 'Angel Dust', target: 'Angel Dust', note: 'imię postaci (nie tłumacz)' },
    { source: 'Sir Pentious', target: 'Sir Pentious', note: 'imię postaci' },
    { source: 'Vees', target: 'Vees', note: 'Vox, Valentino, Velvette' },
    { source: 'Sinner', target: 'Grzesznik', note: 'dusza potępiona' },
  ],
  'helluva-boss': [
    { source: 'I.M.P.', target: 'I.M.P.', note: 'Immediate Murder Professionals' },
    { source: 'Blitzø', target: 'Blitzo', note: '„o” jest nieme w wymowie' },
    { source: 'Ars Goetia', target: 'Ars Goetia', note: 'ród Stolasa' },
    { source: 'Grimoire', target: 'Grimuar', note: 'księga portali Stolasa' },
    { source: 'Hellhound', target: 'piekielny ogar', note: 'rasa Loony' },
    { source: 'Imp', target: 'imp / diabełek', note: 'najlepiej konsekwentnie „imp”' },
    { source: 'Greed Ring', target: 'Krąg Chciwości', note: 'dom Mammona' },
    { source: 'Lust Ring', target: 'Krąg Pożądania', note: 'dom Asmodeusa' },
    { source: 'Asmodeus', target: 'Asmodeusz', note: 'ksywka: Ozzie' },
    { source: 'Dhorks', target: 'DHORKS', note: 'agencja łowców demonów' },
  ],
  'paws-of-purity': [
    { source: 'Paws of Purity', target: 'Łapy Oczyszczenia', note: 'polski tytuł roboczy serii' },
    { source: 'Clean Slate', target: 'Czysta Karta', note: 'program / inicjatywa w placówce' },
    { source: 'Mr. Howl', target: 'Pan Howl', note: 'nadzorca programu Czysta Karta' },
    { source: 'Purity', target: 'Oczyszczenie / Czystość', note: 'w zależności od kontekstu' },
  ],
};

export function resolveGlossaryKey(project: Pick<DubbingProject, 'id' | 'seriesId'>): string {
  if (project.seriesId && project.seriesId.trim()) {
    return project.seriesId.trim().toLowerCase();
  }
  return `project:${project.id}`;
}

export function getDefaultGlossary(seriesKey: string): GlossaryEntry[] {
  return (DEFAULT_SERIES_GLOSSARIES[seriesKey.toLowerCase()] ?? []).map((e) => ({ ...e }));
}

export function parseGlossaryText(raw: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const [pairPart, ...noteParts] = trimmed.split('|');
    const eqIdx = pairPart.indexOf('=');
    const arrowIdx = eqIdx === -1 ? pairPart.indexOf('->') : -1;
    let source = '';
    let target = '';
    if (eqIdx !== -1) {
      source = pairPart.slice(0, eqIdx).trim();
      target = pairPart.slice(eqIdx + 1).trim();
    } else if (arrowIdx !== -1) {
      source = pairPart.slice(0, arrowIdx).trim();
      target = pairPart.slice(arrowIdx + 2).trim();
    } else {
      continue;
    }
    if (!source || !target) continue;
    const dedupe = source.toLowerCase();
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const note = noteParts.join('|').trim() || undefined;
    entries.push({
      source: source.slice(0, 80),
      target: target.slice(0, 120),
      ...(note ? { note: note.slice(0, 140) } : {}),
    });
    if (entries.length >= 250) break;
  }
  return entries;
}

export function stringifyGlossaryEntries(entries: readonly GlossaryEntry[]): string {
  return entries
    .map((e) => (e.note ? `${e.source} = ${e.target} | ${e.note}` : `${e.source} = ${e.target}`))
    .join('\n');
}

export function formatGlossaryForPrompt(entries: readonly GlossaryEntry[], maxChars = 2000): string {
  if (entries.length === 0) return '';
  const lines: string[] = [];
  let total = 0;
  for (const e of entries) {
    const source = e.source.trim();
    const target = e.target.trim();
    if (!source || !target) continue;
    const line = e.note ? `- "${source}" -> "${target}" (${e.note.trim()})` : `- "${source}" -> "${target}"`;
    if (total + line.length + 1 > maxChars) break;
    lines.push(line);
    total += line.length + 1;
  }
  return lines.join('\n');
}

export function loadLocalGlossary(seriesKey: string): GlossaryEntry[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${seriesKey}`);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is GlossaryEntry => {
            if (!item || typeof item !== 'object') return false;
            const o = item as Record<string, unknown>;
            return typeof o.source === 'string' && typeof o.target === 'string' && o.source.trim().length > 0 && o.target.trim().length > 0;
          })
          .map((item) => ({
            source: item.source.trim().slice(0, 80),
            target: item.target.trim().slice(0, 120),
            ...(item.note ? { note: String(item.note).trim().slice(0, 140) } : {}),
          }));
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return getDefaultGlossary(seriesKey);
}

export function saveLocalGlossary(seriesKey: string, entries: readonly GlossaryEntry[]): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${seriesKey}`, JSON.stringify(entries.slice(0, 250)));
  } catch {
    /* ignore quota errors */
  }
}

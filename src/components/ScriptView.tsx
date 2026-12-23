import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  Plus,
  Replace,
  Search,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { DubCue, DubbingProject } from '../types/dubbing';
import { parseTranscriptAuto, rescaleCues, type TranscriptCue } from '../lib/transcript';
import { downloadRolePack } from '../lib/rolePack';
import {
  computeScriptStats,
  exportToCsv,
  formatScriptForDiscord,
  normalizePolishDialogueTypography,
} from '../lib/scriptStats';
import { triggerBlobDownload } from '../lib/audioEngine';
import { computeCps, formatClock, getCueEffectiveDuration, HIGH_CPS_THRESHOLD, slugifyPl } from '../lib/timecode';
import { countByStatus, groupCuesByChapter } from '../lib/cueStatus';
import { ScriptRow } from './ScriptRow';
import { VirtualList, type VirtualItem } from './VirtualList';
import { PLURAL, withCountPl } from '../lib/pluralizePl';

interface ScriptViewProps {
  project: DubbingProject;
  selectedCueId: string | null;
  onSelectAndJump: (cueId: string) => void;
  onRecordCue: (cueId: string) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onDeleteCue: (cueId: string) => void;
  onAddCue: () => void;
  onImportTranscript: (cues: TranscriptCue[], mode: 'replace' | 'append') => void;
  onOpenAutoDub: () => void;
  onUpdateProject: (patch: Partial<DubbingProject>) => void;
}

export const ScriptView: React.FC<ScriptViewProps> = ({
  project,
  selectedCueId,
  onSelectAndJump,
  onRecordCue,
  onUpdateCue,
  onDeleteCue,
  onAddCue,
  onImportTranscript,
  onOpenAutoDub,
  onUpdateProject,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'unrecorded' | 'recorded' | 'starred' | 'review' | 'retake' | 'approved' | 'comments' | 'locked'
  >('all');
  const [charFilter, setCharFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'time' | 'character' | 'cps-desc'>('time');
  const [showAlt, setShowAlt] = useState(false);
  const [copiedDiscord, setCopiedDiscord] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceNotice, setReplaceNotice] = useState<string | null>(null);
  const [rawImport, setRawImport] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [rescaleToVideo, setRescaleToVideo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const charMap = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);
  const scriptStats = useMemo(() => computeScriptStats(project), [project]);

  const parsedPreview = useMemo(() => {
    if (!rawImport.trim()) return { format: 'txt' as const, cues: [] };
    return parseTranscriptAuto(rawImport);
  }, [rawImport]);

  const hasActiveFilter = Boolean(query.trim() || statusFilter !== 'all' || charFilter !== 'all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...project.cues].filter((c) => {
      if (charFilter !== 'all' && c.characterId !== charFilter) return false;
      if (statusFilter === 'recorded' && c.takes.length === 0) return false;
      if (statusFilter === 'unrecorded' && c.takes.length > 0) return false;
      if (statusFilter === 'starred' && !c.takes.some((t) => t.starred)) return false;
      if (statusFilter === 'review' && (c.reviewStatus ?? (c.takes.length > 0 ? 'review' : 'todo')) !== 'review') return false;
      if (statusFilter === 'retake' && c.reviewStatus !== 'retake') return false;
      if (statusFilter === 'approved' && c.reviewStatus !== 'approved') return false;
      if (statusFilter === 'comments' && !(c.comments?.some((cm) => !cm.resolved) ?? false)) return false;
      if (statusFilter === 'locked' && !c.locked) return false;
      if (q) {
        const chName = charMap.get(c.characterId)?.name.toLowerCase() ?? '';
        return (
          c.text.toLowerCase().includes(q) ||
          (c.textAlt ?? '').toLowerCase().includes(q) ||
          (c.voiceNote ?? '').toLowerCase().includes(q) ||
          chName.includes(q)
        );
      }
      return true;
    });
    if (sortBy === 'character') {
      list.sort((a, b) => {
        const na = charMap.get(a.characterId)?.name ?? '';
        const nb = charMap.get(b.characterId)?.name ?? '';
        return na.localeCompare(nb, 'pl') || a.startSec - b.startSec;
      });
    } else if (sortBy === 'cps-desc') {
      list.sort((a, b) => {
        const ca = computeCps(a.text, getCueEffectiveDuration(a));
        const cb = computeCps(b.text, getCueEffectiveDuration(b));
        return cb - ca || a.startSec - b.startSec;
      });
    } else {
      list.sort((a, b) => a.startSec - b.startSec);
    }
    return list;
  }, [project.cues, query, statusFilter, charFilter, charMap, sortBy]);

  const rows = useMemo<VirtualItem[]>(() => {
    const groups =
      sortBy === 'time' ? groupCuesByChapter(filtered, project.markers) : [{ id: 'all', label: null, cues: filtered }];
    const items: VirtualItem[] = [];
    let number = 0;
    for (const group of groups) {
      if (group.label !== null) {
        const counts = countByStatus(group.cues);
        items.push({
          key: `chapter:${group.id}`,
          estimatedHeight: 50,
          render: () => (
            <h3 className="flex items-baseline gap-3 border-b border-overlay/[0.12] bg-[var(--bg-panel)] px-3 pt-5 pb-2 text-sm font-bold text-[var(--text-primary)]">
              {group.label}
              <span className="text-[12px] font-normal text-[var(--text-secondary)]">
                zatwierdzone {counts.approved} z {group.cues.length}
              </span>
            </h3>
          ),
        });
      }
      for (const cue of group.cues) {
        number += 1;
        const n = number;
        items.push({
          key: cue.id,
          estimatedHeight: showAlt ? 60 : 42,
          render: () => (
            <ScriptRow
              cue={cue}
              number={n}
              character={charMap.get(cue.characterId)}
              characters={project.characters}
              selected={cue.id === selectedCueId}
              expanded={cue.id === expandedId}
              showAlt={showAlt}
              altLanguageCode={project.altLanguageCode}
              onToggle={() => setExpandedId((id) => (id === cue.id ? null : cue.id))}
              onSelectAndJump={onSelectAndJump}
              onRecordCue={onRecordCue}
              onUpdateCue={onUpdateCue}
              onDeleteCue={onDeleteCue}
            />
          ),
        });
      }
    }
    return items;
  }, [
    filtered,
    project.markers,
    project.characters,
    project.altLanguageCode,
    sortBy,
    showAlt,
    charMap,
    selectedCueId,
    expandedId,
    onSelectAndJump,
    onRecordCue,
    onUpdateCue,
    onDeleteCue,
  ]);

  const handleFileLoad = async (file: File) => {
    const text = await file.text();
    setRawImport(text);
    setImportOpen(true);
  };

  const applyImport = () => {
    let cues = parsedPreview.cues;
    if (cues.length === 0) return;
    if (rescaleToVideo && project.video.durationSec && project.video.durationSec > 1) {
      cues = rescaleCues(cues, project.video.durationSec);
    }
    onImportTranscript(cues, importMode);
    setRawImport('');
    setImportOpen(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-root)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-overlay/[0.06] bg-[var(--bg-panel)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj kwestii, postaci, notatki…"
              className="w-56 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <select
            value={charFilter}
            onChange={(e) => setCharFilter(e.target.value)}
            className="rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">Wszystkie postacie</option>
            {project.characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.avatarEmoji} {c.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-lg border border-overlay/[0.07] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">Wszystkie ({project.cues.length})</option>
            <option value="unrecorded">Bez nagrania</option>
            <option value="recorded">Nagrane</option>
            <option value="starred">Z gwiazdką ★</option>
            <option value="review">Do sprawdzenia</option>
            <option value="retake">Do poprawki</option>
            <option value="approved">Zatwierdzone</option>
            <option value="comments">Z uwagami</option>
            <option value="locked">Zablokowane</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-overlay/[0.07] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            title="Sortowanie listy kwestii"
          >
            <option value="time">Sortuj: Czas</option>
            <option value="character">Sortuj: Postać</option>
            <option value="cps-desc">Sortuj: CPS ↓ (najszybsze)</option>
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCharFilter('all');
                setStatusFilter('all');
              }}
              className="flex items-center gap-1 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2 py-1.5 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-overlay/[0.09]"
            >
              <X className="h-3 w-3" /> Wyczyść filtry
            </button>
          )}

          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={showAlt}
              onChange={(e) => setShowAlt(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Drugi język
          </label>
          {showAlt && (
            <select
              value={project.altLanguageCode}
              onChange={(e) => onUpdateProject({ altLanguageCode: e.target.value })}
              className="rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--accent-text)]"
            >
              <option value="en">EN</option>
              <option value="de">DE</option>
              <option value="uk">UK</option>
              <option value="cs">CS</option>
              <option value="es">ES</option>
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {charFilter !== 'all' && charMap.get(charFilter) && (
            <button
              type="button"
              onClick={() => downloadRolePack(project, charMap.get(charFilter)!)}
              className="flex items-center gap-1.5 rounded-lg border border-overlay/[0.1] bg-overlay/[0.05] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
              title="Pobierz paczkę roli (.txt) dla wybranej postaci — gotowa na telefon"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" /> Role Pack
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const md = formatScriptForDiscord(project, {
                characterId: charFilter !== 'all' ? charFilter : undefined,
              });
              try {
                await navigator.clipboard.writeText(md);
                setCopiedDiscord(true);
                window.setTimeout(() => setCopiedDiscord(false), 1800);
              } catch {
                /* ignore */
              }
            }}
            className="flex items-center gap-1.5 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
            title="Skopiuj wycinek scenariusza jako Markdown na Discorda"
          >
            {copiedDiscord ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-indigo-300" />}
            {copiedDiscord ? 'Skopiowano!' : 'Discord'}
          </button>
          <button
            type="button"
            onClick={() => {
              const csv = exportToCsv(project);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
              triggerBlobDownload(blob, `${slugifyPl(project.title)}-scenariusz.csv`);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
            title="Pobierz scenariusz jako CSV (Excel / Google Sheets)"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setReplaceOpen((v) => !v);
              setReplaceNotice(null);
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              replaceOpen
                ? 'border-[var(--accent)]/55 bg-[var(--accent)]/20 text-[var(--text-primary)]'
                : 'border-overlay/[0.1] bg-overlay/[0.04] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Hurtowo zamień słowo lub zwrot w polskim tekście (respektuje filtr roli i blokady)"
          >
            <Replace className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Zamień
          </button>
          <button
            onClick={onOpenAutoDub}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/55 bg-[var(--text-primary)]/14 px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--text-primary)]/24"
          >
            <Sparkles className="h-3.5 w-3.5" /> Auto-napisy / AI PL
          </button>
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-hover)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/22"
          >
            <FileUp className="h-3.5 w-3.5" /> Import SRT / VTT / TXT
          </button>
          <button
            onClick={onAddCue}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--text-primary)] px-3 py-1.5 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" /> Dodaj kwestię
          </button>
        </div>
      </div>

      {/* Live script stats bar */}
      {project.cues.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-overlay/[0.05] bg-[var(--bg-panel)] px-4 py-1.5 text-[12px] text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Widoczne: <strong className="text-[var(--text-primary)]">{filtered.length}/{scriptStats.totalCues}</strong>
            </span>
            <span>
              Słowa: <strong className="font-mono-tabular text-[var(--text-primary)]">{scriptStats.totalWords}</strong>
            </span>
            <span>
              Czas dialogu: <strong className="font-mono-tabular text-[var(--text-primary)]">{formatClock(scriptStats.totalDialogueSec)}</strong>
            </span>
            <span>
              Śr. CPS:{' '}
              <strong className={`font-mono-tabular ${scriptStats.avgCps > HIGH_CPS_THRESHOLD ? 'text-amber-300' : 'text-emerald-300'}`}>
                {scriptStats.avgCps}
              </strong>
            </span>
            {scriptStats.topCharacter && (
              <span>
                Najwięcej linii:{' '}
                <strong className="text-[var(--text-primary)]">{scriptStats.topCharacter.name}</strong> ({scriptStats.topCharacter.cues})
              </span>
            )}
            {scriptStats.longLineCount > 0 && (
              <span className="text-amber-300/90">
                Długie kwestie: <strong>{scriptStats.longLineCount}</strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {scriptStats.whitespaceIssueCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  let fixed = 0;
                  for (const c of project.cues) {
                    if (c.locked) continue;
                    const cleaned = normalizePolishDialogueTypography(c.text);
                    if (cleaned && cleaned !== c.text) {
                      onUpdateCue(c.id, { text: cleaned });
                      fixed += 1;
                    }
                  }
                  setReplaceNotice(fixed > 0 ? `Wyczyszczono interpunkcję w ${fixed} kwestiach.` : null);
                }}
                className="flex items-center gap-1 rounded-md border border-[var(--accent)]/35 bg-[var(--accent)]/15 px-2 py-0.5 text-[12px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)]/25"
                title="Usuń podwójne spacje, spacje przed przecinkami i popraw myślniki dialogowe"
              >
                <Wand2 className="h-3 w-3" /> Wyczyść spacje ({scriptStats.whitespaceIssueCount})
              </button>
            )}
            {filtered.some((c) => !c.locked && c.takes.length > 0 && c.reviewStatus !== 'approved') && (
              <button
                type="button"
                onClick={() => {
                  for (const c of filtered) {
                    if (!c.locked && c.takes.length > 0 && c.reviewStatus !== 'approved') {
                      onUpdateCue(c.id, { reviewStatus: 'approved' });
                    }
                  }
                }}
                className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-950/35 px-2 py-0.5 text-[12px] font-bold text-emerald-200 hover:bg-emerald-900/45"
                title="Zatwierdź wszystkie widoczne nagrane i odblokowane kwestie"
              >
                <CheckCircle2 className="h-3 w-3" /> Zatwierdź nagrane
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Import Drawer */}
      {/* Bulk Find & Replace Drawer */}
      {replaceOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-overlay/[0.07] bg-[var(--bg-panel)] px-4 py-2.5 text-xs">
          <input
            value={findText}
            onChange={(e) => {
              setFindText(e.target.value);
              setReplaceNotice(null);
            }}
            placeholder="Znajdź w tekście PL…"
            className="w-48 rounded-lg border border-overlay/[0.1] bg-[var(--bg-root)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Zamień na…"
            className="w-48 rounded-lg border border-overlay/[0.1] bg-[var(--bg-root)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="button"
            disabled={!findText}
            onClick={() => {
              const target = findText;
              if (!target) return;
              const candidates = filtered.filter((c) => !c.locked && c.text.includes(target));
              if (candidates.length === 0) {
                setReplaceNotice('Brak odblokowanych dopasowań w bieżącym filtrze.');
                return;
              }
              for (const c of candidates) {
                onUpdateCue(c.id, { text: c.text.split(target).join(replaceText) });
              }
              setReplaceNotice(`Zamieniono w ${candidates.length} kwestiach.`);
            }}
            className="rounded-lg bg-[var(--text-primary)] px-3 py-1.5 font-bold text-[var(--bg-canvas)] transition hover:brightness-95 disabled:opacity-40"
          >
            Zamień wszystko
          </button>
          <span className="text-[12px] text-[var(--text-muted)]">
            {replaceNotice ||
              (findText
                ? `Dopasowania (odblokowane): ${filtered.filter((c) => !c.locked && c.text.includes(findText)).length}`
                : 'Działa na kwestiach z bieżącego filtra')}
          </span>
        </div>
      )}

      {importOpen && (
        <div className="animate-fade-up border-b border-[var(--border-strong)] bg-[var(--bg-card)] p-4">
          <div className="mx-auto max-w-4xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Import napisów lub scenariusza</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Wklej plik <code className="text-[var(--text-primary)]">.srt</code>, <code className="text-[var(--text-primary)]">.vtt</code> albo zwykły scenariusz z etykietami typu{' '}
                  <code className="text-[var(--accent-text)]">MAREK: Co się dzieje?!</code>
                </p>
              </div>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-overlay/[0.09] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
              >
                <Upload className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Wybierz plik z dysku
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".srt,.vtt,.txt,text/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileLoad(f);
                  e.target.value = '';
                }}
              />
            </div>

            <textarea
              rows={5}
              value={rawImport}
              onChange={(e) => setRawImport(e.target.value)}
              placeholder={`1\n00:00:00,500 --> 00:00:03,200\nNARRATOR: Witajcie w nowym odcinku!\n\nMAREK: O nie, znowu gołębie!`}
              className="font-mono-tabular w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] p-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[var(--text-secondary)]">
                  Rozpoznano: <strong className="text-[var(--text-primary)]">{parsedPreview.format.toUpperCase()}</strong> ·{' '}
                  {withCountPl(parsedPreview.cues.length, PLURAL.kwestia)}
                </span>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                  className="rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                >
                  <option value="replace">Zastąp obecny scenariusz</option>
                  <option value="append">Dopisz na końcu osi czasu</option>
                </select>
                {project.video.durationSec ? (
                  <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={rescaleToVideo}
                      onChange={(e) => setRescaleToVideo(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Dopasuj czasy do długości wideo ({project.video.durationSec.toFixed(1)}s)
                  </label>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg px-3 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Anuluj
                </button>
                <button
                  onClick={applyImport}
                  disabled={parsedPreview.cues.length === 0}
                  className="rounded-lg bg-[var(--accent)] px-4 py-1.5 font-bold text-white hover:brightness-110 disabled:opacity-40"
                >
                  Importuj teraz
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-[var(--text-secondary)]">
          {project.cues.length === 0
            ? 'Projekt jest pusty. Kliknij „Dodaj kwestię” albo zaimportuj plik SRT, VTT lub TXT.'
            : 'Brak kwestii pasujących do filtrów.'}
        </div>
      ) : (
        <VirtualList items={rows} label="Kwestie" className="min-h-0 flex-1 overflow-y-auto pb-8" />
      )}
    </div>
  );
};

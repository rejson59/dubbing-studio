import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  Lock,
  Mic,
  Play,
  Plus,
  Replace,
  Search,
  Sparkles,
  Star,
  Trash2,
  Unlock,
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
    <div className="flex h-full min-h-0 flex-col bg-[#09090b]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#111114] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7a85]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj kwestii, postaci, notatki…"
              className="w-56 rounded-lg border border-white/[0.08] bg-[#0f0f12] py-1.5 pr-2.5 pl-8 text-xs text-white focus:border-[#f43f5e] focus:outline-none"
            />
          </div>

          <select
            value={charFilter}
            onChange={(e) => setCharFilter(e.target.value)}
            className="rounded-lg border border-white/[0.08] bg-[#0f0f12] px-2.5 py-1.5 text-xs text-white"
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
            className="rounded-lg border border-white/[0.07] bg-[#121216] px-2.5 py-1.5 text-xs text-white"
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
            className="rounded-lg border border-white/[0.07] bg-[#121216] px-2.5 py-1.5 text-xs text-white"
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
              className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1.5 text-[11px] font-semibold text-[#e8d4d7] hover:bg-white/[0.09]"
            >
              <X className="h-3 w-3" /> Wyczyść filtry
            </button>
          )}

          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0f0f12] px-2.5 py-1.5 text-xs text-[#d4d4d8]">
            <input
              type="checkbox"
              checked={showAlt}
              onChange={(e) => setShowAlt(e.target.checked)}
              className="accent-[#f43f5e]"
            />
            Drugi język
          </label>
          {showAlt && (
            <select
              value={project.altLanguageCode}
              onChange={(e) => onUpdateProject({ altLanguageCode: e.target.value })}
              className="rounded-lg border border-white/[0.08] bg-[#0f0f12] px-2 py-1.5 text-xs text-[#f43f5e]"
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
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-xs font-semibold text-[#e4e4e7] hover:border-[#f43f5e]/50 hover:text-white"
              title="Pobierz paczkę roli (.txt) dla wybranej postaci — gotowa na telefon"
            >
              <Download className="h-3.5 w-3.5 text-[#34d399]" /> Role Pack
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
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-[#d4d4d8] hover:border-[#f43f5e]/50 hover:text-white"
            title="Skopiuj wycinek scenariusza jako Markdown na Discorda"
          >
            {copiedDiscord ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-[#a7b2ff]" />}
            {copiedDiscord ? 'Skopiowano!' : 'Discord'}
          </button>
          <button
            type="button"
            onClick={() => {
              const csv = exportToCsv(project);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
              triggerBlobDownload(blob, `${slugifyPl(project.title)}-scenariusz.csv`);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-[#d4d4d8] hover:border-[#f43f5e]/50 hover:text-white"
            title="Pobierz scenariusz jako CSV (Excel / Google Sheets)"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#34d399]" /> CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setReplaceOpen((v) => !v);
              setReplaceNotice(null);
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              replaceOpen
                ? 'border-[#f43f5e]/55 bg-[#e11d48]/20 text-white'
                : 'border-white/[0.1] bg-white/[0.04] text-[#d4d4d8] hover:text-white'
            }`}
            title="Hurtowo zamień słowo lub zwrot w polskim tekście (respektuje filtr roli i blokady)"
          >
            <Replace className="h-3.5 w-3.5 text-[#f43f5e]" /> Zamień
          </button>
          <button
            onClick={onOpenAutoDub}
            className="flex items-center gap-1.5 rounded-lg border border-[#f43f5e]/55 bg-[#f4f4f5]/14 px-3 py-1.5 text-xs font-bold text-[#f4f4f5] hover:bg-[#f4f4f5]/24"
          >
            <Sparkles className="h-3.5 w-3.5" /> Auto-napisy / AI PL
          </button>
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-[#f43f5e]/50 bg-[#f43f5e]/12 px-3 py-1.5 text-xs font-semibold text-[#f43f5e] hover:bg-[#f43f5e]/22"
          >
            <FileUp className="h-3.5 w-3.5" /> Import SRT / VTT / TXT
          </button>
          <button
            onClick={onAddCue}
            className="flex items-center gap-1.5 rounded-lg bg-[#f4f4f5] px-3 py-1.5 text-xs font-bold text-[#09090b] hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" /> Dodaj kwestię
          </button>
        </div>
      </div>

      {/* Live script stats bar */}
      {project.cues.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-[#0c0c0f] px-4 py-1.5 text-[11px] text-[#c7a7ac]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Widoczne: <strong className="text-white">{filtered.length}/{scriptStats.totalCues}</strong>
            </span>
            <span>
              Słowa: <strong className="font-mono-tabular text-white">{scriptStats.totalWords}</strong>
            </span>
            <span>
              Czas dialogu: <strong className="font-mono-tabular text-white">{formatClock(scriptStats.totalDialogueSec)}</strong>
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
                <strong className="text-[#f4f4f5]">{scriptStats.topCharacter.name}</strong> ({scriptStats.topCharacter.cues})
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
                className="flex items-center gap-1 rounded-md border border-[#f43f5e]/35 bg-[#e11d48]/15 px-2 py-0.5 text-[10px] font-bold text-[#ffd6da] hover:bg-[#e11d48]/25"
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
                className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-950/35 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-900/45"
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
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-[#160b0f] px-4 py-2.5 text-xs">
          <input
            value={findText}
            onChange={(e) => {
              setFindText(e.target.value);
              setReplaceNotice(null);
            }}
            placeholder="Znajdź w tekście PL…"
            className="w-48 rounded-lg border border-white/[0.1] bg-[#0a0a0c] px-2.5 py-1.5 text-xs text-white focus:border-[#f43f5e] focus:outline-none"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Zamień na…"
            className="w-48 rounded-lg border border-white/[0.1] bg-[#0a0a0c] px-2.5 py-1.5 text-xs text-white focus:border-[#f43f5e] focus:outline-none"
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
            className="rounded-lg bg-[#f4f4f5] px-3 py-1.5 font-bold text-[#09090b] transition hover:brightness-95 disabled:opacity-40"
          >
            Zamień wszystko
          </button>
          <span className="text-[11px] text-[#8e8e98]">
            {replaceNotice ||
              (findText
                ? `Dopasowania (odblokowane): ${filtered.filter((c) => !c.locked && c.text.includes(findText)).length}`
                : 'Działa na kwestiach z bieżącego filtra')}
          </span>
        </div>
      )}

      {importOpen && (
        <div className="animate-fade-up border-b border-[#2e2e36] bg-[#18181d] p-4">
          <div className="mx-auto max-w-4xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Import napisów lub scenariusza</h3>
                <p className="text-xs text-[#a1a1aa]">
                  Wklej plik <code className="text-[#f4f4f5]">.srt</code>, <code className="text-[#f4f4f5]">.vtt</code> albo zwykły scenariusz z etykietami typu{' '}
                  <code className="text-[#f43f5e]">MAREK: Co się dzieje?!</code>
                </p>
              </div>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#202027] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#f43f5e]"
              >
                <Upload className="h-3.5 w-3.5 text-[#f4f4f5]" /> Wybierz plik z dysku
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
              className="font-mono-tabular w-full rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-3 text-xs text-white focus:border-[#f43f5e] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#d4d4d8]">
                  Rozpoznano: <strong className="text-[#f4f4f5]">{parsedPreview.format.toUpperCase()}</strong> ·{' '}
                  {withCountPl(parsedPreview.cues.length, PLURAL.kwestia)}
                </span>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                  className="rounded-lg border border-white/[0.08] bg-[#0f0f12] px-2 py-1 text-white"
                >
                  <option value="replace">Zastąp obecny scenariusz</option>
                  <option value="append">Dopisz na końcu osi czasu</option>
                </select>
                {project.video.durationSec ? (
                  <label className="flex cursor-pointer items-center gap-1.5 text-[#d4d4d8]">
                    <input
                      type="checkbox"
                      checked={rescaleToVideo}
                      onChange={(e) => setRescaleToVideo(e.target.checked)}
                      className="accent-[#e11d48]"
                    />
                    Dopasuj czasy do długości wideo ({project.video.durationSec.toFixed(1)}s)
                  </label>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg px-3 py-1.5 text-[#a1a1aa] hover:text-white"
                >
                  Anuluj
                </button>
                <button
                  onClick={applyImport}
                  disabled={parsedPreview.cues.length === 0}
                  className="rounded-lg bg-[#e11d48] px-4 py-1.5 font-bold text-[#ffffff] hover:brightness-110 disabled:opacity-40"
                >
                  Importuj teraz
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cue Table */}
      <div className="flex-1 overflow-auto p-4">
        <div className="mx-auto max-w-6xl space-y-2">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.085] p-12 text-center text-sm text-[#a1a1aa]">
              {project.cues.length === 0
                ? 'Projekt jest pusty. Kliknij „Dodaj kwestię” albo zaimportuj plik SRT / VTT / TXT.'
                : 'Brak kwestii pasujących do filtrów.'}
            </div>
          ) : (
            filtered.map((cue, idx) => {
              const ch = charMap.get(cue.characterId);
              const dur = getCueEffectiveDuration(cue);
              const cps = computeCps(cue.text, dur);
              const selected = cue.id === selectedCueId;
              return (
                <div
                  key={cue.id}
                  className={`flex flex-col gap-2 rounded-xl border p-3 transition md:flex-row md:items-center ${
                    selected
                      ? 'border-[#f43f5e] bg-[#1f0e13]'
                      : 'border-[#30171f] bg-[#16161b] hover:border-[#4a2530]'
                  }`}
                >
                  <div className="flex shrink-0 items-center gap-2.5 md:w-48">
                    <span className="font-mono-tabular w-6 text-center text-[11px] font-bold text-[#7a7a85]">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <select
                        value={cue.characterId}
                        disabled={cue.locked}
                        onChange={(e) => onUpdateCue(cue.id, { characterId: e.target.value })}
                        className="w-full rounded-lg border border-white/[0.08] bg-[#0f0f12] px-2 py-1 text-xs font-semibold text-white"
                        style={{ borderLeft: `3px solid ${ch?.color ?? '#f4f4f5'}` }}
                      >
                        {project.characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.avatarEmoji} {c.name}
                          </option>
                        ))}
                      </select>
                      <div className="font-mono-tabular mt-1 flex items-center gap-2 text-[10px] text-[#a1a1aa]">
                        <span>{formatClock(cue.startSec)} → {formatClock(cue.startSec + dur)}</span>
                        <span className={cps > HIGH_CPS_THRESHOLD ? 'text-amber-400 font-bold' : ''}>{cps} zn./s</span>
                        {(cue.comments?.some((cm) => !cm.resolved) ?? false) && (
                          <span className="rounded bg-[#e11d48]/22 px-1 py-px text-[9px] font-bold text-[#ffe4e6]">
                            {cue.comments!.filter((cm) => !cm.resolved).length} uw.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 space-y-1.5">
                    <input
                      value={cue.text}
                      disabled={cue.locked}
                      onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
                      className="w-full rounded-lg border border-white/[0.065] bg-[#0f0f12] px-2.5 py-1.5 text-sm text-white focus:border-[#f43f5e] focus:outline-none disabled:opacity-50"
                    />
                    {showAlt && (
                      <input
                        value={cue.textAlt ?? ''}
                        disabled={cue.locked}
                        placeholder={`Tłumaczenie (${project.altLanguageCode.toUpperCase()})…`}
                        onChange={(e) => onUpdateCue(cue.id, { textAlt: e.target.value })}
                        className="w-full rounded-lg border border-[#4a222d] bg-[#16161b] px-2.5 py-1 text-xs text-[#f6c9ce] focus:border-[#f43f5e] focus:outline-none"
                      />
                    )}
                    <input
                      value={cue.voiceNote ?? ''}
                      placeholder="Wskazówka aktorska…"
                      onChange={(e) => onUpdateCue(cue.id, { voiceNote: e.target.value })}
                      className="w-full bg-transparent px-1 text-[11px] text-[#bf9fa4] placeholder:text-[#7c585e] focus:text-[#f4f4f5] focus:outline-none"
                    />
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    <select
                      aria-label="Status kwestii"
                      value={cue.reviewStatus ?? (cue.takes.length > 0 ? 'review' : 'todo')}
                      onChange={(e) =>
                        onUpdateCue(cue.id, {
                          reviewStatus: e.target.value as 'todo' | 'review' | 'retake' | 'approved',
                        })
                      }
                      className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold focus:outline-none ${
                        cue.reviewStatus === 'approved'
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : cue.reviewStatus === 'retake'
                          ? 'border-[#f43f5e]/60 bg-[#e11d48]/20 text-[#ffe4e6]'
                          : cue.reviewStatus === 'review'
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-white/[0.08] bg-[#16161b] text-[#c7a7ac]'
                      }`}
                    >
                      <option value="todo">Do nagrania</option>
                      <option value="review">Do oceny</option>
                      <option value="retake">Powtórka</option>
                      <option value="approved">OK</option>
                    </select>
                    {cue.takes.length > 0 ? (
                      <>
                        {(() => {
                          const starredTake = cue.takes.find((t) => t.starred);
                          if (!starredTake) return null;
                          const isActive = cue.activeTakeId === starredTake.id;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (!isActive) {
                                  onUpdateCue(cue.id, { activeTakeId: starredTake.id });
                                }
                              }}
                              title={
                                isActive
                                  ? 'Najlepszy dubel (★) jest aktywny'
                                  : 'Ustaw najlepszy dubel (★) jako aktywny'
                              }
                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-1 text-[10px] font-bold transition ${
                                isActive
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'border border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/25'
                              }`}
                            >
                              <Star className="h-3 w-3 fill-current" />
                              {!isActive && <span className="text-[9px]">Użyj</span>}
                            </button>
                          );
                        })()}
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> T{cue.takes.length}
                        </span>
                      </>
                    ) : (
                      <span className="rounded-full bg-[#22222a] px-2 py-1 text-[10px] text-[#bf9fa4]">Brak</span>
                    )}
                    <button
                      onClick={() => onSelectAndJump(cue.id)}
                      className="rounded-lg border border-white/[0.08] bg-[#180c10] p-2 text-[#d4d4d8] hover:border-[#f43f5e] hover:text-[#f43f5e]"
                      title="Skocz do kwestii w Studiu"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onRecordCue(cue.id)}
                      disabled={cue.locked}
                      className="rounded-lg border border-[#e11d48]/50 bg-[#e11d48]/15 p-2 text-[#fecdd3] hover:bg-[#e11d48]/25 disabled:opacity-35"
                      title="Nagraj dubel"
                    >
                      <Mic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onUpdateCue(cue.id, { locked: !cue.locked })}
                      className="rounded-lg border border-white/[0.08] bg-[#180c10] p-2 text-[#a1a1aa] hover:text-amber-300"
                      title={cue.locked ? 'Odblokuj' : 'Zablokuj'}
                    >
                      {cue.locked ? <Lock className="h-3.5 w-3.5 text-amber-300" /> : <Unlock className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => onDeleteCue(cue.id)}
                      className="rounded-lg border border-white/[0.08] bg-[#180c10] p-2 text-[#7a7a85] hover:border-red-500/50 hover:text-red-400"
                      title="Usuń kwestię"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

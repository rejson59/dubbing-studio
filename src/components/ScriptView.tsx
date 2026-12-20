import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  Lock,
  Mic,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type { DubCue, DubbingProject } from '../types/dubbing';
import { parseTranscriptAuto, rescaleCues, type TranscriptCue } from '../lib/transcript';
import { computeCps, formatClock, getCueEffectiveDuration } from '../lib/timecode';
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
  const [statusFilter, setStatusFilter] = useState<'all' | 'unrecorded' | 'recorded' | 'locked'>('all');
  const [charFilter, setCharFilter] = useState<string>('all');
  const [showAlt, setShowAlt] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [rawImport, setRawImport] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [rescaleToVideo, setRescaleToVideo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const charMap = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);

  const parsedPreview = useMemo(() => {
    if (!rawImport.trim()) return { format: 'txt' as const, cues: [] };
    return parseTranscriptAuto(rawImport);
  }, [rawImport]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...project.cues]
      .sort((a, b) => a.startSec - b.startSec)
      .filter((c) => {
        if (charFilter !== 'all' && c.characterId !== charFilter) return false;
        if (statusFilter === 'recorded' && c.takes.length === 0) return false;
        if (statusFilter === 'unrecorded' && c.takes.length > 0) return false;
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
  }, [project.cues, query, statusFilter, charFilter, charMap]);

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
    <div className="flex h-full min-h-0 flex-col bg-[#0d0f13]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242b3b] bg-[#121620] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj kwestii, postaci, notatki…"
              className="w-56 rounded-lg border border-[#2a3346] bg-[#0e1118] py-1.5 pr-2.5 pl-8 text-xs text-white focus:border-[#ffe600] focus:outline-none"
            />
          </div>

          <select
            value={charFilter}
            onChange={(e) => setCharFilter(e.target.value)}
            className="rounded-lg border border-[#2a3346] bg-[#0e1118] px-2.5 py-1.5 text-xs text-white"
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
            className="rounded-lg border border-[#2a3346] bg-[#0e1118] px-2.5 py-1.5 text-xs text-white"
          >
            <option value="all">Wszystkie ({project.cues.length})</option>
            <option value="unrecorded">Bez nagrania</option>
            <option value="recorded">Nagrane</option>
            <option value="locked">Zablokowane</option>
          </select>

          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2a3346] bg-[#0e1118] px-2.5 py-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showAlt}
              onChange={(e) => setShowAlt(e.target.checked)}
              className="accent-[#00d8ff]"
            />
            Drugi język
          </label>
          {showAlt && (
            <select
              value={project.altLanguageCode}
              onChange={(e) => onUpdateProject({ altLanguageCode: e.target.value })}
              className="rounded-lg border border-[#2a3346] bg-[#0e1118] px-2 py-1.5 text-xs text-[#00d8ff]"
            >
              <option value="en">EN</option>
              <option value="de">DE</option>
              <option value="uk">UK</option>
              <option value="cs">CS</option>
              <option value="es">ES</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAutoDub}
            className="flex items-center gap-1.5 rounded-lg border border-[#ffe600]/55 bg-[#ffe600]/14 px-3 py-1.5 text-xs font-bold text-[#ffe600] hover:bg-[#ffe600]/24"
          >
            <Sparkles className="h-3.5 w-3.5" /> Auto-napisy / AI PL
          </button>
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-[#00d8ff]/50 bg-[#00d8ff]/12 px-3 py-1.5 text-xs font-semibold text-[#00d8ff] hover:bg-[#00d8ff]/22"
          >
            <FileUp className="h-3.5 w-3.5" /> Import SRT / VTT / TXT
          </button>
          <button
            onClick={onAddCue}
            className="flex items-center gap-1.5 rounded-lg bg-[#ffe600] px-3 py-1.5 text-xs font-bold text-[#0e1014] hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" /> Dodaj kwestię
          </button>
        </div>
      </div>

      {/* Collapsible Import Drawer */}
      {importOpen && (
        <div className="animate-fade-up border-b border-[#283145] bg-[#141925] p-4">
          <div className="mx-auto max-w-4xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Import napisów lub scenariusza</h3>
                <p className="text-xs text-slate-400">
                  Wklej plik <code className="text-[#ffe600]">.srt</code>, <code className="text-[#ffe600]">.vtt</code> albo zwykły scenariusz z etykietami typu{' '}
                  <code className="text-[#00d8ff]">MAREK: Co się dzieje?!</code>
                </p>
              </div>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-[#2f3a52] bg-[#1a2130] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#ffe600]"
              >
                <Upload className="h-3.5 w-3.5 text-[#ffe600]" /> Wybierz plik z dysku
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
              className="font-mono-tabular w-full rounded-xl border border-[#2d374c] bg-[#0c0f15] p-3 text-xs text-white focus:border-[#00d8ff] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-slate-300">
                  Rozpoznano: <strong className="text-[#ffe600]">{parsedPreview.format.toUpperCase()}</strong> ·{' '}
                  {withCountPl(parsedPreview.cues.length, PLURAL.kwestia)}
                </span>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                  className="rounded-lg border border-[#2a3346] bg-[#0e1118] px-2 py-1 text-white"
                >
                  <option value="replace">Zastąp obecny scenariusz</option>
                  <option value="append">Dopisz na końcu osi czasu</option>
                </select>
                {project.video.durationSec ? (
                  <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                    <input
                      type="checkbox"
                      checked={rescaleToVideo}
                      onChange={(e) => setRescaleToVideo(e.target.checked)}
                      className="accent-[#ffe600]"
                    />
                    Dopasuj czasy do długości wideo ({project.video.durationSec.toFixed(1)}s)
                  </label>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg px-3 py-1.5 text-slate-400 hover:text-white"
                >
                  Anuluj
                </button>
                <button
                  onClick={applyImport}
                  disabled={parsedPreview.cues.length === 0}
                  className="rounded-lg bg-[#00d8ff] px-4 py-1.5 font-bold text-[#0e1014] hover:brightness-110 disabled:opacity-40"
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
            <div className="rounded-2xl border border-dashed border-[#2c3549] p-12 text-center text-sm text-slate-400">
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
                      ? 'border-[#ffe600] bg-[#181c26]'
                      : 'border-[#232a3a] bg-[#131720] hover:border-[#343f57]'
                  }`}
                >
                  <div className="flex shrink-0 items-center gap-2.5 md:w-48">
                    <span className="font-mono-tabular w-6 text-center text-[11px] font-bold text-slate-500">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <select
                        value={cue.characterId}
                        disabled={cue.locked}
                        onChange={(e) => onUpdateCue(cue.id, { characterId: e.target.value })}
                        className="w-full rounded-lg border border-[#2a3346] bg-[#0e1118] px-2 py-1 text-xs font-semibold text-white"
                        style={{ borderLeft: `3px solid ${ch?.color ?? '#ffe600'}` }}
                      >
                        {project.characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.avatarEmoji} {c.name}
                          </option>
                        ))}
                      </select>
                      <div className="font-mono-tabular mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                        <span>{formatClock(cue.startSec)} → {formatClock(cue.startSec + dur)}</span>
                        <span className={cps > 21 ? 'text-amber-400 font-bold' : ''}>{cps} zn./s</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 space-y-1.5">
                    <input
                      value={cue.text}
                      disabled={cue.locked}
                      onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
                      className="w-full rounded-lg border border-[#252d3e] bg-[#0e1118] px-2.5 py-1.5 text-sm text-white focus:border-[#ffe600] focus:outline-none disabled:opacity-50"
                    />
                    {showAlt && (
                      <input
                        value={cue.textAlt ?? ''}
                        disabled={cue.locked}
                        placeholder={`Tłumaczenie (${project.altLanguageCode.toUpperCase()})…`}
                        onChange={(e) => onUpdateCue(cue.id, { textAlt: e.target.value })}
                        className="w-full rounded-lg border border-[#223244] bg-[#0c131c] px-2.5 py-1 text-xs text-cyan-200 focus:border-[#00d8ff] focus:outline-none"
                      />
                    )}
                    <input
                      value={cue.voiceNote ?? ''}
                      placeholder="Wskazówka aktorska…"
                      onChange={(e) => onUpdateCue(cue.id, { voiceNote: e.target.value })}
                      className="w-full bg-transparent px-1 text-[11px] text-slate-400 placeholder:text-slate-600 focus:text-slate-200 focus:outline-none"
                    />
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    {cue.takes.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> T{cue.takes.length}
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-800 px-2 py-1 text-[10px] text-slate-400">Brak</span>
                    )}
                    <button
                      onClick={() => onSelectAndJump(cue.id)}
                      className="rounded-lg border border-[#2b3346] bg-[#191f2b] p-2 text-slate-300 hover:border-[#00d8ff] hover:text-[#00d8ff]"
                      title="Skocz do kwestii w Studiu"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onRecordCue(cue.id)}
                      disabled={cue.locked}
                      className="rounded-lg border border-[#ff3d1f]/50 bg-[#ff3d1f]/15 p-2 text-[#ff9381] hover:bg-[#ff3d1f]/25 disabled:opacity-35"
                      title="Nagraj dubel"
                    >
                      <Mic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onUpdateCue(cue.id, { locked: !cue.locked })}
                      className="rounded-lg border border-[#2b3346] bg-[#191f2b] p-2 text-slate-400 hover:text-amber-300"
                      title={cue.locked ? 'Odblokuj' : 'Zablokuj'}
                    >
                      {cue.locked ? <Lock className="h-3.5 w-3.5 text-amber-300" /> : <Unlock className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => onDeleteCue(cue.id)}
                      className="rounded-lg border border-[#2b3346] bg-[#191f2b] p-2 text-slate-500 hover:border-red-500/50 hover:text-red-400"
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

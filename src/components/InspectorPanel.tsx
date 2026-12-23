import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Lock,
  Mic,
  Music,
  Play,
  RotateCcw,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Unlock,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  BuiltinBgmId,
  BuiltinSfxId,
  CueEmotion,
  CustomVoicePreset,
  DubCue,
  DubbingProject,
  InspectorTab,
  ReverbRoom,
  VoiceEffectSettings,
  VoiceFilterMode,
  VoicePresetId,
} from '../types/dubbing';
import { DUCK_PRESETS, buildDuckCurve } from '../lib/ducking';
import { formatDb, formatLufs } from '../lib/loudness';
import { computeCps, getCueEffectiveDuration, HIGH_CPS_THRESHOLD } from '../lib/timecode';
import {
  countWords,
  hasWhitespaceIssue,
  isLongSubtitleLine,
  normalizePolishDialogueTypography,
  splitLongCueText,
} from '../lib/scriptStats';
import {
  REVERB_ROOMS,
  VOICE_PRESETS,
  cloneVoicePreset,
  loadCustomVoicePresets,
  saveCustomVoicePresets,
} from '../lib/voicePresets';
import { CueCommentsSection } from './CueCommentsSection';

interface InspectorPanelProps {
  project: DubbingProject;
  selectedCue: DubCue | null;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  isRecording: boolean;
  loudnessReading: { lufs: number; peakDb: number } | null;
  measuringLoudness: boolean;
  onMeasureLoudness: () => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onUpdateCueFx: (cueId: string, patch: Partial<VoiceEffectSettings>) => void;
  onApplyFxToCharacter: (charId: string, fx: VoiceEffectSettings) => void;
  onRecordCue: (cueId: string) => void;
  onUploadCueAudio: (cueId: string, file: File) => void;
  onAutoTrimCue: (cueId: string) => void;
  onAutoFitSpeed?: (cueId: string) => void;
  onAutoMasterScene?: () => void;
  onSelectTake: (cueId: string, takeId: string) => void;
  onDeleteTake: (cueId: string, takeId: string) => void;
  onPreviewCue: (cueId: string) => void;
  onUpdateProject: (patch: Partial<DubbingProject>) => void;
  onUpdateMusic: (patch: Partial<DubbingProject['music']>) => void;
  onUpdateOrig: (patch: Partial<DubbingProject['originalAudio']>) => void;
  onUploadMusic: (file: File) => void;
  onAddBuiltinSfx: (id: BuiltinSfxId, label: string) => void;
  onPreviewSfx: (id: BuiltinSfxId) => void;
  onUploadSfx: (file: File) => void;
  commentAuthor?: string;
}

const EMOTIONS: Array<{ id: CueEmotion; label: string; emoji: string }> = [
  { id: 'neutral', label: 'Neutralnie', emoji: '😐' },
  { id: 'happy', label: 'Radośnie', emoji: '😄' },
  { id: 'angry', label: 'Złość', emoji: '😡' },
  { id: 'shock', label: 'Szok', emoji: '😱' },
  { id: 'sad', label: 'Smutek', emoji: '😢' },
  { id: 'whisper', label: 'Szept', emoji: '🤫' },
  { id: 'sarcastic', label: 'Sarkazm', emoji: '😏' },
  { id: 'panic', label: 'Panika', emoji: '😰' },
  { id: 'laugh', label: 'Śmiech', emoji: '🤣' },
  { id: 'serious', label: 'Poważnie', emoji: '🧐' },
];

const SFX_PADS: Array<{ id: BuiltinSfxId; label: string; color: string }> = [
  { id: 'vine-boom', label: 'Vine Boom', color: '#e11d48' },
  { id: 'whoosh', label: 'Whoosh', color: '#a855f7' },
  { id: 'beep-censor', label: 'Cenzura BEEP', color: '#f59e0b' },
  { id: 'pop', label: 'Pop', color: '#dc717a' },
  { id: 'door-knock', label: 'Pukanie', color: '#f59e0b' },
  { id: 'radio-static', label: 'Radio squelch', color: '#38bdf8' },
  { id: 'alert', label: 'Alarm', color: '#ef4444' },
  { id: 'rimshot', label: 'Ba-dum-tss', color: '#ec4899' },
  { id: 'ding', label: 'Ding!', color: '#22c55e' },
];

const BGM_OPTIONS: Array<{ id: BuiltinBgmId; label: string }> = [
  { id: 'none', label: 'Brak muzyki' },
  { id: 'lofi', label: 'Chill Lo-Fi (synth)' },
  { id: 'elevator', label: 'Winda / Bossa (synth)' },
  { id: 'tension', label: 'Napięcie / Thriller (synth)' },
  { id: 'action', label: 'Akcja / Pościg (synth)' },
  { id: 'ambient', label: 'Ambient Pad (synth)' },
  { id: 'custom', label: 'Własny plik MP3/WAV' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selectedCue,
  tab,
  onTabChange,
  isRecording,
  loudnessReading,
  measuringLoudness,
  onMeasureLoudness,
  onUpdateCue,
  onUpdateCueFx,
  onApplyFxToCharacter,
  onRecordCue,
  onUploadCueAudio,
  onAutoTrimCue,
  onAutoFitSpeed,
  onAutoMasterScene,
  onSelectTake,
  onDeleteTake,
  onPreviewCue,
  onUpdateProject,
  onUpdateMusic,
  onUpdateOrig,
  onUploadMusic,
  onAddBuiltinSfx,
  onPreviewSfx,
  onUploadSfx,
  commentAuthor = 'Reżyser',
}) => {
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const sfxInputRef = useRef<HTMLInputElement | null>(null);

  const [customPresets, setCustomPresets] = useState<CustomVoicePreset[]>(() => loadCustomVoicePresets());
  const [newPresetName, setNewPresetName] = useState('');

  const charMap = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);
  const activeChar = selectedCue ? charMap.get(selectedCue.characterId) : undefined;
  const activeTake = selectedCue?.takes.find((t) => t.id === selectedCue.activeTakeId);

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'cue', label: 'Kwestia', icon: Mic },
    { id: 'fx', label: 'Głos', icon: Wand2 },
    { id: 'mixer', label: 'Mikser', icon: Sliders },
    { id: 'sfx', label: 'SFX', icon: Sparkles },
  ];

  // SVG EQ curve preview
  const eqPath = useMemo(() => {
    if (!selectedCue) return '';
    const fx = selectedCue.voiceEffects;
    const pts = [
      [0, 32 - fx.eqLowDb * 2.1],
      [60, 32 - fx.eqLowDb * 2.2],
      [115, 32 - fx.eqMidDb * 2.2],
      [185, 32 - fx.eqHighDb * 2.2],
      [250, 32 - fx.eqAirDb * 2.2],
      [280, 32 - fx.eqAirDb * 2.2],
    ];
    return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${Math.max(4, Math.min(60, y)).toFixed(1)}`).join(' ');
  }, [selectedCue]);

  const duckPreviewPath = useMemo(() => {
    const curve = buildDuckCurve(
      10,
      [
        { start: 1.5, end: 4.5 },
        { start: 6.2, end: 8.2 },
      ],
      {
        amountDb: project.music.duckAmountDb,
        attackSec: project.music.duckAttackSec,
        releaseSec: project.music.duckReleaseSec,
        stepSec: 0.08,
      }
    );
    return curve.times
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${(t * 28).toFixed(1)},${(50 - curve.gains[i] * 38).toFixed(1)}`)
      .join(' ');
  }, [project.music]);

  const savePreset = () => {
    if (!selectedCue) return;
    const name = newPresetName.trim() || `Brzmienie ${customPresets.length + 1}`;
    const entry: CustomVoicePreset = {
      id: `vp-${Date.now().toString(36)}`,
      name: name.slice(0, 32),
      createdAt: Date.now(),
      effects: { ...selectedCue.voiceEffects },
    };
    const next = [entry, ...customPresets.filter((p) => p.name.toLowerCase() !== name.toLowerCase())].slice(0, 24);
    setCustomPresets(next);
    saveCustomVoicePresets(next);
    setNewPresetName('');
  };

  const deletePreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomVoicePresets(next);
  };

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[var(--bg-panel)]">
      {/* macOS Icon-Only Segmented Pill Tab Control */}
      <div className="shrink-0 p-2.5 pb-2">
        <div className="grid grid-cols-4 gap-0.5 rounded-2xl bg-overlay/[0.045] p-1 ring-1 ring-overlay/[0.06]">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => onTabChange(t.id)}
                aria-pressed={active}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[12px] font-semibold transition ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-[0_4px_14px_-4px_rgba(182,67,76,0.75)]'
                    : 'text-[var(--text-secondary)] hover:bg-overlay/[0.05] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5 text-xs">
        {/* === TAB 1: CUE / TAKES === */}
        {tab === 'cue' &&
          (!selectedCue ? (
            <div className="rounded-xl border border-dashed border-overlay/[0.085] p-5 text-center text-[var(--text-secondary)]">
              Kliknij kwestię na osi czasu lub w scenariuszu, aby ją edytować i nagrywać duble.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: activeChar?.color ?? '#f4f4f5' }}
                  />
                  <span className="font-bold text-[var(--text-primary)]">{activeChar?.name ?? 'Postać'}</span>
                  <span className="font-mono-tabular text-[12px] text-[var(--text-muted)]">
                    {selectedCue.startSec.toFixed(2)}s · {getCueEffectiveDuration(selectedCue).toFixed(2)}s
                  </span>
                </div>
                <button
                  onClick={() => onUpdateCue(selectedCue.id, { locked: !selectedCue.locked })}
                  title={selectedCue.locked ? 'Kwestia zablokowana — kliknij, aby odblokować' : 'Zablokuj kwestię przed przypadkową edycją'}
                  aria-label={selectedCue.locked ? 'Odblokuj kwestię' : 'Zablokuj kwestię'}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                    selectedCue.locked
                      ? 'border-amber-400/50 bg-amber-400/15 text-amber-300'
                      : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-overlay/[0.06] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {selectedCue.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                </button>
              </div>

              {/* Icon-Only Quick Action Strip: Record / Preview / Upload */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => onRecordCue(selectedCue.id)}
                  disabled={selectedCue.locked}
                  title={isRecording ? 'Zatrzymaj nagrywanie (R)' : 'Nagraj dubel (R)'}
                  aria-label={isRecording ? 'Zatrzymaj nagrywanie' : 'Nagraj dubel'}
                  className={`flex h-9 items-center justify-center rounded-xl transition disabled:opacity-40 ${
                    isRecording
                      ? 'bg-[var(--accent)] text-white shadow-[0_0_20px_rgba(244,63,94,0.45)]'
                      : 'border border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent-ink)] hover:bg-[var(--accent)]/28'
                  }`}
                >
                  <Mic className="h-4 w-4" />
                </button>
                <button
                  onClick={() => onPreviewCue(selectedCue.id)}
                  title="Odsłuchaj aktywną kwestię"
                  aria-label="Odsłuchaj kwestię"
                  className="flex h-9 items-center justify-center rounded-xl border border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--accent-text)] transition hover:border-[var(--accent)]/60 hover:bg-overlay/[0.07]"
                >
                  <Play className="h-4 w-4 fill-current" />
                </button>
                <button
                  onClick={() => audioInputRef.current?.click()}
                  disabled={selectedCue.locked}
                  title="Wgraj plik audio jako dubel"
                  aria-label="Wgraj plik audio"
                  className="flex h-9 items-center justify-center rounded-xl border border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-primary)] transition hover:border-[var(--accent)]/60 hover:bg-overlay/[0.07] disabled:opacity-40"
                >
                  <Upload className="h-4 w-4" />
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadCueAudio(selectedCue.id, f);
                    e.target.value = '';
                  }}
                />
              </div>

              {/* Multi-Take Selector (collapsible CapCut-style section) */}
              <details open className="group rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <summary className="mb-1.5 flex cursor-pointer list-none items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    Duble ({selectedCue.takes.length})
                  </span>
                  {activeTake && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onAutoTrimCue(selectedCue.id);
                      }}
                      title="Auto-trim ciszy na początku i końcu dubla"
                      aria-label="Auto-trim ciszy"
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent-hover)]/12 text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]/25"
                    >
                      <Scissors className="h-3 w-3" />
                    </button>
                  )}
                </summary>
                {selectedCue.takes.length === 0 ? (
                  <div className="text-[12px] text-[var(--text-muted)]">Brak własnych dubli — aktywny głos podglądu demo.</div>
                ) : (
                  <div className="space-y-1">
                    {selectedCue.takes.map((t) => {
                      const active = t.id === selectedCue.activeTakeId;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between rounded-lg border px-2 py-1.5 ${
                            active ? 'border-[var(--accent)] bg-[var(--accent)]/16' : 'border-overlay/[0.065] bg-overlay/[0.02]'
                          }`}
                        >
                          <button
                            onClick={() => onSelectTake(selectedCue.id, t.id)}
                            className="flex flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                                active ? 'border-[var(--accent)] bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'border-overlay/25'
                              }`}
                            >
                              {active && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <span className="font-semibold text-[var(--text-primary)]">{t.label}</span>
                            <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">{t.durationSec.toFixed(2)}s</span>
                          </button>
                          <button
                            onClick={() =>
                              onUpdateCue(selectedCue.id, {
                                takes: selectedCue.takes.map((x) =>
                                  x.id === t.id ? { ...x, starred: !x.starred } : x
                                ),
                              })
                            }
                            className={`rounded p-1 transition ${
                              t.starred ? 'text-amber-300' : 'text-[var(--text-muted)] hover:text-amber-200'
                            }`}
                            title={t.starred ? 'Usuń gwiazdkę' : 'Oznacz jako najlepszy dubel'}
                            aria-label="Oznacz jako najlepszy dubel"
                          >
                            <Star className={`h-3.5 w-3.5 ${t.starred ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            onClick={() => onDeleteTake(selectedCue.id, t.id)}
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-red-400"
                            aria-label="Usuń dubel"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </details>

              {/* Speaker & Emotion */}
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Postać</span>
                  <select
                    value={selectedCue.characterId}
                    disabled={selectedCue.locked}
                    onChange={(e) => onUpdateCue(selectedCue.id, { characterId: e.target.value })}
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-card)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-40"
                  >
                    {project.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.avatarEmoji} {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Emocja</span>
                  <select
                    value={selectedCue.emotion}
                    disabled={selectedCue.locked}
                    onChange={(e) => onUpdateCue(selectedCue.id, { emotion: e.target.value as CueEmotion })}
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-card)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-40"
                  >
                    {EMOTIONS.map((em) => (
                      <option key={em.id} value={em.id}>
                        {em.emoji} {em.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Dialogue Text */}
              <label className="block">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Tekst kwestii</span>
                  <span
                    className={`font-mono-tabular text-[12px] ${
                      computeCps(selectedCue.text, getCueEffectiveDuration(selectedCue)) > HIGH_CPS_THRESHOLD
                        ? 'text-amber-400'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {computeCps(selectedCue.text, getCueEffectiveDuration(selectedCue))} zn./s
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={selectedCue.text}
                  disabled={selectedCue.locked}
                  onChange={(e) => onUpdateCue(selectedCue.id, { text: e.target.value })}
                  className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-elevated)] p-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-40"
                />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[12px] text-[var(--text-muted)]">
                  <span className="font-mono-tabular">
                    {countWords(selectedCue.text)} słów · {selectedCue.text.trim().length} zn.
                  </span>
                  {!selectedCue.locked && (
                    <div className="flex items-center gap-1">
                      {hasWhitespaceIssue(selectedCue.text) && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCue(selectedCue.id, {
                              text: normalizePolishDialogueTypography(selectedCue.text),
                            })
                          }
                          className="rounded border border-overlay/[0.1] bg-overlay/[0.04] px-1.5 py-0.5 text-[12px] font-semibold text-[var(--accent-ink)] hover:border-[var(--accent)]"
                          title="Usuń podwójne spacje i odstępy przed interpunkcją"
                        >
                          Wyczyść spacje
                        </button>
                      )}
                      {isLongSubtitleLine(selectedCue.text) && splitLongCueText(selectedCue.text) && (
                        <button
                          type="button"
                          onClick={() => {
                            const parts = splitLongCueText(selectedCue.text);
                            if (parts) {
                              onUpdateCue(selectedCue.id, { text: `${parts[0]}\n${parts[1]}` });
                            }
                          }}
                          className="flex items-center gap-0.5 rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[12px] font-semibold text-amber-200 hover:bg-amber-500/20"
                          title="Złam długą kwestię na dwie naturalne linie napisów"
                        >
                          <Scissors className="h-2.5 w-2.5" /> Złam na 2 linie
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </label>

              {/* Alt language */}
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                  Drugi język ({project.altLanguageCode.toUpperCase()})
                </span>
                <input
                  type="text"
                  value={selectedCue.textAlt ?? ''}
                  disabled={selectedCue.locked}
                  placeholder="Opcjonalne tłumaczenie do dual-SRT…"
                  onChange={(e) => onUpdateCue(selectedCue.id, { textAlt: e.target.value })}
                  className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-40"
                />
              </label>

              {/* Timing / Trim / Fade */}
              <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Start (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      disabled={selectedCue.locked}
                      value={Number(selectedCue.startSec.toFixed(2))}
                      onChange={(e) => onUpdateCue(selectedCue.id, { startSec: Math.max(0, Number(e.target.value) || 0) })}
                      className="font-mono-tabular w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Czas trwania (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      disabled={selectedCue.locked}
                      value={Number(selectedCue.durationSec.toFixed(2))}
                      onChange={(e) => onUpdateCue(selectedCue.id, { durationSec: Math.max(0.3, Number(e.target.value) || 0.3) })}
                      className="font-mono-tabular w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                    />
                  </label>
                </div>

                <label className="block">
                  <div className="flex justify-between text-[12px] text-[var(--text-secondary)]">
                    <span>Głośność klipu</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{Math.round(selectedCue.clipGain * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.05}
                    value={selectedCue.clipGain}
                    onChange={(e) => onUpdateCue(selectedCue.id, { clipGain: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <div className="flex justify-between text-[12px] text-[var(--text-secondary)]">
                      <span>Fade In</span>
                      <span className="font-mono-tabular">{selectedCue.fadeInSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      value={selectedCue.fadeInSec}
                      onChange={(e) => onUpdateCue(selectedCue.id, { fadeInSec: Number(e.target.value) })}
                      className="studio-range w-full"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between text-[12px] text-[var(--text-secondary)]">
                      <span>Fade Out</span>
                      <span className="font-mono-tabular">{selectedCue.fadeOutSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      value={selectedCue.fadeOutSec}
                      onChange={(e) => onUpdateCue(selectedCue.id, { fadeOutSec: Number(e.target.value) })}
                      className="studio-range w-full"
                    />
                  </label>
                </div>
              </div>

              {/* Review Status & Lip-Sync Auto-Fit */}
              <div className="space-y-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-2.5">
                <div className="flex items-center justify-between text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                  <span>Status kwestii</span>
                  {onAutoFitSpeed && selectedCue.takes.length > 0 && (
                    <button
                      onClick={() => onAutoFitSpeed(selectedCue.id)}
                      className="rounded border border-overlay/35 bg-[var(--accent)]/16 px-1.5 py-0.5 text-[12px] font-bold text-[var(--text-primary)] normal-case hover:bg-[var(--text-primary)]/22"
                      title="Dopasuj tempo dubla do długości okna bez zmiany wysokości głosu"
                    >
                      Auto-Fit tempo
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1 text-[12px]">
                  {(
                    [
                      { id: 'todo', label: 'Brak' },
                      { id: 'review', label: 'Sprawdź' },
                      { id: 'retake', label: 'Popraw' },
                      { id: 'approved', label: 'OK' },
                    ] as const
                  ).map((st) => {
                    const cur = selectedCue.reviewStatus ?? (selectedCue.takes.length > 0 ? 'review' : 'todo');
                    const active = cur === st.id;
                    return (
                      <button
                        key={st.id}
                        onClick={() => onUpdateCue(selectedCue.id, { reviewStatus: st.id })}
                        className={`rounded-md border py-1 font-bold transition ${
                          active
                            ? st.id === 'approved'
                              ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                              : st.id === 'retake'
                              ? 'border-rose-400/60 bg-rose-500/22 text-rose-200'
                              : st.id === 'review'
                              ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                              : 'border-overlay/45 bg-[var(--text-primary)]/16 text-[var(--text-primary)]'
                            : 'border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Wskazówka aktorska (Prompter)</span>
                <input
                  type="text"
                  value={selectedCue.voiceNote ?? ''}
                  placeholder="Np. cicho, ironicznie, przyspiesz…"
                  onChange={(e) => onUpdateCue(selectedCue.id, { voiceNote: e.target.value })}
                  className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Notatka reżyserska</span>
                <input
                  type="text"
                  value={selectedCue.collabNote ?? ''}
                  placeholder="Np. powtórzyć końcówkę zdania…"
                  onChange={(e) => onUpdateCue(selectedCue.id, { collabNote: e.target.value })}
                  className="w-full rounded-lg border border-overlay/[0.08] bg-overlay/[0.03] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <CueCommentsSection
                cue={selectedCue}
                authorName={commentAuthor}
                onUpdateCue={onUpdateCue}
                compact
              />
            </>
          ))}

        {/* === TAB 2: VOICE DSP / FX === */}
        {tab === 'fx' &&
          (!selectedCue ? (
            <div className="rounded-xl border border-dashed border-overlay/[0.085] p-5 text-center text-[var(--text-secondary)]">
              Zaznacz kwestię, aby edytować łańcuch DSP i zmianę głosu.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => onUpdateCueFx(selectedCue.id, { bypass: !selectedCue.voiceEffects.bypass })}
                  className={`rounded-lg border px-2.5 py-1 text-[12px] font-bold ${
                    selectedCue.voiceEffects.bypass
                      ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                      : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {selectedCue.voiceEffects.bypass ? 'A/B: DRY (Bypass)' : 'A/B: WET (DSP Włączony)'}
                </button>
                <button
                  onClick={() => onApplyFxToCharacter(selectedCue.characterId, selectedCue.voiceEffects)}
                  className="rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-hover)]/12 px-2 py-1 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/20"
                  title="Zastosuj te ustawienia do wszystkich kwestii tej postaci"
                >
                  Cała postać
                </button>
              </div>

              {/* Built-in Preset Grid */}
              <div>
                <div className="mb-1.5 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Presety głosu (17)</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(VOICE_PRESETS) as VoicePresetId[]).map((id) => {
                    const p = VOICE_PRESETS[id];
                    const active = selectedCue.voiceEffects.presetId === id;
                    return (
                      <button
                        key={id}
                        onClick={() => onUpdateCueFx(selectedCue.id, cloneVoicePreset(id))}
                        className={`rounded-lg border px-2 py-1.5 text-left text-[12px] font-semibold transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--text-primary)]/16 text-[var(--text-primary)]'
                            : 'border-overlay/[0.065] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                        title={p.desc}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive SVG EQ Curve */}
              <div className="rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
                  <span>Korektor 4-pasmowy (EQ)</span>
                  <button
                    onClick={() => onUpdateCueFx(selectedCue.id, { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, eqAirDb: 0 })}
                    className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> Reset
                  </button>
                </div>
                <svg viewBox="0 0 280 64" className="mb-2 h-16 w-full rounded bg-[var(--bg-panel)]">
                  <line x1="0" y1="32" x2="280" y2="32" stroke="var(--border-strong)" strokeDasharray="3 3" />
                  <path d={eqPath} fill="none" stroke="var(--text-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  <text x="10" y="58" fill="var(--text-muted)" fontSize="12">150 Hz</text>
                  <text x="95" y="58" fill="var(--text-muted)" fontSize="12">380 Hz</text>
                  <text x="165" y="58" fill="var(--text-muted)" fontSize="12">3.3 kHz</text>
                  <text x="236" y="58" fill="var(--text-muted)" fontSize="12">Air</text>
                </svg>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {[
                    { k: 'eqLowDb' as const, label: 'Dół (150 Hz)', min: -9, max: 9 },
                    { k: 'eqMidDb' as const, label: 'Środek (380 Hz)', min: -9, max: 9 },
                    { k: 'eqHighDb' as const, label: 'Prezencja (3.3k)', min: -9, max: 9 },
                    { k: 'eqAirDb' as const, label: 'Powietrze (10k)', min: -6, max: 8 },
                  ].map((b) => (
                    <label key={b.k}>
                      <div className="flex justify-between text-[12px] text-[var(--text-secondary)]">
                        <span>{b.label}</span>
                        <span className="font-mono-tabular text-[var(--text-primary)]">
                          {selectedCue.voiceEffects[b.k] > 0 ? '+' : ''}
                          {selectedCue.voiceEffects[b.k].toFixed(1)} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min={b.min}
                        max={b.max}
                        step={0.5}
                        value={selectedCue.voiceEffects[b.k]}
                        onChange={(e) => onUpdateCueFx(selectedCue.id, { [b.k]: Number(e.target.value) })}
                        className="studio-range studio-range-cyan w-full"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Pitch / Speed / Gain */}
              <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <label className="block">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">Wysokość głosu (Pitch OLA)</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {selectedCue.voiceEffects.pitchSemitones > 0 ? '+' : ''}
                      {selectedCue.voiceEffects.pitchSemitones} półt.
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={selectedCue.voiceEffects.pitchSemitones}
                    onChange={(e) => onUpdateCueFx(selectedCue.id, { pitchSemitones: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">Tempo (Speed)</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{selectedCue.voiceEffects.speed.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.5}
                    step={0.02}
                    value={selectedCue.voiceEffects.speed}
                    onChange={(e) => onUpdateCueFx(selectedCue.id, { speed: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">Wzmocnienie (Pre-Gain)</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">{selectedCue.voiceEffects.gain.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    value={selectedCue.voiceEffects.gain}
                    onChange={(e) => onUpdateCueFx(selectedCue.id, { gain: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                </label>
              </div>

              {/* Filter + Echo + Reverb */}
              <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Filtr charakteru</span>
                    <select
                      value={selectedCue.voiceEffects.filterMode}
                      onChange={(e) => onUpdateCueFx(selectedCue.id, { filterMode: e.target.value as VoiceFilterMode })}
                      className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                    >
                      <option value="none">Brak (naturalny)</option>
                      <option value="phone">Telefon</option>
                      <option value="megaphone">Megafon</option>
                      <option value="radio">Radio policyjne</option>
                      <option value="robot">Robot (Ring-Mod)</option>
                      <option value="muffled">Za ścianą</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Przestrzeń (Reverb)</span>
                    <select
                      value={selectedCue.voiceEffects.reverbRoom}
                      onChange={(e) => onUpdateCueFx(selectedCue.id, { reverbRoom: e.target.value as ReverbRoom })}
                      className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                    >
                      {(Object.keys(REVERB_ROOMS) as ReverbRoom[]).map((r) => (
                        <option key={r} value={r}>
                          {REVERB_ROOMS[r].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">Pogłos (Reverb)</span>
                    <span className="font-mono-tabular">{Math.round(selectedCue.voiceEffects.reverbAmount * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.85}
                    step={0.02}
                    value={selectedCue.voiceEffects.reverbAmount}
                    onChange={(e) => onUpdateCueFx(selectedCue.id, { reverbAmount: Number(e.target.value) })}
                    className="studio-range studio-range-cyan w-full"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">Echo / Delay</span>
                    <span className="font-mono-tabular">{Math.round(selectedCue.voiceEffects.echoAmount * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.85}
                    step={0.02}
                    value={selectedCue.voiceEffects.echoAmount}
                    onChange={(e) => onUpdateCueFx(selectedCue.id, { echoAmount: Number(e.target.value) })}
                    className="studio-range studio-range-cyan w-full"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[12px]">
                  {[
                    { k: 'noiseGate' as const, label: 'Bramka szumów' },
                    { k: 'deEsser' as const, label: 'De-Esser (s/sz)' },
                    { k: 'compressor' as const, label: 'Kompresor 2×' },
                    { k: 'normalize' as const, label: 'Wyrównanie RMS' },
                    { k: 'subLayer' as const, label: 'Sub-oktawa (−12)' },
                  ].map((opt) => (
                    <label key={opt.k} className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedCue.voiceEffects[opt.k])}
                        onChange={(e) => onUpdateCueFx(selectedCue.id, { [opt.k]: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Custom Voice Bank */}
              <div className="rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
                <div className="mb-1.5 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Twój bank brzmień</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Nazwa (np. Szef telefon)…"
                    className="flex-1 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    onClick={savePreset}
                    className="flex items-center gap-1 rounded-lg bg-[var(--text-primary)] px-2.5 py-1 font-bold text-[var(--bg-canvas)]"
                  >
                    <Save className="h-3 w-3" /> Zapisz
                  </button>
                </div>
                {customPresets.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {customPresets.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded-lg border border-overlay/[0.065] bg-[var(--bg-card)] px-2 py-1">
                        <button
                          onClick={() => onUpdateCueFx(selectedCue.id, { ...p.effects })}
                          className="flex-1 text-left font-medium text-[var(--text-primary)] hover:text-[var(--text-primary)]"
                        >
                          {p.name}
                        </button>
                        <button
                          onClick={() => deletePreset(p.id)}
                          className="p-0.5 text-[var(--text-muted)] hover:text-red-400"
                          aria-label="Usuń preset"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ))}

        {/* === TAB 3: MIXER / MUSIC / LUFS === */}
        {tab === 'mixer' && (
          <>
            {/* Master Loudness */}
            <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                  <Activity className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  Master & Głośność (LUFS)
                </span>
                <div className="flex items-center gap-1">
                  {onAutoMasterScene && (
                    <button
                      onClick={onAutoMasterScene}
                      className="rounded-md bg-[var(--text-primary)] px-2 py-0.5 text-[12px] font-bold text-[var(--bg-canvas)] hover:bg-white"
                      title="Wyrównaj głośność wszystkich aktorów, włącz kompresor/de-esser/gate i ustaw -14 LUFS"
                    >
                      Auto-Master
                    </button>
                  )}
                  <button
                    onClick={onMeasureLoudness}
                    disabled={measuringLoudness}
                    className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent-hover)]/14 px-2 py-0.5 text-[12px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]/24 disabled:opacity-50"
                  >
                    {measuringLoudness ? 'Mierzę…' : 'Zmierz mix'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--bg-panel)] p-2 font-mono-tabular">
                <div>
                  <div className="text-[12px] uppercase text-[var(--text-muted)]">Poziom LUFS</div>
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    {loudnessReading ? formatLufs(loudnessReading.lufs) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] uppercase text-[var(--text-muted)]">Peak (dBFS)</div>
                  <div
                    className={`text-sm font-bold ${
                      loudnessReading && loudnessReading.peakDb > -0.5 ? 'text-red-400' : 'text-emerald-300'
                    }`}
                  >
                    {loudnessReading ? formatDb(loudnessReading.peakDb) : '—'}
                  </div>
                </div>
              </div>

              <label className="block">
                <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Cel normalizacji (ITU-R BS.1770)</span>
                <select
                  value={project.targetLufs === null ? 'off' : String(project.targetLufs)}
                  onChange={(e) =>
                    onUpdateProject({ targetLufs: e.target.value === 'off' ? null : Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-[var(--text-primary)]"
                >
                  <option value="-14">−14 LUFS (YouTube / TikTok / Spotify)</option>
                  <option value="-16">−16 LUFS (Podcast / Web)</option>
                  <option value="-23">−23 LUFS (EBU R128 Telewizja / Kino)</option>
                  <option value="off">Wyłączona (surowy mix)</option>
                </select>
              </label>

              <label className="block">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-secondary)]">Master Gain</span>
                  <span className="font-mono-tabular text-[var(--text-primary)]">{Math.round(project.masterGain * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={project.masterGain}
                  onChange={(e) => onUpdateProject({ masterGain: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[12px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={project.demoAudioEnabled}
                  onChange={(e) => onUpdateProject({ demoAudioEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                <span>Syntetyzuj głos demo dla nienagranych kwestii</span>
              </label>
            </div>

            {/* Original Video Audio */}
            <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
              <div className="flex items-center gap-1.5 font-bold text-cyan-200">
                <Volume2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                Oryginalne audio wideo (M&E)
              </div>
              <label className="block">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-secondary)]">Głośność oryginału</span>
                  <span className="font-mono-tabular text-[var(--accent-text)]">{Math.round(project.originalAudio.volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={project.originalAudio.volume}
                  onChange={(e) => onUpdateOrig({ volume: Number(e.target.value) })}
                  className="studio-range studio-range-cyan w-full"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={project.originalAudio.vocalCut}
                  onChange={(e) => onUpdateOrig({ vocalCut: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                <span>Redukcja wokalu (L−R M&E karaoke)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={project.originalAudio.duckUnderDub}
                  onChange={(e) => onUpdateOrig({ duckUnderDub: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                <span>Ściszaj oryginał pod dubbingiem (−{project.originalAudio.duckAmountDb} dB)</span>
              </label>
            </div>

            {/* Music Bed + Ducking */}
            <div className="space-y-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-card)] p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-emerald-200">
                  <Music className="h-3.5 w-3.5 text-emerald-400" />
                  Muzyka i Ducking
                </span>
                <button
                  onClick={() => bgmInputRef.current?.click()}
                  className="rounded border border-emerald-500/40 bg-emerald-500/12 px-2 py-0.5 text-[12px] font-semibold text-emerald-300"
                >
                  Wgraj MP3/WAV
                </button>
                <input
                  ref={bgmInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadMusic(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <select
                value={project.music.id}
                onChange={(e) => onUpdateMusic({ id: e.target.value as BuiltinBgmId })}
                className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-[var(--text-primary)]"
              >
                {BGM_OPTIONS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>

              <label className="block">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-secondary)]">Głośność podkładu</span>
                  <span className="font-mono-tabular text-emerald-300">{Math.round(project.music.volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.02}
                  value={project.music.volume}
                  onChange={(e) => onUpdateMusic({ volume: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={project.music.duckingEnabled}
                  onChange={(e) => onUpdateMusic({ duckingEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                <span>Automatyczny ducking pod mowę</span>
              </label>

              {project.music.duckingEnabled && (
                <div className="space-y-1.5 rounded-lg bg-[var(--bg-panel)] p-2">
                  <svg viewBox="0 0 280 56" className="h-12 w-full">
                    <rect x="42" y="0" width="84" height="56" fill="#dc717a14" />
                    <rect x="174" y="0" width="56" height="56" fill="#dc717a14" />
                    <path d={duckPreviewPath} fill="none" stroke="var(--text-primary)" strokeWidth="2.2" />
                    <text x="64" y="50" fill="#dc717a" fontSize="8">mowa</text>
                    <text x="188" y="50" fill="#dc717a" fontSize="8">mowa</text>
                  </svg>
                  <div className="flex gap-1">
                    {DUCK_PRESETS.map((dp) => (
                      <button
                        key={dp.id}
                        onClick={() =>
                          onUpdateMusic({
                            duckAmountDb: dp.amountDb,
                            duckAttackSec: dp.attackSec,
                            duckReleaseSec: dp.releaseSec,
                          })
                        }
                        className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-card)] py-1 text-[12px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)]"
                      >
                        {dp.label}
                      </button>
                    ))}
                  </div>
                  <label className="block">
                    <div className="flex justify-between text-[12px] text-[var(--text-secondary)]">
                      <span>Głębokość ściszenia</span>
                      <span className="font-mono-tabular">−{project.music.duckAmountDb} dB</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={30}
                      step={1}
                      value={project.music.duckAmountDb}
                      onChange={(e) => onUpdateMusic({ duckAmountDb: Number(e.target.value) })}
                      className="studio-range w-full"
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        )}

        {/* === TAB 4: SFX PADS === */}
        {tab === 'sfx' && (
          <>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Kliknij pad, aby odsłuchać, lub <strong className="text-[var(--text-primary)]">+ Oś</strong>, aby wrzucić efekt dźwiękowy w miejscu kursora.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {SFX_PADS.map((pad) => (
                <div
                  key={pad.id}
                  className="flex flex-col gap-1.5 rounded-xl border bg-[var(--bg-card)] p-2"
                  style={{ borderColor: `${pad.color}55` }}
                >
                  <button
                    onClick={() => onPreviewSfx(pad.id)}
                    className="flex items-center gap-1.5 text-left font-bold text-[var(--text-primary)] hover:brightness-125"
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: pad.color }} />
                    <span className="truncate">{pad.label}</span>
                  </button>
                  <button
                    onClick={() => onAddBuiltinSfx(pad.id, pad.label)}
                    className="rounded-lg py-1 text-[12px] font-bold text-[#080405] hover:brightness-110"
                    style={{ backgroundColor: pad.color }}
                  >
                    + Wrzuć na oś
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={() => sfxInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] py-3 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
            >
              <Upload className="h-4 w-4" /> Wgraj własny efekt SFX (WAV/MP3)
            </button>
            <input
              ref={sfxInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadSfx(f);
                e.target.value = '';
              }}
            />
          </>
        )}
      </div>
    </aside>
  );
};

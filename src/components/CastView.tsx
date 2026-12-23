import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ImagePlus,
  Mic,
  Plus,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type { DubCharacter, DubbingProject, VoicePresetId } from '../types/dubbing';
import { VOICE_PRESETS, cloneVoicePreset } from '../lib/voicePresets';
import { renderDemoBabble, getAudioContext } from '../lib/audioEngine';
import { formatClock, getCueEffectiveDuration } from '../lib/timecode';
import { compressAvatarFileToDataUrl, loadCustomAvatarMap, saveCustomAvatar } from '../lib/avatarStore';
import { downloadRolePack } from '../lib/rolePack';
import { buildCastDiscordSummary } from '../lib/scriptStats';
import { CharacterAvatar } from './CharacterAvatar';

interface CastViewProps {
  project: DubbingProject;
  onAddCharacter: () => void;
  onUpdateCharacter: (charId: string, patch: Partial<DubCharacter>) => void;
  onDeleteCharacter: (charId: string) => void;
  onApplyPresetToCharCues: (charId: string, presetId: VoicePresetId) => void;
  onJumpToNextUnrecorded: (charId: string) => void;
  onOpenCasting?: () => void;
  syncedAvatars?: Record<string, string>;
  onSyncCharacterAvatar?: (seriesId: string, characterNameOrKey: string, avatarUrl: string | undefined) => void;
}

const EMOJI_CHOICES = ['🎙️', '😅', '😤', '😎', '📻', '🎭', '🧠', '👮', '🤖', '👻', '🐱', '🦊', '🔥', '👩‍💼', '👨‍🔧', '🧙'];

export const CastView: React.FC<CastViewProps> = ({
  project,
  onAddCharacter,
  onUpdateCharacter,
  onDeleteCharacter,
  onApplyPresetToCharCues,
  onJumpToNextUnrecorded,
  onOpenCasting,
  syncedAvatars,
  onSyncCharacterAvatar,
}) => {
  const [localAvatars, setLocalAvatars] = useState<Record<string, string>>(() => loadCustomAvatarMap());
  const [castQuery, setCastQuery] = useState('');
  const [castSort, setCastSort] = useState<'default' | 'cues-desc' | 'pct-asc' | 'name'>('default');
  const [copiedCast, setCopiedCast] = useState(false);
  const customAvatars = { ...localAvatars, ...(syncedAvatars ?? {}) };
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const avatarTargetRef = useRef<{ charId: string; charName: string } | null>(null);

  const allMuted = project.characters.length > 0 && project.characters.every((c) => c.muted);

  const displayedCharacters = useMemo(() => {
    const q = castQuery.trim().toLocaleLowerCase('pl-PL');
    const list = project.characters.filter((ch) => {
      if (!q) return true;
      return `${ch.name} ${ch.role} ${ch.actorName ?? ''}`.toLocaleLowerCase('pl-PL').includes(q);
    });
    if (castSort === 'cues-desc') {
      return [...list].sort(
        (a, b) =>
          project.cues.filter((c) => c.characterId === b.id).length -
          project.cues.filter((c) => c.characterId === a.id).length
      );
    }
    if (castSort === 'pct-asc') {
      const pctOf = (id: string) => {
        const cs = project.cues.filter((c) => c.characterId === id);
        return cs.length ? cs.filter((c) => c.takes.length > 0).length / cs.length : 1;
      };
      return [...list].sort((a, b) => pctOf(a.id) - pctOf(b.id));
    }
    if (castSort === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
    }
    return list;
  }, [project.characters, project.cues, castQuery, castSort]);

  const handleAvatarFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = avatarTargetRef.current;
    avatarTargetRef.current = null;
    if (!file || !target) return;
    try {
      const dataUrl = await compressAvatarFileToDataUrl(file, 192);
      const nextMap = saveCustomAvatar(target.charName, dataUrl);
      setLocalAvatars(nextMap);
      onUpdateCharacter(target.charId, { avatarUrl: dataUrl });
      if (project.seriesId && onSyncCharacterAvatar) {
        onSyncCharacterAvatar(project.seriesId, target.charName, dataUrl);
      }
    } catch {
      /* ignore invalid image */
    }
  };

  const auditionVoice = (ch: DubCharacter) => {
    try {
      const ctx = getAudioContext();
      const buf = renderDemoBabble(`Siema, tu ${ch.name}! Próba mikrofonu.`, 2.1, ch.demoPitchHz, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch {
      /* ignore autoplay error */
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#070a11] p-4 sm:p-6">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarFilePicked}
      />
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Obsada i Role Głosowe</h2>
            <p className="text-sm text-[#a1a1aa]">
              Każda postać ma własną ścieżkę na osi czasu, kolor, panoramę stereo i domyślny preset efektów DSP.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {project.characters.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const md = buildCastDiscordSummary(project);
                    try {
                      await navigator.clipboard.writeText(md);
                      setCopiedCast(true);
                      window.setTimeout(() => setCopiedCast(false), 1800);
                    } catch {
                      /* ignore */
                    }
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-[#e4e4e7] hover:border-[#818cf8]/50 hover:text-white"
                  title="Skopiuj listę obsady i postęp nagrań jako Markdown na Discorda"
                >
                  {copiedCast ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-[#a7b2ff]" />}
                  {copiedCast ? 'Skopiowano!' : 'Obsada na Discorda'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextMuted = !allMuted;
                    for (const ch of project.characters) {
                      onUpdateCharacter(ch.id, { muted: nextMuted });
                    }
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-[#d4d4d8] hover:text-white"
                  title={allMuted ? 'Odmutuj wszystkie postacie' : 'Wycisz wszystkie postacie'}
                >
                  {allMuted ? <Volume2 className="h-3.5 w-3.5 text-emerald-300" /> : <VolumeX className="h-3.5 w-3.5 text-[#818cf8]" />}
                  {allMuted ? 'Odmutuj wszystkie' : 'Wycisz wszystkie'}
                </button>
              </>
            )}
            {onOpenCasting && (
              <button
                onClick={onOpenCasting}
                className="flex items-center gap-2 rounded-xl border border-[#ff3366]/45 bg-[#ff3366]/15 px-3.5 py-2 text-sm font-bold text-[#ff9bb2] hover:bg-[#ff3366]/25"
              >
                <Wand2 className="h-4 w-4" /> Casting głosów (%)
              </button>
            )}
            <button
              onClick={onAddCharacter}
              className="comic-badge flex items-center gap-2 rounded-xl bg-[#f4f4f5] px-4 py-2 text-sm font-bold text-[#070a11] hover:brightness-105"
            >
              <Plus className="h-4 w-4" /> Dodaj postać
            </button>
          </div>
        </div>

        {project.characters.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7a85]" />
              <input
                value={castQuery}
                onChange={(e) => setCastQuery(e.target.value)}
                placeholder="Szukaj postaci, roli, aktora…"
                className="w-60 rounded-xl border border-white/[0.08] bg-[#0e121c] py-1.5 pr-3 pl-8 text-xs text-white focus:border-[#818cf8] focus:outline-none"
              />
            </div>
            <select
              value={castSort}
              onChange={(e) => setCastSort(e.target.value as typeof castSort)}
              className="rounded-xl border border-white/[0.08] bg-[#0e121c] px-3 py-1.5 text-xs text-white"
            >
              <option value="default">Kolejność domyślna</option>
              <option value="cues-desc">Najwięcej kwestii</option>
              <option value="pct-asc">Najmniej nagrane (%)</option>
              <option value="name">Alfabetycznie (A–Z)</option>
            </select>
            <span className="text-xs text-[#9e8286]">
              Wyświetlono: <strong className="text-white">{displayedCharacters.length}</strong>/{project.characters.length}
            </span>
          </div>
        )}

        {project.characters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.085] bg-[#0e121c] p-12 text-center">
            <p className="text-sm font-semibold text-[#e4e4e7]">Brak postaci w projekcie</p>
            <p className="mt-1 text-xs text-[#a1a1aa]">
              Dodaj pierwszą postać przyciskiem powyżej albo zaimportuj napisy SRT/VTT/TXT w zakładce Scenariusz.
            </p>
          </div>
        ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {displayedCharacters.map((ch) => {
            const cues = project.cues.filter((c) => c.characterId === ch.id);
            const recCount = cues.filter((c) => c.takes.length > 0).length;
            const totalSec = cues.reduce((s, c) => s + getCueEffectiveDuration(c), 0);
            const pct = cues.length ? Math.round((recCount / cues.length) * 100) : 0;

            return (
              <div
                key={ch.id}
                className="flex flex-col gap-3 rounded-2xl border border-white/[0.065] bg-[#131926] p-4 shadow-lg"
                style={{ borderTop: `4px solid ${ch.color}` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        avatarTargetRef.current = { charId: ch.id, charName: ch.name };
                        avatarInputRef.current?.click();
                      }}
                      title="Kliknij, aby wgrać własny obrazek postaci"
                      className="group relative shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#818cf8]"
                    >
                      <CharacterAvatar
                        name={ch.name}
                        color={ch.color}
                        avatarUrl={ch.avatarUrl}
                        customAvatars={customAvatars}
                        size="xl"
                        rounded="2xl"
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/55 opacity-0 transition group-hover:opacity-100">
                        <ImagePlus className="h-4 w-4 text-white" />
                      </span>
                    </button>
                    <div>
                      <input
                        value={ch.name}
                        onChange={(e) => onUpdateCharacter(ch.id, { name: e.target.value })}
                        className="w-36 rounded bg-transparent text-base font-bold text-white hover:bg-[#24242c] focus:bg-[#24242c] focus:px-1.5 focus:outline-none"
                      />
                      <input
                        value={ch.role}
                        placeholder="Opis roli…"
                        onChange={(e) => onUpdateCharacter(ch.id, { role: e.target.value })}
                        className="block w-40 rounded bg-transparent text-xs text-[#a1a1aa] hover:bg-[#24242c] focus:bg-[#24242c] focus:px-1.5 focus:outline-none"
                      />
                      <input
                        value={ch.actorName ?? ''}
                        placeholder="Aktor (nick)…"
                        onChange={(e) => onUpdateCharacter(ch.id, { actorName: e.target.value })}
                        className="mt-0.5 block w-40 rounded bg-transparent text-[10px] font-semibold text-emerald-300/90 placeholder:text-[#6e5257] hover:bg-[#24242c] focus:bg-[#24242c] focus:px-1.5 focus:outline-none"
                        title="Stały aktor przypisany do tej postaci"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="color"
                      value={ch.color}
                      onChange={(e) => onUpdateCharacter(ch.id, { color: e.target.value })}
                      className="h-7 w-7 cursor-pointer rounded-lg border border-white/[0.085] bg-transparent p-0.5"
                      title="Kolor ścieżki"
                    />
                    {project.characters.length > 1 && (
                      <button
                        onClick={() => onDeleteCharacter(ch.id)}
                        className="rounded-lg p-1.5 text-[#7a7a85] hover:bg-red-500/15 hover:text-red-400"
                        title="Usuń postać"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress stats */}
                <div className="rounded-xl bg-[#0e131e] p-2.5 text-xs">
                  <div className="mb-1.5 flex items-center justify-between text-[#d4d4d8]">
                    <span>
                      Nagrane: <strong className="text-white">{recCount}/{cues.length}</strong>
                    </span>
                    <span className="font-mono-tabular text-[#f4f4f5]">{formatClock(totalSec)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#321820]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: ch.color }}
                    />
                  </div>
                </div>

                {/* Emoji picker */}
                <div className="flex flex-wrap gap-1">
                  {EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      onClick={() => onUpdateCharacter(ch.id, { avatarEmoji: em })}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-sm ${
                        ch.avatarEmoji === em ? 'bg-[#e11d48]/28 ring-1 ring-[#818cf8]' : 'bg-[#212128] hover:bg-[#351922]'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>

                {/* Default voice preset */}
                <label className="block text-xs">
                  <span className="mb-1 block text-[10px] font-semibold uppercase text-[#a1a1aa]">Domyślny preset głosu</span>
                  <select
                    value={ch.defaultVoicePreset}
                    onChange={(e) => onUpdateCharacter(ch.id, { defaultVoicePreset: e.target.value as VoicePresetId })}
                    className="w-full rounded-lg border border-white/[0.08] bg-[#0e131e] px-2 py-1.5 text-white"
                  >
                    {(Object.keys(VOICE_PRESETS) as VoicePresetId[]).map((id) => (
                      <option key={id} value={id}>
                        {VOICE_PRESETS[id].label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3 text-[11px]">
                  <label>
                    <div className="flex justify-between text-[#a1a1aa]">
                      <span>Panorama (Pan)</span>
                      <span className="font-mono-tabular text-white">
                        {ch.pan === 0 ? 'C' : ch.pan < 0 ? `L${Math.round(-ch.pan * 100)}` : `R${Math.round(ch.pan * 100)}`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={ch.pan}
                      onChange={(e) => onUpdateCharacter(ch.id, { pan: Number(e.target.value) })}
                      className="studio-range w-full"
                    />
                  </label>
                  <label>
                    <div className="flex justify-between text-[#a1a1aa]">
                      <span>Ton demo (Hz)</span>
                      <span className="font-mono-tabular text-white">{ch.demoPitchHz} Hz</span>
                    </div>
                    <input
                      type="range"
                      min={85}
                      max={420}
                      step={5}
                      value={ch.demoPitchHz}
                      onChange={(e) => onUpdateCharacter(ch.id, { demoPitchHz: Number(e.target.value) })}
                      className="studio-range studio-range-cyan w-full"
                    />
                  </label>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-4 gap-1.5 pt-1 text-[11px]">
                  <button
                    onClick={() => auditionVoice(ch)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#212128] py-1.5 font-semibold text-[#e4e4e7] hover:border-[#818cf8]"
                    title="Odsłuchaj próbkę syntezatora dla tej postaci"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-[#818cf8]" /> Test
                  </button>
                  <button
                    onClick={() => {
                      cloneVoicePreset(ch.defaultVoicePreset);
                      onApplyPresetToCharCues(ch.id, ch.defaultVoicePreset);
                    }}
                    className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#212128] py-1.5 font-semibold text-[#e4e4e7] hover:border-[#818cf8]"
                    title="Zastosuj preset do wszystkich kwestii tej postaci"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-[#f4f4f5]" /> Preset
                  </button>
                  <button
                    onClick={() => downloadRolePack(project, ch)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#212128] py-1.5 font-semibold text-[#e4e4e7] hover:border-[#34d399]"
                    title="Pobierz Paczkę roli (.txt) gotową na telefon aktora"
                  >
                    <Download className="h-3.5 w-3.5 text-[#34d399]" /> Rola
                  </button>
                  <button
                    onClick={() => onJumpToNextUnrecorded(ch.id)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-[#e11d48]/45 bg-[#e11d48]/12 py-1.5 font-semibold text-[#fecdd3] hover:bg-[#e11d48]/25"
                    title="Skocz do następnej nienagranej kwestii tej roli"
                  >
                    <Mic className="h-3.5 w-3.5" /> Nagraj
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
};

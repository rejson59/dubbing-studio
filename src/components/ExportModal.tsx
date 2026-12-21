import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileAudio,
  FileCode2,
  Film,
  Layers,
  Loader2,
  Subtitles,
  X,
} from 'lucide-react';
import type { DubbingProject } from '../types/dubbing';
import { exportToRecordingScriptTxt, exportToSrt, exportToVtt } from '../lib/transcript';
import {
  audioBufferToWavBlob,
  mixProjectAudio,
  triggerBlobDownload,
  type MixStemMode,
} from '../lib/audioEngine';
import { exportDubbedVideo, probeBrowserCapabilities } from '../lib/videoExporter';
import { formatClock } from '../lib/timecode';

interface ExportModalProps {
  open: boolean;
  project: DubbingProject;
  onClose: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, project, onClose, onNotify }) => {
  const [webCodecsOk, setWebCodecsOk] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  const [stage, setStage] = useState('');

  const [preferMp4, setPreferMp4] = useState(true);
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [exportAltSubs, setExportAltSubs] = useState(false);
  const [includeSpeaker, setIncludeSpeaker] = useState(true);

  useEffect(() => {
    if (open) {
      probeBrowserCapabilities()
        .then((c) => setWebCodecsOk(c.webCodecsMp4))
        .catch(() => {});
    }
  }, [open]);

  if (!open) return null;

  const slug = project.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'dubbing-project';

  const runMixWav = async (stem: MixStemMode, tag: string, label: string) => {
    setBusy(tag);
    try {
      const mixed = await mixProjectAudio(project, stem);
      const blob = audioBufferToWavBlob(mixed.buffer);
      triggerBlobDownload(blob, `${slug}-${tag}.wav`);
      onNotify(
        `Wyeksportowano ${label} (${mixed.durationSec.toFixed(1)}s, ${mixed.loudness.after.toFixed(1)} LUFS).`,
        'ok'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu audio.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runAllStems = async () => {
    setBusy('stems');
    try {
      const stems: Array<{ mode: MixStemMode; name: string }> = [
        { mode: { kind: 'dub' }, name: 'dub' },
        { mode: { kind: 'music' }, name: 'music' },
        { mode: { kind: 'sfx' }, name: 'sfx' },
        { mode: { kind: 'original' }, name: 'original' },
      ];
      for (const st of stems) {
        const mixed = await mixProjectAudio(project, st.mode);
        triggerBlobDownload(audioBufferToWavBlob(mixed.buffer), `${slug}-stem-${st.name}.wav`);
        await new Promise((r) => setTimeout(r, 200));
      }
      onNotify('Pobrano 4 ścieżki WAV (dub, music, sfx, original).', 'ok');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu stemów.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runVideoExport = async () => {
    setBusy('video');
    setPct(0);
    setStage('Przygotowanie renderu…');
    try {
      const res = await exportDubbedVideo(project, {
        resolution,
        fps,
        aspectRatio: project.aspectRatio,
        burnSubtitles,
        subtitleStyle: project.subtitleStyle,
        preferMp4,
        onProgress: (p, st) => {
          setPct(Math.round(p));
          setStage(st);
        },
      });
      triggerBlobDownload(res.blob, `${slug}.${res.ext}`);
      onNotify(
        `Wyeksportowano ${res.ext.toUpperCase()} (${(res.blob.size / 1024 / 1024).toFixed(2)} MB, ${res.engine}).`,
        'ok'
      );
      setPct(100);
      setStage('Gotowe!');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu wideo.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const exportSubFile = (kind: 'srt' | 'vtt' | 'txt' | 'json') => {
    if (kind === 'srt') {
      const txt = exportToSrt(project.cues, project.characters, { useAlt: exportAltSubs, includeSpeaker });
      triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${slug}.srt`);
    } else if (kind === 'vtt') {
      const txt = exportToVtt(project.cues, project.characters, { useAlt: exportAltSubs, includeSpeaker });
      triggerBlobDownload(new Blob([txt], { type: 'text/vtt;charset=utf-8' }), `${slug}.vtt`);
    } else if (kind === 'txt') {
      const txt = exportToRecordingScriptTxt(project);
      triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${slug}-scenariusz.txt`);
    } else {
      triggerBlobDownload(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), `${slug}.dubbing.json`);
    }
    onNotify(`Pobrano plik .${kind.toUpperCase()}.`, 'ok');
  };

  const estDur = project.video.durationSec ?? project.cues.reduce((m, c) => Math.max(m, c.startSec + c.durationSec), 6);

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#2d364b] bg-[#11080b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Eksport & Rendering (100% lokalnie)</h2>
            <p className="text-xs text-slate-400">
              {project.title} · {project.aspectRatio} · {formatClock(estDur)} · {project.cues.length} kwestii
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={busy !== null}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#29141b] hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
          {/* VIDEO */}
          <div className="space-y-3 rounded-2xl border border-[#263044] bg-[#1b0c11] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Film className="h-4 w-4 text-[#f6eeee]" /> Wideo (MP4 / WebM)
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  webCodecsOk ? 'bg-emerald-500/20 text-emerald-300' : 'bg-cyan-500/15 text-cyan-300'
                }`}
              >
                {webCodecsOk ? 'WebCodecs H.264/AAC' : 'MediaRecorder WebM'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase text-slate-400">Rozdzielczość</span>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                  className="w-full rounded-lg border border-white/[0.08] bg-[#0f0609] px-2 py-1.5 text-white"
                >
                  <option value="720p">720p (szybko)</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase text-slate-400">FPS</span>
                <select
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                  className="w-full rounded-lg border border-white/[0.08] bg-[#0f0609] px-2 py-1.5 text-white"
                >
                  <option value={24}>24 fps (kino)</option>
                  <option value={30}>30 fps (std)</option>
                  <option value={60}>60 fps</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5 text-xs text-slate-200">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={preferMp4}
                  onChange={(e) => setPreferMp4(e.target.checked)}
                  className="accent-[#c93b44]"
                />
                Preferuj MP4 (H.264/AAC, inaczej fallback WebM)
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={burnSubtitles}
                  onChange={(e) => setBurnSubtitles(e.target.checked)}
                  className="accent-[#c93b44]"
                />
                Wpal napisy na obraz ({project.subtitleStyle})
              </label>
            </div>

            <button
              onClick={runVideoExport}
              disabled={busy !== null}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#f6eeee] py-2.5 text-xs font-bold text-[#14070a] hover:brightness-105 disabled:opacity-50"
            >
              {busy === 'video' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy === 'video' ? 'Renderowanie…' : 'Renderuj i pobierz wideo'}
            </button>

            {stage && (
              <div className="space-y-1 rounded-xl bg-[#0d1016] p-2.5 text-[11px]">
                <div className="flex items-center justify-between text-slate-300">
                  <span className="flex items-center gap-1.5">
                    {pct >= 100 && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    {stage}
                  </span>
                  <span className="font-mono-tabular font-bold text-[#f6eeee]">{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#321820]">
                  <div className="h-full bg-[#f6eeee] transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* AUDIO */}
          <div className="space-y-3 rounded-2xl border border-[#263044] bg-[#1b0c11] p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <FileAudio className="h-4 w-4 text-[#e35b64]" /> Audio Master & Stemy (WAV)
            </div>
            <p className="text-xs text-slate-400">
              Pełny miks stereo 48 kHz z DSP, duckingiem muzyki oraz normalizacją BS.1770 ({project.targetLufs ?? 'bez norm.'} LUFS).
            </p>
            <button
              onClick={() => runMixWav({ kind: 'master' }, 'master', 'Master WAV')}
              disabled={busy !== null}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c93b44] py-2.5 text-xs font-bold text-[#fff7f7] hover:brightness-110 disabled:opacity-50"
            >
              {busy === 'master' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Eksportuj Master WAV (48 kHz)
            </button>
            <button
              onClick={runAllStems}
              disabled={busy !== null}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#2f3b54] bg-[#1b2232] py-2 text-xs font-semibold text-white hover:border-[#e35b64] disabled:opacity-50"
            >
              {busy === 'stems' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4 text-[#e35b64]" />}
              Pobierz 4 stemy WAV (Dub / BGM / SFX / Oryg)
            </button>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                onClick={() => runMixWav({ kind: 'dub' }, 'dub', 'Głos (dubbing)')}
                disabled={busy !== null}
                className="rounded-lg border border-white/[0.08] bg-[#10141c] py-1.5 text-slate-300 hover:border-[#e35b64]"
              >
                Tylko Dubbing
              </button>
              <button
                onClick={() => runMixWav({ kind: 'original' }, 'original', 'Tło M&E')}
                disabled={busy !== null}
                className="rounded-lg border border-white/[0.08] bg-[#10141c] py-1.5 text-slate-300 hover:border-[#e35b64]"
              >
                Tylko Oryginał / M&E
              </button>
            </div>
          </div>

          {/* SUBTITLES & BACKUP */}
          <div className="space-y-3 rounded-2xl border border-[#263044] bg-[#1b0c11] p-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Subtitles className="h-4 w-4 text-[#f6eeee]" /> Napisy, Scenariusz i Backup
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeSpeaker}
                    onChange={(e) => setIncludeSpeaker(e.target.checked)}
                    className="accent-[#c93b44]"
                  />
                  Z nazwą postaci
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={exportAltSubs}
                    onChange={(e) => setExportAltSubs(e.target.checked)}
                    className="accent-[#e35b64]"
                  />
                  Drugi język ({project.altLanguageCode.toUpperCase()})
                </label>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <button
                onClick={() => exportSubFile('srt')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#10141c] py-2.5 font-semibold text-white hover:border-[#e35b64]"
              >
                <Subtitles className="h-3.5 w-3.5 text-[#f6eeee]" /> Pobierz .SRT
              </button>
              <button
                onClick={() => exportSubFile('vtt')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#10141c] py-2.5 font-semibold text-white hover:border-[#e35b64]"
              >
                <Subtitles className="h-3.5 w-3.5 text-[#e35b64]" /> Pobierz .VTT
              </button>
              <button
                onClick={() => exportSubFile('txt')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#10141c] py-2.5 font-semibold text-white hover:border-emerald-400"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" /> Scenariusz .TXT
              </button>
              <button
                onClick={() => exportSubFile('json')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#10141c] py-2.5 font-semibold text-white hover:border-violet-400"
              >
                <FileCode2 className="h-3.5 w-3.5 text-violet-400" /> Kopia .JSON
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

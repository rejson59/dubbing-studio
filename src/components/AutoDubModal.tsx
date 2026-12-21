import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type { DubbingProject } from '../types/dubbing';
import type { EmbeddedSubtitleResult } from '../lib/embeddedSubtitles';
import { detectEmbeddedSubtitles } from '../lib/embeddedSubtitles';
import {
  SUPPORTED_SOURCE_LANGS,
  adaptPolishForDubbing,
  cleanSubtitleArtifacts,
  cleanTranslationOutput,
  deduplicateOverlappingChunks,
  detectTextLanguage,
  filterWhisperHallucinations,
  pickTranslationModel,
  resolveOverlappingDubbingCues,
  type TranslationEngineChoice,
} from '../lib/dubbingAdapter';
import {
  assignSpeakersByVoice,
  buildSpeechWindows,
  detectSpeechSegmentsVad,
  preprocessAudioForSpeech,
  resampleBufferTo16kMono,
  splitLongSegmentsAtPauses,
  type DetectedSpeakerProfile,
} from '../lib/speakerDiarization';
import { aiDubbingClient, type AiProgressInfo, type WhisperModelChoice } from '../lib/aiDubbingClient';
import { decodeBlobToAudioBuffer } from '../lib/audioEngine';
import { loadMediaBlob } from '../lib/audioStore';
import { parseTranscriptAuto } from '../lib/transcript';
import { computeCps, formatClock } from '../lib/timecode';

export interface AutoDubPreparedCue {
  start: number;
  end: number;
  text: string;        // Gotowy tekst PL pod dubbing (lub oryginał gdy bez tłumaczenia)
  textAlt?: string;    // Oryginał z klipu
  speakerIndex: number;
  pitchHz?: number;
  shortened?: boolean;
  tooFast?: boolean;
}

export interface AutoDubApplyPayload {
  cues: AutoDubPreparedCue[];
  speakers: DetectedSpeakerProfile[];
  sourceLang: string;
  mode: 'replace' | 'append';
}

interface AutoDubModalProps {
  open: boolean;
  project: DubbingProject;
  initialFile?: File | null;
  initialScan?: EmbeddedSubtitleResult | null;
  onClose: () => void;
  onApply: (payload: AutoDubApplyPayload) => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

const WHISPER_MODELS: Array<{ id: WhisperModelChoice; label: string; size: string }> = [
  { id: 'Xenova/whisper-tiny', label: 'Whisper Tiny (najszybszy)', size: '~41 MB' },
  { id: 'Xenova/whisper-base', label: 'Whisper Base (zalecany)', size: '~77 MB' },
  { id: 'Xenova/whisper-small', label: 'Whisper Small (najdokładniejszy)', size: '~249 MB' },
];

export const AutoDubModal: React.FC<AutoDubModalProps> = ({
  open,
  project,
  initialFile,
  initialScan,
  onClose,
  onApply,
  onNotify,
}) => {
  const [scan, setScan] = useState<EmbeddedSubtitleResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const [model, setModel] = useState<WhisperModelChoice>('Xenova/whisper-base');
  const [translationEngine, setTranslationEngine] = useState<TranslationEngineChoice>('nllb');
  const [sourceLang, setSourceLang] = useState<string>('auto');
  const [speakerMode, setSpeakerMode] = useState<'auto' | 1 | 2 | 3 | 4>('auto');
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [adaptLength, setAdaptLength] = useState(true);
  const [keepOriginalAlt, setKeepOriginalAlt] = useState(true);
  const [useWebGpu, setUseWebGpu] = useState(false);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');

  const [busy, setBusy] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [progress, setProgress] = useState<AiProgressInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const [detectedLang, setDetectedLang] = useState<string>('en');
  const [previewCues, setPreviewCues] = useState<AutoDubPreparedCue[]>([]);
  const [speakers, setSpeakers] = useState<DetectedSpeakerProfile[]>([]);
  const [originLabel, setOriginLabel] = useState<string>('');
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);

  const cancelRef = useRef<(() => void) | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const audio16kRef = useRef<Float32Array | null>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = () => {
    try {
      previewSrcRef.current?.stop();
    } catch {
      /* ignore */
    }
    previewSrcRef.current = null;
    setPlayingIdx(null);
  };

  // Zainicjuj skan przy otwarciu modalu
  useEffect(() => {
    if (!open) {
      stopPreview();
      return;
    }
    setError(null);
    setProgress(null);
    setPreviewCues([]);
    setSpeakers([]);
    setOriginLabel('');
    audio16kRef.current = null;
    stopPreview();

    if (initialScan) {
      setScan(initialScan);
      const trk = initialScan.tracks.find((t) => t.id === initialScan.selectedTrackId);
      if (trk?.language && trk.language !== 'und') setSourceLang(trk.language);
      return;
    }

    const mediaId = project.video.videoId ?? project.originalAudio.audioId;
    if (initialFile) {
      setScanning(true);
      detectEmbeddedSubtitles(initialFile, initialFile.name)
        .then((res) => {
          setScan(res);
          const trk = res.tracks.find((t) => t.id === res.selectedTrackId);
          if (trk?.language && trk.language !== 'und') setSourceLang(trk.language);
        })
        .catch(() => setScan(null))
        .finally(() => setScanning(false));
    } else if (mediaId) {
      setScanning(true);
      loadMediaBlob(mediaId)
        .then((blob) => {
          if (!blob) return null;
          return detectEmbeddedSubtitles(blob, project.video.fileName ?? '');
        })
        .then((res) => {
          setScan(res);
          const trk = res?.tracks.find((t) => t.id === res.selectedTrackId);
          if (trk?.language && trk.language !== 'und') setSourceLang(trk.language);
        })
        .catch(() => setScan(null))
        .finally(() => setScanning(false));
    } else {
      setScan(null);
    }
  }, [open, initialFile, initialScan, project.video.videoId, project.video.fileName, project.originalAudio.audioId]);

  useEffect(() => {
    return () => {
      cancelRef.current?.();
      cancelRef.current = null;
      stopPreview();
      try {
        previewCtxRef.current?.close();
      } catch {
        /* ignore */
      }
      previewCtxRef.current = null;
    };
  }, []);

  const hasMedia = Boolean(initialFile || project.video.videoId || project.originalAudio.audioId);

  const loadWorkingAudio16k = async (): Promise<Float32Array> => {
    if (audio16kRef.current) return audio16kRef.current;
    let blob: Blob | null = initialFile ?? null;
    if (!blob) {
      const mediaId = project.video.videoId ?? project.originalAudio.audioId;
      if (mediaId) blob = await loadMediaBlob(mediaId);
    }
    if (!blob) {
      throw new Error('Brak pliku wideo lub audio w projekcie. Najpierw wgraj klip.');
    }
    setProgress({ stage: 'Dekodowanie ścieżki audio…', pct: 8, detail: project.video.fileName ?? '' });
    const decoded = await decodeBlobToAudioBuffer(blob);
    setProgress({ stage: 'Czyszczenie i normalizacja audio (16 kHz mono)…', pct: 14, detail: `${decoded.duration.toFixed(1)}s · filtr high-pass 80 Hz` });
    const raw16k = await resampleBufferTo16kMono(decoded);
    const cleaned16k = preprocessAudioForSpeech(raw16k, 16000);
    audio16kRef.current = cleaned16k;
    return cleaned16k;
  };

  const playPreviewSegment = async (cue: AutoDubPreparedCue, idx: number) => {
    if (playingIdx === idx) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      const samples = audio16kRef.current ?? (await loadWorkingAudio16k());
      const sr = 16000;
      const s0 = Math.max(0, Math.floor(cue.start * sr));
      const s1 = Math.min(samples.length, Math.ceil(cue.end * sr));
      if (s1 <= s0 + 160) return;

      if (!previewCtxRef.current || previewCtxRef.current.state === 'closed') {
        previewCtxRef.current = new AudioContext();
      }
      const ctx = previewCtxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      const slice = samples.subarray(s0, s1);
      const buf = ctx.createBuffer(1, slice.length, sr);
      buf.getChannelData(0).set(slice);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.onended = () => {
        if (previewSrcRef.current === src) {
          previewSrcRef.current = null;
          setPlayingIdx(null);
        }
      };
      previewSrcRef.current = src;
      setPlayingIdx(idx);
      src.start(0);
    } catch {
      stopPreview();
    }
  };

  const reclusterSpeakers = async () => {
    if (previewCues.length === 0 || !hasMedia) return;
    setBusy(true);
    try {
      const audio16k = await loadWorkingAudio16k();
      const diarized = assignSpeakersByVoice(audio16k, 16000, previewCues, speakerMode);
      setSpeakers(diarized.profiles);
      setPreviewCues((prev) =>
        prev.map((cue, i) => ({
          ...cue,
          speakerIndex: diarized.segments[i]?.speakerIndex ?? cue.speakerIndex,
          pitchHz: diarized.segments[i]?.pitchHz ?? cue.pitchHz,
        }))
      );
      onNotify(`Przeliczono role postaci (${diarized.profiles.length} ${diarized.profiles.length === 1 ? 'rola' : 'role'}).`, 'info');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przeliczyć ról postaci.');
    } finally {
      setBusy(false);
    }
  };

  const translateAndPrepare = async (
    rawSegments: Array<{ start: number; end: number; text: string; speakerIndex: number; pitchHz?: number }>,
    detectedProfiles: DetectedSpeakerProfile[],
    explicitSourceLang: string,
    label: string
  ) => {
    const cleaned = rawSegments
      .map((s) => ({ ...s, text: cleanSubtitleArtifacts(s.text) }))
      .filter((s) => s.text.length > 0);
    const resolved = resolveOverlappingDubbingCues(cleaned, 0.45, 0.04);

    if (resolved.length === 0) {
      throw new Error('Nie znaleziono żadnych wypowiedzi ani czytelnych napisów.');
    }

    const joinedSample = resolved.map((r) => r.text).join(' ');
    const langCode =
      explicitSourceLang !== 'auto'
        ? explicitSourceLang.toLowerCase().slice(0, 2)
        : detectTextLanguage(joinedSample);
    setDetectedLang(langCode);

    let plTexts = resolved.map((r) => r.text);
    let translationFailedMsg: string | null = null;
    if (autoTranslate && langCode !== 'pl') {
      const primary = pickTranslationModel(langCode, translationEngine);
      const fallback = pickTranslationModel(langCode, translationEngine === 'nllb' ? 'm2m100' : 'nllb');
      const candidates = [primary, fallback].filter((x): x is NonNullable<typeof x> => Boolean(x));

      let translated = false;
      for (const spec of candidates) {
        try {
          setProgress({
            stage: `Tłumaczenie ${spec.label}…`,
            pct: 5,
            detail: `Model: ${spec.id} (~${spec.approxMb} MB, jednorazowe pobranie do cache przeglądarki)`,
          });
          const job = aiDubbingClient.translate(
            resolved.map((r) => r.text),
            spec,
            (info) => setProgress(info)
          );
          cancelRef.current = job.cancel;
          const tr = await job.promise;
          plTexts = tr.translations;
          translated = true;
          break;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') throw err;
          translationFailedMsg = err instanceof Error ? err.message : String(err);
        }
      }

      if (!translated && translationFailedMsg) {
        setError(
          `Nie udało się przetłumaczyć automatycznie (${translationFailedMsg}). Zachowano rozpoznany oryginał w podglądzie — możesz go wrzucić lub spróbować ponownie.`
        );
      }
    }

    const prepared: AutoDubPreparedCue[] = resolved.map((seg, idx) => {
      const dur = Math.max(0.45, seg.end - seg.start);
      const rawTarget = plTexts[idx] || seg.text;
      const adapted = adaptLength
        ? adaptPolishForDubbing(rawTarget, dur, 21, seg.text)
        : {
            text: cleanTranslationOutput(rawTarget, seg.text),
            originalCps: computeCps(rawTarget, dur),
            adaptedCps: computeCps(rawTarget, dur),
            tooFast: computeCps(rawTarget, dur) > 23,
            shortened: false,
          };

      return {
        start: Number(seg.start.toFixed(2)),
        end: Number(seg.end.toFixed(2)),
        text: adapted.text || seg.text,
        textAlt: keepOriginalAlt && langCode !== 'pl' ? seg.text : undefined,
        speakerIndex: seg.speakerIndex,
        pitchHz: seg.pitchHz,
        shortened: adapted.shortened,
        tooFast: adapted.tooFast,
      };
    });

    setSpeakers(detectedProfiles);
    setPreviewCues(prepared);
    setOriginLabel(label);
    if (translationFailedMsg) {
      setProgress({ stage: 'Rozpoznano oryginał (błąd tłumaczenia)', pct: 100, detail: `${prepared.length} kwestii w podglądzie` });
      onNotify(`Rozpoznano ${prepared.length} kwestii, ale tłumaczenie nie powiodło się — oryginał został zachowany.`, 'warn');
    } else {
      setProgress({ stage: 'Gotowe!', pct: 100, detail: `${prepared.length} kwestii przygotowanych pod dubbing` });
      onNotify(`Przygotowano ${prepared.length} kwestii (${label}). Sprawdź podgląd i wrzuć na oś!`, 'ok');
    }
  };

  // Ścieżka 1: Wykryte osadzone napisy z MP4/MOV
  const runFromEmbedded = async () => {
    if (!scan || scan.cues.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      let assigned = scan.cues.map((c) => ({ start: c.start, end: c.end, text: c.text, speakerIndex: 0, pitchHz: undefined as number | undefined }));
      let profiles: DetectedSpeakerProfile[] = [
        {
          speakerIndex: 0,
          label: 'Narrator',
          color: '#f6eeee',
          avatarEmoji: '🎙️',
          avgPitchHz: 165,
          recommendedPreset: 'clean',
        },
      ];

      // Jeśli klip ma też audio i użytkownik chce wykryć mówców — dopasujemy po F0!
      if (hasMedia && speakerMode !== 1) {
        try {
          const audio16k = await loadWorkingAudio16k();
          const diarized = assignSpeakersByVoice(audio16k, 16000, scan.cues, speakerMode);
          assigned = diarized.segments.map((s) => ({
            start: s.start,
            end: s.end,
            text: s.text,
            speakerIndex: s.speakerIndex,
            pitchHz: s.pitchHz,
          }));
          profiles = diarized.profiles;
        } catch {
          /* zostajemy przy jednej domyślnej roli */
        }
      }

      const trkLang = scan.tracks.find((t) => t.id === scan.selectedTrackId)?.language;
      const lang = sourceLang !== 'auto' ? sourceLang : trkLang && trkLang !== 'und' ? trkLang : 'auto';
      await translateAndPrepare(assigned, profiles, lang, `Osadzone napisy (${scan.container.toUpperCase()})`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Błąd przetwarzania osadzonych napisów.');
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  // Ścieżka 2: AI Whisper + diaryzacja głosów + tłumaczenie na polski
  const runFromVoicesAi = async () => {
    setBusy(true);
    setError(null);
    try {
      const audio16k = await loadWorkingAudio16k();
      const totalSec = audio16k.length / 16000;
      const windows = buildSpeechWindows(audio16k, 16000, { maxWindowSec: 24 });
      const activeSec = windows.reduce((sum, w) => sum + Math.max(0, w.end - w.start), 0);
      const savedSec = Math.max(0, Math.round(totalSec - activeSec));

      setProgress({
        stage: 'Przygotowanie okien mowy…',
        pct: 15,
        detail:
          savedSec >= 5
            ? `${windows.length} okien mowy (${Math.round(activeSec)}s z ${Math.round(totalSec)}s — pominięto ${savedSec}s ciszy)`
            : `${windows.length} ${windows.length === 1 ? 'okno' : 'okna'} audio (${Math.round(totalSec)}s)`,
      });

      const langObj = SUPPORTED_SOURCE_LANGS.find((l) => l.code === sourceLang);
      const whisperLang = sourceLang === 'auto' ? undefined : langObj?.whisperName;

      const job = aiDubbingClient.transcribe(audio16k, model, whisperLang, (info) => setProgress(info), {
        windows,
        useWebGpu,
      });
      cancelRef.current = job.cancel;
      const res = await job.promise;

      // 1) Usuń duplikaty na styku okien Whispera, 2) odrzuć halucynacje z ciszy/outro,
      // 3) podziel długie wypowiedzi na granicach zdań i dociągnij do dołków energii RMS
      const deduped = deduplicateOverlappingChunks(res.chunks);
      const filtered = filterWhisperHallucinations(deduped, audio16k, 16000);
      if (filtered.kept.length === 0) {
        throw new Error('Nie wykryto czytelnej mowy w klipie (wycinki zostały odfiltrowane jako cisza lub szum).');
      }
      const splitChunks = splitLongSegmentsAtPauses(audio16k, 16000, filtered.kept, 3.8);

      setProgress({
        stage: 'Analiza barwy głosu i podział na postacie…',
        pct: 88,
        detail:
          filtered.removedCount > 0
            ? `${splitChunks.length} kwestii · odfiltrowano ${filtered.removedCount} szumów/halucynacji`
            : `${splitChunks.length} kwestii`,
      });
      const diarized = assignSpeakersByVoice(audio16k, 16000, splitChunks, speakerMode);

      const labelSuffix =
        filtered.removedCount > 0
          ? `Głosy postaci (Whisper ${model.replace('Xenova/whisper-', '')} · -${filtered.removedCount} szum.)`
          : `Głosy postaci (Whisper ${model.replace('Xenova/whisper-', '')})`;

      await translateAndPrepare(diarized.segments, diarized.profiles, sourceLang, labelSuffix);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Błąd rozpoznawania mowy AI.');
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  // Ścieżka 3: Szybki tryb offline (VAD po ciszy + podział na głosy, bez pobierania modeli AI)
  const runOfflineVad = async () => {
    setBusy(true);
    setError(null);
    try {
      const audio16k = await loadWorkingAudio16k();
      const speech = detectSpeechSegmentsVad(audio16k, 16000);
      if (speech.length === 0) {
        throw new Error('Nie wykryto wyraźnej mowy w tym klipie.');
      }
      const seeded = speech.map((s, i) => ({
        start: s.start,
        end: s.end,
        text: `[Kwestia #${i + 1} — wpisz tekst]`,
      }));
      const diarized = assignSpeakersByVoice(audio16k, 16000, seeded, speakerMode);
      setSpeakers(diarized.profiles);
      setPreviewCues(
        diarized.segments.map((s) => ({
          start: s.start,
          end: s.end,
          text: s.text,
          speakerIndex: s.speakerIndex,
          pitchHz: s.pitchHz,
        }))
      );
      setOriginLabel('Sloty czasowe VAD (offline)');
      setProgress({ stage: 'Gotowe!', pct: 100, detail: `${diarized.segments.length} wypowiedzi wykrytych lokalnie` });
      onNotify(`Wykryto ${diarized.segments.length} wypowiedzi offline (bez pobierania AI).`, 'ok');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Błąd analizy offline VAD.');
    } finally {
      setBusy(false);
    }
  };

  // Ścieżka 4: Wgranie zewnętrznego pliku .SRT / .VTT i przetłumaczenie
  const handleExternalSrt = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      const parsed = parseTranscriptAuto(text);
      if (parsed.cues.length === 0) {
        throw new Error('Nie udało się rozpoznać żadnych napisów w tym pliku.');
      }
      const uniqueSpeakers = [...new Set(parsed.cues.map((c) => c.speaker).filter((s): s is string => Boolean(s)))];
      const palette = ['#f6eeee', '#e35b64', '#ff5b7f', '#38d9a9', '#b197fc', '#ffa94d'];
      const profiles: DetectedSpeakerProfile[] =
        uniqueSpeakers.length > 0
          ? uniqueSpeakers.map((name, i) => ({
              speakerIndex: i,
              label: name,
              color: palette[i % palette.length],
              avatarEmoji: '🎙️',
              avgPitchHz: 140 + (i % 5) * 35,
              recommendedPreset: 'clean',
            }))
          : [
              {
                speakerIndex: 0,
                label: 'Narrator',
                color: '#f6eeee',
                avatarEmoji: '🎙️',
                avgPitchHz: 165,
                recommendedPreset: 'clean',
              },
            ];
      const spkIdx = new Map(uniqueSpeakers.map((n, i) => [n, i]));
      const segs = parsed.cues.map((c) => ({
        start: c.start,
        end: c.end,
        text: c.text,
        speakerIndex: c.speaker ? (spkIdx.get(c.speaker) ?? 0) : 0,
      }));
      await translateAndPrepare(segs, profiles, sourceLang, `Plik ${file.name}`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Błąd wczytywania/tłumaczenia pliku.');
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  const retryTranslatePreview = async () => {
    if (previewCues.length === 0 || detectedLang === 'pl') return;
    setBusy(true);
    setError(null);
    try {
      const lang = sourceLang !== 'auto' ? sourceLang : detectedLang;
      const segs = previewCues.map((c) => ({
        start: c.start,
        end: c.end,
        text: c.textAlt || c.text,
        speakerIndex: c.speakerIndex,
        pitchHz: c.pitchHz,
      }));
      await translateAndPrepare(segs, speakers, lang, originLabel || 'Podgląd');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Błąd ponownego tłumaczenia.');
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  const shortenedCount = useMemo(() => previewCues.filter((c) => c.shortened).length, [previewCues]);
  const fastCount = useMemo(() => previewCues.filter((c) => c.tooFast).length, [previewCues]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-fade-up flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#10141d] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#222a3c] bg-[#141a26] px-5 py-3.5">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-white">
              <Sparkles className="h-5 w-5 text-[#f6eeee]" />
              Auto-napisy i tłumaczenie PL pod dubbing
            </h2>
            <p className="text-xs text-slate-400">
              Wykrywa napisy w klipie, a gdy ich nie ma — tworzy je z głosów postaci (Whisper AI + podział mówców) i tłumaczy na polski w przeglądarce.
            </p>
          </div>
          <button
            onClick={() => {
              cancelRef.current?.();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#29141b] hover:text-white"
            aria-label="Zamknij"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Status skanu kontenera */}
          <div className="rounded-xl border border-[#263044] bg-[#141925] p-3.5">
            {scanning ? (
              <div className="flex items-center gap-2 text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-[#e35b64]" />
                Sprawdzam, czy klip zawiera osadzone napisy…
              </div>
            ) : !hasMedia ? (
              <div className="flex items-center gap-2 text-amber-200">
                <FileAudio className="h-4 w-4 shrink-0 text-[#f6eeee]" />
                Nie wgrano jeszcze klipu wideo/audio — możesz wgrać klip w Studio albo wczytać plik .SRT/.VTT do tłumaczenia poniżej.
              </div>
            ) : scan && scan.cues.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <div className="font-bold">
                      Wykryto osadzone napisy ({scan.cues.length} kwestii · {scan.container.toUpperCase()})
                    </div>
                    <div className="text-[11px] text-emerald-300/80">
                      Ścieżki: {scan.tracks.map((t) => `${t.language.toUpperCase()} (${t.codec})`).join(', ')}
                    </div>
                  </div>
                </div>
                <button
                  onClick={runFromEmbedded}
                  disabled={busy}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 font-bold text-[#0b130f] hover:brightness-110 disabled:opacity-50"
                >
                  <Languages className="h-4 w-4" />
                  {autoTranslate ? 'Przetłumacz wykryte na PL' : 'Użyj wykrytych napisów'}
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 text-slate-200">
                <Subtitles className="mt-0.5 h-4 w-4 shrink-0 text-[#e35b64]" />
                <div>
                  <div className="font-semibold">
                    {scan?.note || 'Brak osadzonych napisów w tym klipie.'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    Użyj poniższego generatora AI z głosów postaci, aby utworzyć kwestie z czasem, mówcami i tłumaczeniem na polski.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Ustawienia AI & tłumaczenia */}
          <div className="grid gap-3 rounded-xl border border-[#242d3f] bg-[#131822] p-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">Model rozpoznawania mowy</span>
              <select
                value={model}
                disabled={busy}
                onChange={(e) => setModel(e.target.value as WhisperModelChoice)}
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0508] px-2.5 py-1.5 text-white"
              >
                {WHISPER_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} · {m.size}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">Model tłumaczenia (PL)</span>
              <select
                value={translationEngine}
                disabled={busy || !autoTranslate}
                onChange={(e) => setTranslationEngine(e.target.value as TranslationEngineChoice)}
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0508] px-2.5 py-1.5 text-white disabled:opacity-45"
              >
                <option value="nllb">NLLB-200 (najlepszy PL · ~895 MB)</option>
                <option value="m2m100">M2M-100 (lżejszy · ~632 MB)</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">Język w klipie</span>
              <select
                value={sourceLang}
                disabled={busy}
                onChange={(e) => setSourceLang(e.target.value)}
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0508] px-2.5 py-1.5 text-white"
              >
                {SUPPORTED_SOURCE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">Podział na głosy postaci</span>
              <select
                value={speakerMode}
                disabled={busy}
                onChange={(e) => setSpeakerMode(e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2 | 3 | 4))}
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0508] px-2.5 py-1.5 text-white"
              >
                <option value="auto">Auto (po wysokości i barwie głosu)</option>
                <option value={1}>1 postać (Narrator)</option>
                <option value={2}>2 postacie</option>
                <option value={3}>3 postacie</option>
                <option value={4}>4 postacie</option>
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-4 pt-1 sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  disabled={busy}
                  onChange={(e) => setAutoTranslate(e.target.checked)}
                  className="accent-[#c93b44]"
                />
                Tłumacz automatycznie na polski
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={adaptLength}
                  disabled={busy}
                  onChange={(e) => setAdaptLength(e.target.checked)}
                  className="accent-[#e35b64]"
                />
                Skracaj za długie kwestie pod dubbing (≤ 21 zn./s)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={keepOriginalAlt}
                  disabled={busy}
                  onChange={(e) => setKeepOriginalAlt(e.target.checked)}
                  className="accent-[#c93b44]"
                />
                Zachowaj oryginał w drugim języku
              </label>
              <label
                className="flex cursor-pointer items-center gap-2 text-slate-300"
                title="Domyślnie używamy stabilnego i lżejszego silnika WASM q8 (77 MB dla Whisper Base zamiast 142 MB dla q4). Włącz WebGPU, jeśli chcesz sprawdzić przyspieszenie karty graficznej."
              >
                <input
                  type="checkbox"
                  checked={useWebGpu}
                  disabled={busy}
                  onChange={(e) => setUseWebGpu(e.target.checked)}
                  className="accent-[#e35b64]"
                />
                Użyj GPU (WebGPU — opcjonalne)
              </label>
            </div>
          </div>

          {/* Główne akcje */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={runFromVoicesAi}
              disabled={busy || !hasMedia}
              className="flex items-center gap-2 rounded-xl bg-[#f6eeee] px-4 py-2.5 text-xs font-bold text-[#14070a] hover:brightness-105 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {autoTranslate ? 'Rozpoznaj głosy i przetłumacz na PL (AI)' : 'Rozpoznaj napisy z głosów (AI)'}
            </button>

            <button
              onClick={runOfflineVad}
              disabled={busy || !hasMedia}
              className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#200f14] px-3 py-2.5 font-semibold text-slate-200 hover:border-[#e35b64] disabled:opacity-40"
              title="Działa od razu bez internetu i bez pobierania modeli AI — wyznacza czasy wypowiedzi i dzieli mówców"
            >
              <Scissors className="h-3.5 w-3.5 text-[#e35b64]" />
              Tylko sloty z mowy (offline)
            </button>

            <button
              onClick={() => srtInputRef.current?.click()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#200f14] px-3 py-2.5 font-semibold text-slate-200 hover:border-[#e35b64] disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5 text-[#f6eeee]" />
              Wgraj .SRT / .VTT i przetłumacz
            </button>
            <input
              ref={srtInputRef}
              type="file"
              accept=".srt,.vtt,.txt,text/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleExternalSrt(f);
                e.target.value = '';
              }}
            />

            {busy && (
              <button
                onClick={() => cancelRef.current?.()}
                className="ml-auto rounded-lg border border-red-500/45 bg-red-950/50 px-3 py-2 font-semibold text-red-200 hover:bg-red-900/50"
              >
                Anuluj
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            Pierwsze uruchomienie AI pobiera model jednorazowo do pamięci podręcznej przeglądarki (następne startują od razu). Przetwarzanie wideo i głosów odbywa się lokalnie na Twoim komputerze (WebGPU / WASM).
          </p>

          {/* Pasek postępu */}
          {progress && (
            <div className="space-y-1.5 rounded-xl border border-[#293347] bg-[#0c0508] p-3">
              <div className="flex items-center justify-between gap-2 text-slate-200">
                <span className="flex items-center gap-2 font-semibold">
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#f6eeee]" />}
                  {progress.stage}
                </span>
                <span className="flex items-center gap-2 font-mono-tabular">
                  {busy && elapsedSec > 0 && (
                    <span className="text-[11px] font-normal text-slate-400">
                      {elapsedSec}s
                    </span>
                  )}
                  <span className="font-bold text-[#f6eeee]">{progress.pct}%</span>
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#29141b]">
                <div className="h-full bg-[#f6eeee] transition-all" style={{ width: `${progress.pct}%` }} />
              </div>
              {progress.detail && <div className="truncate text-[11px] text-slate-400">{progress.detail}</div>}
              {busy && elapsedSec >= 20 && (
                <div className="pt-1 text-[11px] text-amber-300/90">
                  Dłuższe nagrania na CPU trwają chwilę (w przeglądarce bez COOP/COEP działa 1 wątek). Jeśli chcesz szybciej: kliknij Anuluj i wybierz <strong>Whisper Tiny (~41 MB)</strong> albo zaznacz <strong>Użyj GPU (WebGPU)</strong>.
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-red-500/45 bg-red-950/45 p-3 text-red-200">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>{error}</div>
              </div>
              {previewCues.length > 0 && detectedLang !== 'pl' && (
                <button
                  onClick={retryTranslatePreview}
                  disabled={busy}
                  className="shrink-0 rounded-lg border border-red-300/40 bg-red-900/50 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800/60 disabled:opacity-40"
                >
                  Przetłumacz ponownie
                </button>
              )}
            </div>
          )}

          {/* Podgląd i edycja przed importem */}
          {previewCues.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[#2a3449] bg-[#131823] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-white">
                    Podgląd ({previewCues.length} kwestii)
                  </span>
                  <span className="rounded bg-[#e35b64]/15 px-2 py-0.5 text-[10px] font-bold text-[#e35b64]">
                    {originLabel}
                  </span>
                  <span className="rounded bg-[#1e2536] px-2 py-0.5 text-[10px] text-slate-300">
                    Język: {detectedLang.toUpperCase()} {autoTranslate && detectedLang !== 'pl' ? '→ PL' : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#1e2536] px-2 py-0.5 text-[10px] text-slate-300">
                    <Users className="h-3 w-3 text-[#f6eeee]" /> {speakers.length} {speakers.length === 1 ? 'rola' : 'role'}
                  </span>
                  {shortenedCount > 0 && (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Skrócono: {shortenedCount}
                    </span>
                  )}
                  {fastCount > 0 && (
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      Za szybkie: {fastCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {hasMedia && (
                    <button
                      onClick={reclusterSpeakers}
                      disabled={busy}
                      className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0f0609] px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-[#e35b64] disabled:opacity-40"
                      title="Przelicza podział na postacie według aktualnie wybranej liczby mówców bez ponownego uruchamiania AI"
                    >
                      <RefreshCw className="h-3 w-3 text-[#e35b64]" />
                      Przelicz role
                    </button>
                  )}
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                    className="rounded-lg border border-white/[0.08] bg-[#0f0609] px-2 py-1 text-white"
                  >
                    <option value="replace">Zastąp obecny scenariusz</option>
                    <option value="append">Dopisz na końcu osi czasu</option>
                  </select>
                </div>
              </div>

              {speakers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {speakers.map((s) => (
                    <span
                      key={s.speakerIndex}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#391c25] bg-[#0e121a] px-2.5 py-0.5 text-[10px] text-slate-300"
                      style={{ borderLeft: `3px solid ${s.color}` }}
                    >
                      <span>{s.avatarEmoji}</span>
                      <span className="font-semibold text-white">{s.label}</span>
                      <span className="font-mono-tabular text-slate-400">
                        {s.avgPitchHz} Hz{s.timbreHint ? ` · ${s.timbreHint}` : ''}
                      </span>
                      {typeof s.cueCount === 'number' && (
                        <span className="text-slate-500">({s.cueCount})</span>
                      )}
                    </span>
                  ))}
                </div>
              )}

              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {previewCues.map((cue, idx) => {
                  const dur = Math.max(0.45, cue.end - cue.start);
                  const cps = computeCps(cue.text, dur);
                  const spk = speakers[cue.speakerIndex] ?? speakers[0];
                  const isPlaying = playingIdx === idx;
                  return (
                    <div
                      key={`${cue.start}-${idx}`}
                      className="flex flex-col gap-1.5 rounded-lg border border-white/[0.06] bg-[#0e121a] p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex shrink-0 items-center gap-1.5 sm:w-52">
                        {hasMedia && (
                          <button
                            onClick={() => playPreviewSegment(cue, idx)}
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors ${
                              isPlaying
                                ? 'border-[#e35b64] bg-[#f6eeee] text-[#14070a]'
                                : 'border-white/[0.08] bg-[#141925] text-slate-300 hover:border-[#e35b64] hover:text-white'
                            }`}
                            title={isPlaying ? 'Zatrzymaj odsłuch' : 'Odsłuchaj ten fragment oryginalnego głosu'}
                          >
                            {isPlaying ? <Square className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 fill-current" />}
                          </button>
                        )}
                        <span className="font-mono-tabular text-[10px] text-slate-400">
                          {formatClock(cue.start)}–{formatClock(cue.end)}
                        </span>
                        <select
                          value={cue.speakerIndex}
                          onChange={(e) => {
                            const nextIdx = Number(e.target.value);
                            setPreviewCues((prev) => prev.map((c, i) => (i === idx ? { ...c, speakerIndex: nextIdx } : c)));
                          }}
                          className="min-w-0 flex-1 rounded border border-white/[0.08] bg-[#141925] px-1.5 py-0.5 text-[11px] font-semibold text-white"
                          style={{ borderLeft: `3px solid ${spk?.color ?? '#f6eeee'}` }}
                        >
                          {speakers.map((s) => (
                            <option key={s.speakerIndex} value={s.speakerIndex}>
                              {s.avatarEmoji} {s.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          value={cue.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPreviewCues((prev) => prev.map((c, i) => (i === idx ? { ...c, text: val } : c)));
                          }}
                          className="w-full rounded border border-[#242d40] bg-[#141925] px-2 py-1 text-xs text-white focus:border-[#e35b64] focus:outline-none"
                        />
                        {cue.textAlt && (
                          <div className="truncate px-1 text-[10px] text-slate-500">Oryg.: {cue.textAlt}</div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-2">
                        <span
                          className={`font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            cps > 23
                              ? 'bg-red-500/20 text-red-300'
                              : cps > 20
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                          title="Tempo czytania (znaki na sekundę)"
                        >
                          {cps} zn./s
                        </span>
                        <button
                          onClick={() => setPreviewCues((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                          title="Usuń kwestię"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#222a3c] bg-[#141a26] px-5 py-3">
          <button
            onClick={() => {
              cancelRef.current?.();
              onClose();
            }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-white"
          >
            Zamknij
          </button>

          <button
            disabled={previewCues.length === 0 || busy}
            onClick={() => {
              onApply({
                cues: previewCues,
                speakers,
                sourceLang: detectedLang,
                mode: importMode,
              });
              onClose();
            }}
            className="flex items-center gap-2 rounded-xl bg-[#c93b44] px-5 py-2 text-xs font-bold text-[#fff7f7] hover:brightness-110 disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            Wrzuć {previewCues.length} kwestii na oś czasu
          </button>
        </div>
      </div>
    </div>
  );
};

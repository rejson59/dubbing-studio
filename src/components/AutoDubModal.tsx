import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Languages,
  Loader2,
  Scissors,
  Sparkles,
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
  detectTextLanguage,
  pickTranslationModel,
  resolveOverlappingDubbingCues,
  type TranslationEngineChoice,
} from '../lib/dubbingAdapter';
import {
  assignSpeakersByVoice,
  detectSpeechSegmentsVad,
  resampleBufferTo16kMono,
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
  { id: 'Xenova/whisper-tiny', label: 'Whisper Tiny (najszybszy)', size: '~75 MB' },
  { id: 'Xenova/whisper-base', label: 'Whisper Base (zalecany)', size: '~150 MB' },
  { id: 'Xenova/whisper-small', label: 'Whisper Small (najdokładniejszy)', size: '~400 MB' },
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
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AiProgressInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [detectedLang, setDetectedLang] = useState<string>('en');
  const [previewCues, setPreviewCues] = useState<AutoDubPreparedCue[]>([]);
  const [speakers, setSpeakers] = useState<DetectedSpeakerProfile[]>([]);
  const [originLabel, setOriginLabel] = useState<string>('');

  const cancelRef = useRef<(() => void) | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  // Zainicjuj skan przy otwarciu modalu
  useEffect(() => {
    if (!open) return;
    setError(null);
    setProgress(null);
    setPreviewCues([]);
    setSpeakers([]);
    setOriginLabel('');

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
    };
  }, []);

  const hasMedia = Boolean(initialFile || project.video.videoId || project.originalAudio.audioId);

  const loadWorkingAudio16k = async (): Promise<Float32Array> => {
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
    setProgress({ stage: 'Przygotowanie audio (16 kHz mono)…', pct: 14, detail: `${decoded.duration.toFixed(1)}s` });
    return resampleBufferTo16kMono(decoded);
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
        ? adaptPolishForDubbing(rawTarget, dur, 21)
        : {
            text: cleanSubtitleArtifacts(rawTarget),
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
          color: '#ffe600',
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
      const langObj = SUPPORTED_SOURCE_LANGS.find((l) => l.code === sourceLang);
      const whisperLang = sourceLang === 'auto' ? undefined : langObj?.whisperName;

      const job = aiDubbingClient.transcribe(audio16k, model, whisperLang, (info) => setProgress(info));
      cancelRef.current = job.cancel;
      const res = await job.promise;

      setProgress({ stage: 'Rozpoznawanie głosów postaci (F0)…', pct: 88, detail: `${res.chunks.length} fragmentów` });
      const diarized = assignSpeakersByVoice(audio16k, 16000, res.chunks, speakerMode);

      await translateAndPrepare(
        diarized.segments,
        diarized.profiles,
        sourceLang,
        `Głosy postaci (Whisper ${model.replace('Xenova/whisper-', '')})`
      );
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
      const palette = ['#ffe600', '#00d8ff', '#ff5b7f', '#38d9a9', '#b197fc', '#ffa94d'];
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
                color: '#ffe600',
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
      <div className="animate-fade-up flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#2f3a52] bg-[#10141d] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#222a3c] bg-[#141a26] px-5 py-3.5">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-white">
              <Sparkles className="h-5 w-5 text-[#ffe600]" />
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
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1e2534] hover:text-white"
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
                <Loader2 className="h-4 w-4 animate-spin text-[#00d8ff]" />
                Sprawdzam, czy klip zawiera osadzone napisy…
              </div>
            ) : !hasMedia ? (
              <div className="flex items-center gap-2 text-amber-200">
                <FileAudio className="h-4 w-4 shrink-0 text-[#ffe600]" />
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
                <Subtitles className="mt-0.5 h-4 w-4 shrink-0 text-[#00d8ff]" />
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
          <div className="grid gap-3 rounded-xl border border-[#242d3f] bg-[#131822] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">Model rozpoznawania mowy</span>
              <select
                value={model}
                disabled={busy}
                onChange={(e) => setModel(e.target.value as WhisperModelChoice)}
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0f15] px-2.5 py-1.5 text-white"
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
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0f15] px-2.5 py-1.5 text-white disabled:opacity-45"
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
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0f15] px-2.5 py-1.5 text-white"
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
                className="w-full rounded-lg border border-[#2b3448] bg-[#0c0f15] px-2.5 py-1.5 text-white"
              >
                <option value="auto">Auto (po wysokości głosu F0)</option>
                <option value={1}>1 postać (Narrator)</option>
                <option value={2}>2 postacie</option>
                <option value={3}>3 postacie</option>
                <option value={4}>4 postacie</option>
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-4 pt-1 sm:col-span-2 lg:col-span-4">
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  disabled={busy}
                  onChange={(e) => setAutoTranslate(e.target.checked)}
                  className="accent-[#ffe600]"
                />
                Tłumacz automatycznie na polski
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={adaptLength}
                  disabled={busy}
                  onChange={(e) => setAdaptLength(e.target.checked)}
                  className="accent-[#00d8ff]"
                />
                Skracaj za długie kwestie pod dubbing (≤ 21 zn./s)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={keepOriginalAlt}
                  disabled={busy}
                  onChange={(e) => setKeepOriginalAlt(e.target.checked)}
                  className="accent-[#ffe600]"
                />
                Zachowaj oryginał w drugim języku
              </label>
            </div>
          </div>

          {/* Główne akcje */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={runFromVoicesAi}
              disabled={busy || !hasMedia}
              className="flex items-center gap-2 rounded-xl bg-[#ffe600] px-4 py-2.5 text-xs font-bold text-[#0e1014] hover:brightness-105 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {autoTranslate ? 'Rozpoznaj głosy i przetłumacz na PL (AI)' : 'Rozpoznaj napisy z głosów (AI)'}
            </button>

            <button
              onClick={runOfflineVad}
              disabled={busy || !hasMedia}
              className="flex items-center gap-1.5 rounded-xl border border-[#2f3a52] bg-[#181e2c] px-3 py-2.5 font-semibold text-slate-200 hover:border-[#00d8ff] disabled:opacity-40"
              title="Działa od razu bez internetu i bez pobierania modeli AI — wyznacza czasy wypowiedzi i dzieli mówców"
            >
              <Scissors className="h-3.5 w-3.5 text-[#00d8ff]" />
              Tylko sloty z mowy (offline)
            </button>

            <button
              onClick={() => srtInputRef.current?.click()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl border border-[#2f3a52] bg-[#181e2c] px-3 py-2.5 font-semibold text-slate-200 hover:border-[#ffe600] disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5 text-[#ffe600]" />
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
            <div className="space-y-1.5 rounded-xl border border-[#293347] bg-[#0b0e14] p-3">
              <div className="flex items-center justify-between gap-2 text-slate-200">
                <span className="flex items-center gap-2 font-semibold">
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ffe600]" />}
                  {progress.stage}
                </span>
                <span className="font-mono-tabular font-bold text-[#ffe600]">{progress.pct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#1e2534]">
                <div className="h-full bg-[#ffe600] transition-all" style={{ width: `${progress.pct}%` }} />
              </div>
              {progress.detail && <div className="truncate text-[11px] text-slate-400">{progress.detail}</div>}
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
                  <span className="rounded bg-[#00d8ff]/15 px-2 py-0.5 text-[10px] font-bold text-[#00d8ff]">
                    {originLabel}
                  </span>
                  <span className="rounded bg-[#1e2536] px-2 py-0.5 text-[10px] text-slate-300">
                    Język: {detectedLang.toUpperCase()} {autoTranslate && detectedLang !== 'pl' ? '→ PL' : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#1e2536] px-2 py-0.5 text-[10px] text-slate-300">
                    <Users className="h-3 w-3 text-[#ffe600]" /> {speakers.length} {speakers.length === 1 ? 'rola' : 'role'}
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

                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                  className="rounded-lg border border-[#2a3346] bg-[#0e1118] px-2 py-1 text-white"
                >
                  <option value="replace">Zastąp obecny scenariusz</option>
                  <option value="append">Dopisz na końcu osi czasu</option>
                </select>
              </div>

              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {previewCues.map((cue, idx) => {
                  const dur = Math.max(0.45, cue.end - cue.start);
                  const cps = computeCps(cue.text, dur);
                  const spk = speakers[cue.speakerIndex] ?? speakers[0];
                  return (
                    <div
                      key={`${cue.start}-${idx}`}
                      className="flex flex-col gap-1.5 rounded-lg border border-[#232b3d] bg-[#0e121a] p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex shrink-0 items-center gap-2 sm:w-44">
                        <span className="font-mono-tabular text-[10px] text-slate-400">
                          {formatClock(cue.start)}–{formatClock(cue.end)}
                        </span>
                        <select
                          value={cue.speakerIndex}
                          onChange={(e) => {
                            const nextIdx = Number(e.target.value);
                            setPreviewCues((prev) => prev.map((c, i) => (i === idx ? { ...c, speakerIndex: nextIdx } : c)));
                          }}
                          className="min-w-0 flex-1 rounded border border-[#2a3346] bg-[#141925] px-1.5 py-0.5 text-[11px] font-semibold text-white"
                          style={{ borderLeft: `3px solid ${spk?.color ?? '#ffe600'}` }}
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
                          className="w-full rounded border border-[#242d40] bg-[#141925] px-2 py-1 text-xs text-white focus:border-[#ffe600] focus:outline-none"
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
            className="flex items-center gap-2 rounded-xl bg-[#00d8ff] px-5 py-2 text-xs font-bold text-[#0e1014] hover:brightness-110 disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            Wrzuć {previewCues.length} kwestii na oś czasu
          </button>
        </div>
      </div>
    </div>
  );
};

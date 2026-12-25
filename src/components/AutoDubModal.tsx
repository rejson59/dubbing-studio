import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileAudio,
  KeyRound,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type { CollabSession, DubbingProject } from '../types/dubbing';
import { getCastingRosterForSeries } from '../lib/castRoster';
import { suggestRosterMappingForSpeakers } from '../lib/timelineActions';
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
import {
  GEMINI_MODELS,
  encodePcm16MonoWav,
  extractCompactMonoAudio,
  listAvailableGeminiModels,
  loadSavedGeminiKey,
  loadSavedGeminiModel,
  runGeminiAutoDub,
  runGeminiTranslateCues,
  saveGeminiKey,
  saveGeminiModel,
  type GeminiModelOption,
} from '../lib/geminiAutoDub';
import {
  GROQ_CHAT_MODELS,
  loadSavedGroqChatModel,
  loadSavedGroqKey,
  runGroqAutoDub,
  runGroqTranslateCues,
  saveGroqChatModel,
  saveGroqKey,
} from '../lib/groqAutoDub';
import {
  deleteTeamPoolKey,
  fetchTeamPoolStatus,
  formatCooldownRemaining,
  runTeamPoolDub,
  runTeamPoolTranslate,
  testTeamPoolKey,
  upsertTeamPoolKey,
  type TeamAiProvider,
  type TeamPoolStatus,
} from '../lib/teamAiPool';
import { POOL_DUBBING_HINT, translateInParts, type DubLine } from '../lib/dubbingPrompt';
import {
  estimateMonoWavBytes,
  mergeChunkedDubCues,
  planAudioChunkRanges,
} from '../lib/audioChunking';
import {
  formatGlossaryForPrompt,
  loadLocalGlossary,
  parseGlossaryText,
  resolveGlossaryKey,
  saveLocalGlossary,
  stringifyGlossaryEntries,
} from '../lib/seriesGlossary';
import { listRoomGlossaries, saveRoomGlossary } from '../lib/collabClient';
import { decodeBlobToAudioBuffer } from '../lib/audioEngine';
import { loadMediaBlob } from '../lib/audioStore';
import { parseTranscriptAuto } from '../lib/transcript';
import { computeCps, formatClock } from '../lib/timecode';
import { CharacterThumb } from './CharacterAvatar';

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
  collabSession?: CollabSession | null;
  initialFile?: File | null;
  initialScan?: EmbeddedSubtitleResult | null;
  /** Run and apply by itself, e.g. for a film added from a YouTube link. Stops when it needs a person. */
  auto?: boolean;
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
  collabSession = null,
  initialFile,
  initialScan,
  auto = false,
  onClose,
  onApply,
  onNotify,
}) => {
  const [scan, setScan] = useState<EmbeddedSubtitleResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const [model, setModel] = useState<WhisperModelChoice>('Xenova/whisper-base');
  const [translationEngine, setTranslationEngine] = useState<TranslationEngineChoice>('nllb');
  const [engineMode, setEngineMode] = useState<'pool' | 'cloud' | 'local'>(() =>
    collabSession ? 'pool' : 'cloud'
  );
  const [cloudProvider, setCloudProvider] = useState<TeamAiProvider>('gemini');
  const [poolPreferred, setPoolPreferred] = useState<'auto' | TeamAiProvider>('auto');

  const [geminiKey, setGeminiKey] = useState<string>(() => loadSavedGeminiKey());
  const [rememberGeminiKey, setRememberGeminiKey] = useState<boolean>(() => Boolean(loadSavedGeminiKey()));
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState<string>(() => loadSavedGeminiModel());
  const [geminiModels, setGeminiModels] = useState<GeminiModelOption[]>(GEMINI_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);

  const [groqKey, setGroqKey] = useState<string>(() => loadSavedGroqKey());
  const [rememberGroqKey, setRememberGroqKey] = useState<boolean>(() => Boolean(loadSavedGroqKey()));
  const [showGroqKey, setShowGroqKey] = useState(false);
  const [groqChatModel, setGroqChatModel] = useState<string>(() => loadSavedGroqChatModel());

  const [poolStatus, setPoolStatus] = useState<TeamPoolStatus | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolKeyProvider, setPoolKeyProvider] = useState<TeamAiProvider>('groq');
  const [poolKeyInput, setPoolKeyInput] = useState('');
  const [poolSaving, setPoolSaving] = useState(false);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [keyTestNotes, setKeyTestNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const glossaryKey = useMemo(() => resolveGlossaryKey(project), [project.id, project.seriesId]);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [glossaryText, setGlossaryText] = useState<string>(() => stringifyGlossaryEntries(loadLocalGlossary(resolveGlossaryKey(project))));
  const [glossarySaving, setGlossarySaving] = useState(false);
  const [glossarySyncLabel, setGlossarySyncLabel] = useState<string | null>(null);

  const glossaryEntries = useMemo(() => parseGlossaryText(glossaryText), [glossaryText]);
  const glossaryPrompt = useMemo(() => formatGlossaryForPrompt(glossaryEntries, 2000), [glossaryEntries]);

  useEffect(() => {
    if (!open) return;
    setFallbackNotice(null);
    setKeyTestNotes({});
    const local = loadLocalGlossary(glossaryKey);
    setGlossaryText(stringifyGlossaryEntries(local));
    setGlossarySyncLabel(null);
    if (collabSession) {
      void listRoomGlossaries(collabSession).then((res) => {
        if (!res.ok) return;
        const found = res.glossaries.find((g) => g.series_key === glossaryKey);
        if (found && Array.isArray(found.entries_json) && found.entries_json.length > 0) {
          saveLocalGlossary(glossaryKey, found.entries_json);
          setGlossaryText(stringifyGlossaryEntries(found.entries_json));
          setGlossarySyncLabel(`Zsynchronizowano z pokojem (${found.updated_by || 'ekipa'})`);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, glossaryKey, collabSession?.roomId, collabSession?.token]);

  // Tick every second while any pool key is in cooldown
  useEffect(() => {
    if (!open || !poolStatus?.keys.some((k) => k.cooldownUntil && Date.parse(k.cooldownUntil) > Date.now())) {
      return undefined;
    }
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, poolStatus]);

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

  const handleRefreshGeminiModels = async () => {
    const key = geminiKey.trim();
    if (!key) {
      setError('Wklej klucz Gemini API, aby pobrać listę dostępnych modeli.');
      return;
    }
    setLoadingModels(true);
    setError(null);
    try {
      const list = await listAvailableGeminiModels(key);
      setGeminiModels(list);
      if (!list.some((m) => m.id === geminiModel)) {
        setGeminiModel(list[0].id);
        saveGeminiModel(list[0].id);
      }
      onNotify(`Pobrano ${list.length} modeli Gemini dostępnych dla tego klucza.`, 'ok');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się pobrać listy modeli Gemini.');
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (rememberGeminiKey) saveGeminiKey(geminiKey);
    else saveGeminiKey('');
  }, [geminiKey, rememberGeminiKey]);

  useEffect(() => {
    if (rememberGroqKey) saveGroqKey(groqKey);
    else saveGroqKey('');
  }, [groqKey, rememberGroqKey]);

  const refreshPoolStatus = async () => {
    if (!collabSession) {
      setPoolStatus(null);
      return;
    }
    setPoolLoading(true);
    setPoolError(null);
    try {
      const st = await fetchTeamPoolStatus(collabSession);
      setPoolStatus(st);
    } catch (e) {
      setPoolError(e instanceof Error ? e.message : 'Nie udało się pobrać statusu puli pokoju.');
    } finally {
      setPoolLoading(false);
    }
  };

  useEffect(() => {
    if (open && collabSession) {
      void refreshPoolStatus();
    } else if (!collabSession && engineMode === 'pool') {
      setEngineMode('cloud');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, collabSession?.roomId, collabSession?.token]);

  const handleSavePoolKey = async () => {
    if (!collabSession) return;
    const raw = poolKeyInput.trim();
    if (!raw) {
      setPoolError(`Wklej klucz API ${poolKeyProvider === 'groq' ? 'Groq' : 'Gemini'}.`);
      return;
    }
    setPoolSaving(true);
    setPoolError(null);
    try {
      const st = await upsertTeamPoolKey(collabSession, poolKeyProvider, raw);
      setPoolStatus(st);
      setPoolKeyInput('');
      onNotify(
        `Dodano Twój klucz ${poolKeyProvider === 'groq' ? 'Groq' : 'Gemini'} do zaszyfrowanej puli pokoju!`,
        'ok'
      );
    } catch (e) {
      setPoolError(e instanceof Error ? e.message : 'Nie udało się zapisać klucza w puli.');
    } finally {
      setPoolSaving(false);
    }
  };

  const handleDeletePoolKey = async (provider: TeamAiProvider) => {
    if (!collabSession) return;
    setPoolSaving(true);
    setPoolError(null);
    try {
      const st = await deleteTeamPoolKey(collabSession, provider);
      setPoolStatus(st);
      onNotify(`Usunięto Twój klucz ${provider === 'groq' ? 'Groq' : 'Gemini'} z puli pokoju.`, 'info');
    } catch (e) {
      setPoolError(e instanceof Error ? e.message : 'Nie udało się usunąć klucza z puli.');
    } finally {
      setPoolSaving(false);
    }
  };

  const handleTestPoolKey = async (keyId: string, provider: TeamAiProvider) => {
    if (!collabSession) return;
    setTestingKeyId(keyId);
    try {
      const res = await testTeamPoolKey(collabSession, provider, keyId);
      setPoolStatus(res.pool);
      setKeyTestNotes((prev) => ({
        ...prev,
        [keyId]: {
          ok: res.status === 'active',
          text: `${res.status === 'active' ? 'OK' : res.status === 'rate_limited' ? '429' : 'BŁĄD'} · ${res.latencyMs}ms`,
        },
      }));
      onNotify(`${res.ownerName} (${provider.toUpperCase()}): ${res.detail} (${res.latencyMs} ms)`, res.status === 'active' ? 'ok' : 'warn');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Błąd testu klucza.';
      setKeyTestNotes((prev) => ({ ...prev, [keyId]: { ok: false, text: 'Błąd' } }));
      onNotify(msg, 'warn');
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleSaveGlossary = async (syncCloud: boolean) => {
    const entries = parseGlossaryText(glossaryText);
    saveLocalGlossary(glossaryKey, entries);
    if (!syncCloud || !collabSession) {
      onNotify(`Zapisano lokalnie ${entries.length} haseł w glosariuszu serii.`, 'ok');
      return;
    }
    setGlossarySaving(true);
    try {
      const res = await saveRoomGlossary(collabSession, glossaryKey, entries);
      if (res.ok) {
        setGlossarySyncLabel(`Zapisano dla ekipy (${entries.length} haseł)`);
        onNotify(`Zsynchronizowano glosariusz (${entries.length} haseł) z pokojem Haraka Studio!`, 'ok');
      } else {
        onNotify(res.error ?? 'Nie udało się wysłać glosariusza do pokoju.', 'warn');
      }
    } finally {
      setGlossarySaving(false);
    }
  };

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

    const profileOf = new Map(detectedProfiles.map((p) => [p.speakerIndex, p]));
    const lines: DubLine[] = resolved.map((r) => {
      const who = profileOf.get(r.speakerIndex);
      return {
        start: r.start,
        end: r.end,
        text: r.text,
        ...(who && detectedProfiles.length > 1
          ? { speaker: `${who.label}${who.avgPitchHz ? ` (${who.avgPitchHz < 155 ? 'niski' : who.avgPitchHz > 200 ? 'wysoki' : 'średni'} głos)` : ''}` }
          : {}),
      };
    });
    const showPart = (done: number, total: number) =>
      setProgress((p) => ({ stage: p?.stage ?? 'Tłumaczenie…', pct: 40 + Math.round((done / total) * 55), detail: `${done} z ${total} kwestii` }));

    let plTexts = resolved.map((r) => r.text);
    let translationFailedMsg: string | null = null;
    if (autoTranslate && langCode !== 'pl') {
      if (engineMode === 'pool') {
        if (!collabSession) {
          setError('Dołącz do pokoju Collab, aby korzystać z puli kluczy ekipy.');
        } else if (!poolStatus?.fairShareEligible) {
          setError('Aby korzystać ze wspólnej puli, dodaj najpierw przynajmniej 1 własny klucz Groq lub Gemini.');
        } else {
          try {
            const ac = new AbortController();
            cancelRef.current = () => ac.abort();
            setProgress({
              stage: 'Tłumaczenie przez wspólną pulę pokoju…',
              pct: 45,
              detail: `${resolved.length} kwestii · round-robin (Groq / Gemini)`,
            });
            let tr!: Awaited<ReturnType<typeof runTeamPoolTranslate>>;
            plTexts = await translateInParts(
              lines,
              async (part) => {
                tr = await runTeamPoolTranslate({
                  session: collabSession,
                  provider: poolPreferred,
                  allowFallback: true,
                  cues: part.map(({ start, end, text }) => ({ start, end, text })),
                  sourceLang: langCode,
                  adaptLength,
                  geminiModel,
                  groqChatModel,
                  glossaryPrompt: `${POOL_DUBBING_HINT}\n${glossaryPrompt ?? ''}`,
                  signal: ac.signal,
                });
                return tr.translations;
              },
              showPart
            );
            if (tr.fallbackFrom) {
              setFallbackNotice(
                `Automatyczny fallback w puli: ${tr.fallbackFrom.toUpperCase()} → ${tr.providerUsed.toUpperCase()} (${tr.ownerLabel})`
              );
            }
            setProgress({
              stage: 'Gotowe tłumaczenie PL!',
              pct: 95,
              detail: `Klucz: ${tr.ownerLabel} (${tr.providerUsed.toUpperCase()} · ${tr.keyHint})`,
            });
            void refreshPoolStatus();
          } catch (err) {
            if ((err as Error)?.name === 'AbortError') throw err;
            translationFailedMsg = err instanceof Error ? err.message : String(err);
            setError(`Błąd tłumaczenia z puli (${translationFailedMsg}). Zachowano oryginał.`);
          }
        }
      } else if (engineMode === 'cloud' && cloudProvider === 'groq') {
        if (!groqKey.trim()) {
          setError('Wklej klucz API Groq powyżej lub przełącz tryb na inny silnik.');
        } else {
          try {
            const ac = new AbortController();
            cancelRef.current = () => ac.abort();
            setProgress({
              stage: `Tłumaczenie w chmurze Groq (${groqChatModel})…`,
              pct: 40,
              detail: `${resolved.length} kwestii · bez obciążania laptopa`,
            });
            let modelUsed = groqChatModel;
            plTexts = await translateInParts(
              lines,
              async (part, previous) => {
                const tr = await runGroqTranslateCues({
                  apiKey: groqKey,
                  model: groqChatModel,
                  cues: part,
                  previous,
                  sourceLang: langCode,
                  adaptLength,
                  glossaryPrompt,
                  signal: ac.signal,
                });
                modelUsed = tr.modelUsed;
                return tr.translations;
              },
              showPart
            );
            setProgress({ stage: 'Gotowe tłumaczenie PL!', pct: 95, detail: modelUsed });
          } catch (err) {
            if ((err as Error)?.name === 'AbortError') throw err;
            translationFailedMsg = err instanceof Error ? err.message : String(err);
            setError(`Nie udało się przetłumaczyć przez Groq (${translationFailedMsg}). Zachowano oryginał.`);
          }
        }
      } else if (engineMode === 'cloud' && cloudProvider === 'gemini' && geminiKey.trim()) {
        try {
          const ac = new AbortController();
          cancelRef.current = () => ac.abort();
          setProgress({
            stage: `Tłumaczenie w chmurze (${geminiModel})…`,
            pct: 40,
            detail: `${resolved.length} kwestii · bez obciążania laptopa`,
          });
          plTexts = await translateInParts(
            lines,
            (part, previous) =>
              runGeminiTranslateCues({
                apiKey: geminiKey,
                model: geminiModel,
                cues: part,
                previous,
                sourceLang: langCode,
                adaptLength,
                glossaryPrompt,
                signal: ac.signal,
              }),
            showPart
          );
          setProgress({ stage: 'Gotowe tłumaczenie PL!', pct: 95, detail: geminiModel });
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') throw err;
          translationFailedMsg = err instanceof Error ? err.message : String(err);
          setError(
            `Nie udało się przetłumaczyć przez Gemini (${translationFailedMsg}). Zachowano oryginał w podglądzie.`
          );
        }
      } else if (engineMode === 'cloud') {
        setError(
          `Aby przetłumaczyć w chmurze (${cloudProvider === 'groq' ? 'Groq' : 'Gemini'}), wklej klucz API powyżej lub przełącz tryb na „Lokalnie (offline)”.`
        );
      } else if (engineMode === 'local') {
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
          color: '#f4f4f5',
          avatarEmoji: '🎙️',
          avgPitchHz: 165,
        },
      ];

      const names = [...new Set(scan.cues.map((c) => c.speaker).filter((n): n is string => Boolean(n)))];
      const signed = names.length > 0 && scan.cues.filter((c) => c.speaker).length >= scan.cues.length * 0.6;
      if (signed) {
        const palette = ['#f4f4f5', '#f43f5e', '#38d9a9', '#b197fc', '#ffa94d', '#74c0fc'];
        profiles = [...names, ...(scan.cues.every((c) => c.speaker) ? [] : ['Inny głos'])].map((label, i) => ({
          speakerIndex: i,
          label,
          color: palette[i % palette.length],
          avatarEmoji: '🎙️',
          avgPitchHz: 0,
        }));
        assigned = scan.cues.map((c) => ({ start: c.start, end: c.end, text: c.text, speakerIndex: c.speaker ? names.indexOf(c.speaker) : names.length, pitchHz: undefined }));
      }

      // Jeśli klip ma też audio i użytkownik chce wykryć mówców — dopasujemy po F0!
      if (!signed && hasMedia && speakerMode !== 1) {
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
      await translateAndPrepare(assigned, profiles, lang, scan.note ?? `Osadzone napisy (${scan.container.toUpperCase()})`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Błąd przetwarzania osadzonych napisów.');
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  // Ścieżka 2: Pula pokoju (fair-share), własny klucz Groq/Gemini BYOK lub lokalny Whisper
  const runFromVoicesAi = async () => {
    setBusy(true);
    setError(null);
    try {
      if (engineMode === 'pool') {
        if (!collabSession) {
          throw new Error('Dołącz do pokoju Collab, aby korzystać ze wspólnej puli kluczy ekipy.');
        }
        if (!poolStatus?.fairShareEligible) {
          throw new Error('Aby korzystać ze wspólnej puli, dodaj najpierw przynajmniej 1 własny klucz Groq lub Gemini.');
        }
        let blob: Blob | null = initialFile ?? null;
        if (!blob) {
          const mediaId = project.video.videoId ?? project.originalAudio.audioId;
          if (mediaId) blob = await loadMediaBlob(mediaId);
        }
        if (!blob) {
          throw new Error('Brak pliku wideo lub audio w projekcie. Najpierw wgraj klip.');
        }

        const ac = new AbortController();
        cancelRef.current = () => ac.abort();

        const POOL_MAX_BYTES = 12 * 1024 * 1024;
        const compact = await extractCompactMonoAudio(
          blob,
          initialFile?.name ?? project.video.fileName,
          decodeBlobToAudioBuffer,
          (stage, pct, detail) => setProgress({ stage, pct, detail }),
          POOL_MAX_BYTES,
          true
        );

        const totalEstBytes = compact.bytes.byteLength;
        setFallbackNotice(null);

        // Long episode path (20–26+ min): silence-aware chunking under 12 MB per request
        if (totalEstBytes > POOL_MAX_BYTES || (compact.durationSec ?? 0) > 300) {
          setProgress({
            stage: 'Dzielenie długiego odcinka po pauzach…',
            pct: 25,
            detail: `${((compact.durationSec ?? 0) / 60).toFixed(1)} min audio · podział na segmenty ≤ 4 min`,
          });
          const audio16k = await loadWorkingAudio16k();
          const ranges = planAudioChunkRanges(audio16k, 16000, {
            targetSec: 230,
            maxSec: 280,
            searchWindowSec: 28,
            fallbackOverlapSec: 2,
          });
          const chunkResults: Array<{ offsetSec: number; cues: AutoDubPreparedCue[] }> = [];
          const owners = new Set<string>();
          const providers = new Set<string>();
          let chunkLang = sourceLang !== 'auto' ? sourceLang : 'en';
          let fallbackMsg: string | null = null;

          for (let i = 0; i < ranges.length; i += 1) {
            const r = ranges[i];
            const slice = audio16k.subarray(r.startSample, r.endSample);
            const wavBytes = encodePcm16MonoWav(slice, 16000);
            const chunkPct = 28 + Math.round((i / ranges.length) * 60);
            setProgress({
              stage: `Pula pokoju: część ${i + 1} / ${ranges.length}…`,
              pct: chunkPct,
              detail: `${formatClock(r.startSec)}–${formatClock(r.endSec)} · ${(wavBytes.byteLength / (1024 * 1024)).toFixed(1)} MB`,
            });
            const res = await runTeamPoolDub({
              session: collabSession,
              provider: poolPreferred,
              allowFallback: true,
              audioBytes: wavBytes,
              mimeType: 'audio/wav',
              fileName: `${(initialFile?.name ?? project.video.fileName ?? 'odcinek').replace(/\.[a-z0-9]+$/i, '')}-part${i + 1}.wav`,
              durationSec: r.endSec - r.startSec,
              sourceLang,
              speakerMode,
              autoTranslate,
              adaptLength,
              keepOriginalAlt,
              geminiModel,
              groqChatModel,
              glossaryPrompt,
              signal: ac.signal,
            });
            if (i === 0 && res.sourceLang) chunkLang = res.sourceLang;
            owners.add(res.ownerLabel);
            providers.add(res.providerUsed.toUpperCase());
            if (res.fallbackFrom) {
              fallbackMsg = `Automatyczny fallback w puli: ${res.fallbackFrom.toUpperCase()} → ${res.providerUsed.toUpperCase()} (${res.ownerLabel})`;
            }
            chunkResults.push({
              offsetSec: r.startSec,
              cues: res.cues.map((c) => ({
                ...c,
                startSec: c.start,
                endSec: c.end,
              })) as unknown as AutoDubPreparedCue[],
            });
          }

          if (fallbackMsg) setFallbackNotice(fallbackMsg);
          const mergedRaw = mergeChunkedDubCues(
            chunkResults.map((ch) => ({
              offsetSec: ch.offsetSec,
              cues: ch.cues.map((c) => ({
                startSec: (c as unknown as { startSec: number }).startSec,
                endSec: (c as unknown as { endSec: number }).endSec,
                text: c.text,
                textAlt: c.textAlt,
                speakerIndex: c.speakerIndex,
                tooFast: c.tooFast,
                shortened: c.shortened,
              })),
            }))
          );

          setProgress({
            stage: 'Rozpoznawanie głosów postaci w całym odcinku…',
            pct: 92,
            detail: `${mergedRaw.length} kwestii z ${ranges.length} części`,
          });
          const diarized = assignSpeakersByVoice(
            audio16k,
            16000,
            mergedRaw.map((c) => ({ start: c.startSec, end: c.endSec, text: c.text })),
            speakerMode
          );
          const finalCues: AutoDubPreparedCue[] = mergedRaw.map((c, idx) => ({
            start: c.startSec,
            end: c.endSec,
            text: c.text,
            textAlt: c.textAlt,
            speakerIndex: diarized.segments[idx]?.speakerIndex ?? c.speakerIndex ?? 0,
            pitchHz: diarized.segments[idx]?.pitchHz,
            tooFast: c.tooFast ?? false,
            shortened: c.shortened ?? false,
          }));

          setDetectedLang(chunkLang);
          setSpeakers(diarized.profiles);
          setPreviewCues(finalCues);
          setOriginLabel(
            `Pula pokoju (${ranges.length} cz. · ${[...providers].join('/')} · klucze: ${[...owners].join(', ')})`
          );
          setProgress({
            stage: 'Gotowe!',
            pct: 100,
            detail: `${finalCues.length} kwestii · ${diarized.profiles.length} ról · ${ranges.length} części`,
          });
          onNotify(
            `Przetworzono cały odcinek (${ranges.length} cz., ${finalCues.length} kwestii) z puli pokoju!`,
            'ok'
          );
          void refreshPoolStatus();
          return;
        }

        setProgress({
          stage: 'Wysyłanie do wspólnej puli pokoju (round-robin)…',
          pct: 55,
          detail: poolPreferred === 'auto' ? 'Auto: Groq / Gemini' : poolPreferred.toUpperCase(),
        });

        const res = await runTeamPoolDub({
          session: collabSession,
          provider: poolPreferred,
          allowFallback: true,
          audioBytes: compact.bytes,
          mimeType: compact.mimeType,
          fileName: initialFile?.name ?? project.video.fileName,
          durationSec: compact.durationSec ?? project.video.durationSec,
          sourceLang,
          speakerMode,
          autoTranslate,
          adaptLength,
          keepOriginalAlt,
          geminiModel,
          groqChatModel,
          glossaryPrompt,
          signal: ac.signal,
        });

        if (res.fallbackFrom) {
          setFallbackNotice(
            `Automatyczny fallback w puli: ${res.fallbackFrom.toUpperCase()} → ${res.providerUsed.toUpperCase()} (${res.ownerLabel})`
          );
        }
        setDetectedLang(res.sourceLang);
        setSpeakers(res.speakers);
        setPreviewCues(res.cues);
        setOriginLabel(
          `Pula pokoju · klucz: ${res.ownerLabel} (${res.providerUsed.toUpperCase()} ${res.keyHint} · ${res.modelUsed})`
        );
        setProgress({
          stage: 'Gotowe!',
          pct: 100,
          detail: `${res.cues.length} kwestii · użyto klucza: ${res.ownerLabel}`,
        });
        onNotify(
          `Wygenerowano ${res.cues.length} kwestii z puli pokoju (klucz: ${res.ownerLabel} · ${res.providerUsed.toUpperCase()}).`,
          'ok'
        );
        void refreshPoolStatus();
        return;
      }

      if (engineMode === 'cloud') {
        const isGroq = cloudProvider === 'groq';
        const key = (isGroq ? groqKey : geminiKey).trim();
        if (!key) {
          throw new Error(
            isGroq
              ? 'Wklej własny klucz API Groq (console.groq.com/keys) lub przełącz tryb na inny silnik.'
              : 'Wklej własny klucz API Google Gemini (z Google AI Studio) lub przełącz tryb na inny silnik.'
          );
        }
        let blob: Blob | null = initialFile ?? null;
        if (!blob) {
          const mediaId = project.video.videoId ?? project.originalAudio.audioId;
          if (mediaId) blob = await loadMediaBlob(mediaId);
        }
        if (!blob) {
          throw new Error('Brak pliku wideo lub audio w projekcie. Najpierw wgraj klip.');
        }

        const ac = new AbortController();
        cancelRef.current = () => ac.abort();

        const compact = await extractCompactMonoAudio(
          blob,
          initialFile?.name ?? project.video.fileName,
          decodeBlobToAudioBuffer,
          (stage, pct, detail) => setProgress({ stage, pct, detail }),
          undefined,
          isGroq
        );

        const GROQ_SINGLE_LIMIT_BYTES = 18 * 1024 * 1024;
        if (isGroq && (compact.bytes.byteLength > GROQ_SINGLE_LIMIT_BYTES || (compact.durationSec ?? 0) > 480)) {
          const audio16k = await loadWorkingAudio16k();
          const ranges = planAudioChunkRanges(audio16k, 16000, {
            targetSec: 260,
            maxSec: 320,
            searchWindowSec: 30,
            fallbackOverlapSec: 2,
          });
          const chunkResults: Array<{
            offsetSec: number;
            cues: Array<{
              startSec: number;
              endSec: number;
              text: string;
              textAlt?: string;
              speakerIndex: number;
              tooFast: boolean;
              shortened: boolean;
            }>;
          }> = [];
          let chunkLang = sourceLang !== 'auto' ? sourceLang : 'en';
          for (let i = 0; i < ranges.length; i += 1) {
            const r = ranges[i];
            const slice = audio16k.subarray(r.startSample, r.endSample);
            const wavBytes = encodePcm16MonoWav(slice, 16000);
            setProgress({
              stage: `Groq Whisper: część ${i + 1} / ${ranges.length}…`,
              pct: 25 + Math.round((i / ranges.length) * 62),
              detail: `${formatClock(r.startSec)}–${formatClock(r.endSec)} (${(estimateMonoWavBytes(r.endSec - r.startSec) / (1024 * 1024)).toFixed(1)} MB)`,
            });
            const res = await runGroqAutoDub({
              apiKey: key,
              chatModel: groqChatModel,
              audioBytes: wavBytes,
              mimeType: 'audio/wav',
              fileName: `part-${i + 1}.wav`,
              sourceLang,
              autoTranslate,
              adaptLength,
              keepOriginalAlt,
              glossaryPrompt,
              signal: ac.signal,
            });
            if (i === 0 && res.sourceLang) chunkLang = res.sourceLang;
            chunkResults.push({
              offsetSec: r.startSec,
              cues: res.cues.map((c) => ({
                startSec: c.start,
                endSec: c.end,
                text: c.text,
                textAlt: c.textAlt,
                speakerIndex: c.speakerIndex,
                tooFast: c.tooFast ?? false,
                shortened: c.shortened ?? false,
              })),
            });
          }
          const mergedRaw = mergeChunkedDubCues(chunkResults);
          const diarized = assignSpeakersByVoice(
            audio16k,
            16000,
            mergedRaw.map((c) => ({ start: c.startSec, end: c.endSec, text: c.text })),
            speakerMode
          );
          const finalCues: AutoDubPreparedCue[] = mergedRaw.map((c, idx) => ({
            start: c.startSec,
            end: c.endSec,
            text: c.text,
            textAlt: c.textAlt,
            speakerIndex: diarized.segments[idx]?.speakerIndex ?? c.speakerIndex ?? 0,
            pitchHz: diarized.segments[idx]?.pitchHz,
            tooFast: c.tooFast,
            shortened: c.shortened,
          }));
          setDetectedLang(chunkLang);
          setSpeakers(diarized.profiles);
          setPreviewCues(finalCues);
          setOriginLabel(`Chmura Groq (${ranges.length} cz. · ${groqChatModel})`);
          setProgress({
            stage: 'Gotowe!',
            pct: 100,
            detail: `${finalCues.length} kwestii z ${ranges.length} części`,
          });
          onNotify(`Przetworzono cały odcinek w Groq (${ranges.length} cz., ${finalCues.length} kwestii)!`, 'ok');
          return;
        }

        const res = isGroq
          ? await runGroqAutoDub({
              apiKey: key,
              chatModel: groqChatModel,
              audioBytes: compact.bytes,
              mimeType: compact.mimeType,
              fileName: initialFile?.name ?? project.video.fileName,
              sourceLang,
              autoTranslate,
              adaptLength,
              keepOriginalAlt,
              glossaryPrompt,
              signal: ac.signal,
              onProgress: (stage, pct, detail) => setProgress({ stage, pct, detail }),
            })
          : await runGeminiAutoDub({
              apiKey: key,
              model: geminiModel,
              audioBytes: compact.bytes,
              mimeType: compact.mimeType,
              fileName: initialFile?.name ?? project.video.fileName,
              durationSec: compact.durationSec ?? project.video.durationSec,
              sourceLang,
              speakerMode,
              autoTranslate,
              adaptLength,
              keepOriginalAlt,
              glossaryPrompt,
              signal: ac.signal,
              onProgress: (stage, pct, detail) => setProgress({ stage, pct, detail }),
            });

        setDetectedLang(res.sourceLang);
        setSpeakers(res.speakers);
        setPreviewCues(res.cues);
        setOriginLabel(
          `${isGroq ? 'Chmura Groq' : 'Chmura Gemini'} (${res.modelUsed}${compact.directFile ? ' · bezpośrednie audio' : ' · WAV mono'})`
        );
        setProgress({ stage: 'Gotowe!', pct: 100, detail: `${res.cues.length} kwestii · ${res.speakers.length} mówców` });
        onNotify(
          `${isGroq ? 'Groq' : 'Gemini'} wygenerowało ${res.cues.length} kwestii (${res.speakers.length} ${res.speakers.length === 1 ? 'postać' : 'postacie'}).`,
          'ok'
        );
        return;
      }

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
      const palette = ['#f4f4f5', '#f43f5e', '#ff5b7f', '#38d9a9', '#b197fc', '#ffa94d'];
      const profiles: DetectedSpeakerProfile[] =
        uniqueSpeakers.length > 0
          ? uniqueSpeakers.map((name, i) => ({
              speakerIndex: i,
              label: name,
              color: palette[i % palette.length],
              avatarEmoji: '🎙️',
              avgPitchHz: 140 + (i % 5) * 35,
            }))
          : [
              {
                speakerIndex: 0,
                label: 'Narrator',
                color: '#f4f4f5',
                avatarEmoji: '🎙️',
                avgPitchHz: 165,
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

  // Automatic run: pick a translator, work, put the lines on the timeline. Any problem leaves the window open.
  const [autoStep, setAutoStep] = useState<'pick' | 'ready' | 'running' | 'off'>(auto ? 'pick' : 'off');
  const [needsKey, setNeedsKey] = useState(false);
  useEffect(() => {
    if (autoStep !== 'pick') return;
    let alive = true;
    void (async () => {
      const captionLang = initialScan?.tracks[0]?.language;
      let found = captionLang === 'pl';
      if (!found && (geminiKey.trim() || groqKey.trim())) {
        setEngineMode('cloud');
        setCloudProvider(geminiKey.trim() ? 'gemini' : 'groq');
        found = true;
      }
      if (!found && collabSession) {
        const status = await fetchTeamPoolStatus(collabSession).catch(() => null);
        if (!alive) return;
        if (status?.fairShareEligible) {
          setPoolStatus(status);
          setEngineMode('pool');
          found = true;
        }
      }
      if (!alive) return;
      setNeedsKey(!found);
      setAutoStep(found ? 'ready' : 'off');
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStep]);
  useEffect(() => {
    if (autoStep === 'ready' && !scanning) {
      setAutoStep('running');
      void (scan && scan.cues.length > 0 ? runFromEmbedded() : runFromVoicesAi());
    } else if (autoStep === 'running' && !busy) {
      setAutoStep('off');
      if (error || previewCues.length === 0) return;
      onApply({ cues: previewCues, speakers, sourceLang: detectedLang, mode: 'replace' });
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStep, scanning, busy]);

  const shortenedCount = useMemo(() => previewCues.filter((c) => c.shortened).length, [previewCues]);
  const fastCount = useMemo(() => previewCues.filter((c) => c.tooFast).length, [previewCues]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-fade-up flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-overlay/[0.09] bg-[var(--bg-panel)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-strong)] bg-[var(--bg-card)] px-5 py-3.5">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-[var(--text-primary)]">
              <Sparkles className="h-5 w-5 text-[var(--text-primary)]" />
              Auto-napisy i tłumaczenie PL pod dubbing
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Lekki tryb chmurowy: <strong className="text-[var(--text-primary)]">Pula pokoju</strong> (fair-share round-robin), własny klucz <strong className="text-[var(--text-primary)]">Gemini / Groq (BYOK)</strong> albo tryb lokalny (Whisper + NLLB).
            </p>
          </div>
          <button
            onClick={() => {
              cancelRef.current?.();
              onClose();
            }}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            aria-label="Zamknij"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {needsKey && previewCues.length === 0 && (
            <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-[var(--text-primary)]">
              Film jest w studiu, zostało tłumaczenie. Dodaj poniżej darmowy klucz Gemini lub Groq (tylko za pierwszym razem) i kliknij{' '}
              {scan && scan.cues.length > 0 ? '„Przetłumacz wykryte na PL”' : 'przycisk rozpoznawania mowy'}. Następne filmy przetłumaczą się już same.
            </div>
          )}

          {/* Status skanu kontenera */}
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5">
            {scanning ? (
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-text)]" />
                Sprawdzam, czy klip zawiera osadzone napisy…
              </div>
            ) : !hasMedia ? (
              <div className="flex items-center gap-2 text-amber-200">
                <FileAudio className="h-4 w-4 shrink-0 text-[var(--text-primary)]" />
                Nie wgrano jeszcze klipu wideo/audio — możesz wgrać klip w Studio albo wczytać plik .SRT/.VTT do tłumaczenia poniżej.
              </div>
            ) : scan && scan.cues.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <div className="font-bold">
                      {scan.note ?? 'Wykryto osadzone napisy'} ({scan.cues.length} kwestii)
                    </div>
                    <div className="text-[12px] text-emerald-300/80">
                      Ścieżki: {scan.tracks.map((t) => `${t.language.toUpperCase()} (${t.codec})`).join(', ')}
                    </div>
                  </div>
                </div>
                <button
                  onClick={runFromEmbedded}
                  disabled={busy}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-[#0b130f] hover:brightness-110 disabled:opacity-50"
                >
                  <Languages className="h-4 w-4" />
                  {autoTranslate ? 'Przetłumacz wykryte na PL' : 'Użyj wykrytych napisów'}
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 text-[var(--text-primary)]">
                <Subtitles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                <div>
                  <div className="font-semibold">
                    {scan?.note || 'Brak osadzonych napisów w tym klipie.'}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    Użyj poniższego generatora AI z głosów postaci, aby utworzyć kwestie z czasem, mówcami i tłumaczeniem na polski.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Wybór silnika: Pula pokoju (fair-share) / Własny klucz (Gemini lub Groq) / Lokalny Whisper */}
          <div className="space-y-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4">
            <div className="grid gap-2 md:grid-cols-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEngineMode('pool')}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  engineMode === 'pool'
                    ? 'border-[var(--accent)]/70 bg-[var(--accent)]/16 text-[var(--text-primary)]'
                    : 'border-overlay/[0.07] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Users className={`mt-0.5 h-4 w-4 shrink-0 ${engineMode === 'pool' ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    Pula pokoju
                    <span className="rounded bg-[var(--accent)]/25 px-1.5 py-0.5 text-[12px] font-bold uppercase tracking-wide text-[var(--accent-ink)]">
                      Fair-share
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12px] opacity-80">
                    Każdy dorzuca ≥1 klucz Groq/Gemini — wspólne limity po równo (round-robin).
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setEngineMode('cloud')}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  engineMode === 'cloud'
                    ? 'border-[var(--accent)]/70 bg-[var(--accent)]/16 text-[var(--text-primary)]'
                    : 'border-overlay/[0.07] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Cloud className={`mt-0.5 h-4 w-4 shrink-0 ${engineMode === 'cloud' ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-bold">Własny klucz (BYOK)</div>
                  <div className="mt-0.5 text-[12px] opacity-80">
                    Solo: Gemini lub Groq (Whisper Turbo). Zero obciążania laptopa.
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setEngineMode('local')}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  engineMode === 'local'
                    ? 'border-[var(--accent)]/70 bg-[var(--accent)]/16 text-[var(--text-primary)]'
                    : 'border-overlay/[0.07] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Cpu className={`mt-0.5 h-4 w-4 shrink-0 ${engineMode === 'local' ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-bold">Lokalnie (offline)</div>
                  <div className="mt-0.5 text-[12px] opacity-80">
                    Bez klucza — Whisper + NLLB/M2M na Twoim CPU (~700–970 MB).
                  </div>
                </div>
              </button>
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              {engineMode === 'pool' ? (
                <div className="space-y-3 sm:col-span-2">
                  {!collabSession ? (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3 text-[12px] text-amber-100">
                      Nie jesteś w żadnym pokoju Collab. Dołącz do pokoju ekipy (przycisk <strong>Pokój</strong> w górnym pasku), aby współdzielić pulę kluczy Groq i Gemini — albo użyj karty <strong>Własny klucz (BYOK)</strong>.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-overlay/[0.07] bg-[var(--bg-panel)] px-3 py-2">
                        <div className="flex items-center gap-2 text-[12px] text-[var(--text-primary)]">
                          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                          <span>
                            Pokój <strong>{collabSession.roomName}</strong> · aktywne klucze:{' '}
                            <strong className="font-mono-tabular text-[var(--accent-ink)]">{poolStatus?.activeCount ?? 0}</strong>
                            {' · '}Twój status:{' '}
                            <strong className={poolStatus?.hasOwnKey ? 'text-emerald-300' : 'text-amber-300'}>
                              {poolStatus?.hasOwnKey ? 'Odblokowane ✓' : 'Dodaj swój klucz'}
                            </strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={poolPreferred}
                            disabled={busy}
                            onChange={(e) => setPoolPreferred(e.target.value as 'auto' | TeamAiProvider)}
                            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 py-1 text-[12px] text-[var(--text-primary)]"
                          >
                            <option value="auto">Auto (po równo: Groq + Gemini)</option>
                            <option value="groq">Groq (fallback → Gemini)</option>
                            <option value="gemini">Gemini (fallback → Groq)</option>
                          </select>
                          <button
                            type="button"
                            disabled={poolLoading}
                            onClick={() => void refreshPoolStatus()}
                            className="rounded-lg border border-overlay/[0.08] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                            title="Odśwież pulę pokoju"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${poolLoading ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {fallbackNotice && (
                        <div className="rounded-lg border border-sky-500/40 bg-sky-950/30 px-3 py-2 text-[12px] text-sky-100">
                          {fallbackNotice}
                        </div>
                      )}

                      {poolError && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-[12px] text-rose-100">
                          {poolError}
                        </div>
                      )}

                      {/* Bezpieczna tabela kluczy w puli (BEZ surowych kluczy) */}
                      {poolStatus && poolStatus.keys.length > 0 && (
                        <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                          {poolStatus.keys.map((k) => {
                            const cooldownRem = formatCooldownRemaining(k.cooldownUntil, nowTick);
                            const testNote = keyTestNotes[k.id];
                            const statusLabel =
                              k.status === 'invalid'
                                ? 'Nieprawidłowy'
                                : cooldownRem
                                ? `Cooldown ${cooldownRem}`
                                : 'Aktywny';
                            const statusCls =
                              k.status === 'invalid'
                                ? 'bg-rose-500/20 text-rose-200'
                                : cooldownRem
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-emerald-500/20 text-emerald-200';
                            return (
                              <div
                                key={k.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-overlay/[0.06] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px]"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-[var(--text-primary)]">
                                    {k.ownerName}
                                    {k.isMine && <span className="ml-1 text-[12px] font-normal text-[var(--accent-text)]">(Ty)</span>}
                                  </span>
                                  <span className="rounded bg-overlay/[0.07] px-1.5 py-0.5 text-[12px] font-bold uppercase text-[var(--text-secondary)]">
                                    {k.provider}
                                  </span>
                                  <span className="font-mono-tabular text-[12px] text-[var(--text-muted)]">{k.keyHint}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                                    Użyć: {k.usageCount}
                                  </span>
                                  {testNote && (
                                    <span
                                      className={`rounded px-1.5 py-0.5 font-mono-tabular text-[12px] font-bold ${
                                        testNote.ok ? 'bg-sky-500/20 text-sky-200' : 'bg-rose-500/20 text-rose-200'
                                      }`}
                                    >
                                      {testNote.text}
                                    </span>
                                  )}
                                  <span className={`rounded px-1.5 py-0.5 font-mono-tabular text-[12px] font-bold ${statusCls}`}>
                                    {statusLabel}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={testingKeyId === k.id || poolSaving}
                                    onClick={() => void handleTestPoolKey(k.id, k.provider)}
                                    className="rounded border border-overlay/[0.09] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[12px] font-bold text-[var(--text-secondary)] hover:border-sky-400 hover:text-[var(--text-primary)] disabled:opacity-45"
                                    title="Sprawdź połączenie i opóźnienie API"
                                  >
                                    {testingKeyId === k.id ? '…' : 'Testuj'}
                                  </button>
                                  {k.isMine && (
                                    <button
                                      type="button"
                                      disabled={poolSaving}
                                      onClick={() => void handleDeletePoolKey(k.provider)}
                                      className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-300"
                                      title="Usuń swój klucz z puli"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Formularz dodawania / podmiany swojego klucza w szyfrowanej puli */}
                      <div className="rounded-xl border border-overlay/[0.07] bg-[var(--bg-panel)] p-3">
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                          <span className="flex items-center gap-1.5">
                            <KeyRound className="h-3 w-3 text-[var(--accent-text)]" />
                            {poolStatus?.hasOwnKey
                              ? 'Dodaj zapasowy klucz lub podmień swój klucz'
                              : 'Dorzuć swój klucz Groq lub Gemini, aby odblokować wspólną pulę'}
                          </span>
                          <span className="flex items-center gap-2 normal-case">
                            <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-[var(--accent-text)] hover:underline">
                              Groq API ↗
                            </a>
                            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-[var(--accent-text)] hover:underline">
                              Gemini API ↗
                            </a>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={poolKeyProvider}
                            disabled={poolSaving}
                            onChange={(e) => setPoolKeyProvider(e.target.value as TeamAiProvider)}
                            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            <option value="groq">Groq (gsk_…)</option>
                            <option value="gemini">Gemini (AIza…)</option>
                          </select>
                          <input
                            type="password"
                            value={poolKeyInput}
                            disabled={poolSaving}
                            onChange={(e) => setPoolKeyInput(e.target.value)}
                            placeholder={poolKeyProvider === 'groq' ? 'gsk_…' : 'AIza…'}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono-tabular min-w-[180px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={poolSaving || !poolKeyInput.trim()}
                            onClick={() => void handleSavePoolKey()}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40"
                          >
                            {poolSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                            Zweryfikuj i dodaj
                          </button>
                        </div>
                        <p className="mt-1.5 text-[12px] text-[var(--text-muted)]">
                          Klucz jest szyfrowany <strong>AES-256-GCM</strong> w Edge Function <code className="text-[var(--text-secondary)]">haraka-ai</code> — inni członkowie pokoju nigdy nie widzą Twojego klucza, tylko skrót i licznik użyć. Przy limicie 429 pula sama przełącza się na następny klucz oraz automatycznie między <strong>Groq ↔ Gemini</strong>. Długie odcinki (20–60+ min) są automatycznie dzielone po pauzach na fragmenty ~4 min i scalane ze spójnymi rolami postaci.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              ) : engineMode === 'cloud' ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <span className="text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Dostawca chmury:</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setCloudProvider('gemini')}
                      className={`rounded-lg border px-3 py-1 text-[12px] font-bold transition ${
                        cloudProvider === 'gemini'
                          ? 'border-[var(--accent)] bg-[var(--accent)]/22 text-[var(--text-primary)]'
                          : 'border-overlay/[0.08] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Gemini (z mówcami)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setCloudProvider('groq')}
                      className={`rounded-lg border px-3 py-1 text-[12px] font-bold transition ${
                        cloudProvider === 'groq'
                          ? 'border-[var(--accent)] bg-[var(--accent)]/22 text-[var(--text-primary)]'
                          : 'border-overlay/[0.08] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Groq (Whisper v3 Turbo)
                    </button>
                  </div>

                  {cloudProvider === 'gemini' ? (
                    <>
                      <div className="sm:col-span-2">
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                            <KeyRound className="h-3 w-3 text-[var(--accent-text)]" />
                            Twój klucz API Google Gemini (zostaje tylko w Twojej przeglądarce)
                          </span>
                          <a
                            href="https://aistudio.google.com/apikey"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] hover:underline"
                          >
                            Darmowy klucz w Google AI Studio <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showGeminiKey ? 'text' : 'password'}
                              value={geminiKey}
                              disabled={busy}
                              onChange={(e) => setGeminiKey(e.target.value)}
                              placeholder="AIza…"
                              autoComplete="off"
                              spellCheck={false}
                              className="font-mono-tabular w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1.5 pr-9 pl-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGeminiKey((v) => !v)}
                              className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              aria-label={showGeminiKey ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showGeminiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-overlay/[0.07] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={rememberGeminiKey}
                              disabled={busy}
                              onChange={(e) => setRememberGeminiKey(e.target.checked)}
                              className="accent-[var(--accent)]"
                            />
                            Zapamiętaj lokalnie
                          </label>
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                          Klucz wysyłany jest bezpośrednio do Google w nagłówku <code className="text-[var(--text-secondary)]">x-goog-api-key</code> — nie przechodzi przez nasz serwer ani repozytorium.
                        </p>
                      </div>

                      <div className="sm:col-span-2">
                        <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Model Gemini</span>
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={geminiModel}
                            disabled={busy}
                            onChange={(e) => {
                              setGeminiModel(e.target.value);
                              saveGeminiModel(e.target.value);
                            }}
                            className="min-w-[220px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)]"
                          >
                            {!geminiModels.some((m) => m.id === geminiModel) && (
                              <option value={geminiModel}>{geminiModel}</option>
                            )}
                            {geminiModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label} · {m.note}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy || loadingModels || !geminiKey.trim()}
                            onClick={() => void handleRefreshGeminiModels()}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-overlay/[0.08] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                            title="Pobiera aktualną listę modeli dostępnych dla Twojego klucza z Google AI Studio"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin' : ''}`} />
                            Odśwież modele
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="sm:col-span-2">
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                            <KeyRound className="h-3 w-3 text-[var(--accent-text)]" />
                            Twój klucz API Groq (zostaje tylko w Twojej przeglądarce)
                          </span>
                          <a
                            href="https://console.groq.com/keys"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] hover:underline"
                          >
                            Darmowy klucz w GroqCloud <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showGroqKey ? 'text' : 'password'}
                              value={groqKey}
                              disabled={busy}
                              onChange={(e) => setGroqKey(e.target.value)}
                              placeholder="gsk_…"
                              autoComplete="off"
                              spellCheck={false}
                              className="font-mono-tabular w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1.5 pr-9 pl-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGroqKey((v) => !v)}
                              className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              aria-label={showGroqKey ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showGroqKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-overlay/[0.07] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={rememberGroqKey}
                              disabled={busy}
                              onChange={(e) => setRememberGroqKey(e.target.checked)}
                              className="accent-[var(--accent)]"
                            />
                            Zapamiętaj lokalnie
                          </label>
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Model tłumaczenia Groq (do whisper-large-v3-turbo)</span>
                        <select
                          value={groqChatModel}
                          disabled={busy}
                          onChange={(e) => {
                            setGroqChatModel(e.target.value);
                            saveGroqChatModel(e.target.value);
                          }}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)]"
                        >
                          {GROQ_CHAT_MODELS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label} · {m.note}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Model rozpoznawania mowy</span>
                    <select
                      value={model}
                      disabled={busy}
                      onChange={(e) => setModel(e.target.value as WhisperModelChoice)}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)]"
                    >
                      {WHISPER_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} · {m.size}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Model tłumaczenia (PL)</span>
                    <select
                      value={translationEngine}
                      disabled={busy || !autoTranslate}
                      onChange={(e) => setTranslationEngine(e.target.value as TranslationEngineChoice)}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)] disabled:opacity-45"
                    >
                      <option value="nllb">NLLB-200 (najlepszy PL · ~895 MB)</option>
                      <option value="m2m100">M2M-100 (lżejszy · ~632 MB)</option>
                    </select>
                  </label>
                </>
              )}

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Język w klipie</span>
              <select
                value={sourceLang}
                disabled={busy}
                onChange={(e) => setSourceLang(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)]"
              >
                {SUPPORTED_SOURCE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Podział na głosy postaci</span>
              <select
                value={speakerMode}
                disabled={busy}
                onChange={(e) => setSpeakerMode(e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2 | 3 | 4))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[var(--text-primary)]"
              >
                <option value="auto">Auto (po wysokości i barwie głosu)</option>
                <option value={1}>1 postać (Narrator)</option>
                <option value={2}>2 postacie</option>
                <option value={3}>3 postacie</option>
                <option value={4}>4 postacie</option>
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-4 pt-1 sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  disabled={busy}
                  onChange={(e) => setAutoTranslate(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Tłumacz automatycznie na polski
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={adaptLength}
                  disabled={busy}
                  onChange={(e) => setAdaptLength(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Skracaj za długie kwestie pod dubbing (≤ 21 zn./s)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={keepOriginalAlt}
                  disabled={busy}
                  onChange={(e) => setKeepOriginalAlt(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Zachowaj oryginał w drugim języku
              </label>
              {engineMode === 'local' && (
                <label
                  className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]"
                  title="Domyślnie używamy stabilnego i lżejszego silnika WASM q8 (77 MB dla Whisper Base zamiast 142 MB dla q4). Włącz WebGPU, jeśli chcesz sprawdzić przyspieszenie karty graficznej."
                >
                  <input
                    type="checkbox"
                    checked={useWebGpu}
                    disabled={busy}
                    onChange={(e) => setUseWebGpu(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Użyj GPU (WebGPU — opcjonalne)
                </label>
              )}
            </div>

            {/* Glosariusz serii dla spójnych tłumaczeń AI */}
            {autoTranslate && engineMode !== 'local' && (
              <div className="rounded-xl border border-overlay/[0.07] bg-[var(--bg-panel)] p-3 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setGlossaryOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-[12px]"
                >
                  <span className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                    <Languages className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    Glosariusz serii ({glossaryEntries.length} haseł)
                    {project.seriesTitle && (
                      <span className="rounded bg-[var(--accent)]/25 px-1.5 py-0.5 text-[12px] font-semibold text-[var(--accent-ink)]">
                        {project.seriesTitle}
                      </span>
                    )}
                    {glossarySyncLabel && (
                      <span className="text-[12px] font-normal text-emerald-300">{glossarySyncLabel}</span>
                    )}
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    {glossaryOpen ? 'Zwiń ▲' : 'Edytuj ▼'}
                  </span>
                </button>
                {glossaryOpen && (
                  <div className="mt-2.5 space-y-2">
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Format: <code className="text-[var(--text-primary)]">angielski = polski | notatka</code> (po jednym haśle w linii). Automatycznie wstrzykiwane do promptu tłumaczenia w <strong>Puli pokoju</strong>, <strong>Groq</strong> i <strong>Gemini</strong>.
                    </p>
                    <textarea
                      value={glossaryText}
                      disabled={busy || glossarySaving}
                      onChange={(e) => setGlossaryText(e.target.value)}
                      rows={5}
                      spellCheck={false}
                      placeholder={'Clean Slate = Czysta Karta | nazwa programu\nMr. Howl = Pan Howl'}
                      className="font-mono-tabular w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={glossarySaving}
                        onClick={() => void handleSaveGlossary(false)}
                        className="rounded-lg border border-overlay/[0.1] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        Zapisz lokalnie
                      </button>
                      {collabSession && (
                        <button
                          type="button"
                          disabled={glossarySaving}
                          onClick={() => void handleSaveGlossary(true)}
                          className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1 text-[12px] font-bold text-white hover:brightness-110 disabled:opacity-50"
                        >
                          {glossarySaving && <Loader2 className="h-3 w-3 animate-spin" />}
                          Zapisz dla całej ekipy
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            </div>
          </div>

          {/* Główne akcje */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={runFromVoicesAi}
              disabled={
                busy ||
                !hasMedia ||
                (engineMode === 'pool' && (!collabSession || !poolStatus?.fairShareEligible)) ||
                (engineMode === 'cloud' && !(cloudProvider === 'groq' ? groqKey.trim() : geminiKey.trim()))
              }
              className="flex items-center gap-2 rounded-xl bg-[var(--text-primary)] px-4 py-2.5 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105 disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : engineMode === 'pool' ? (
                <Users className="h-4 w-4" />
              ) : engineMode === 'cloud' ? (
                <Cloud className="h-4 w-4" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              {engineMode === 'pool'
                ? autoTranslate
                  ? 'Generuj napisy PL z puli pokoju'
                  : 'Rozpoznaj napisy z puli pokoju'
                : engineMode === 'cloud'
                ? autoTranslate
                  ? `Generuj napisy PL (${cloudProvider === 'groq' ? 'Groq' : 'Gemini'})`
                  : `Rozpoznaj napisy (${cloudProvider === 'groq' ? 'Groq' : 'Gemini'})`
                : autoTranslate
                ? 'Rozpoznaj głosy i przetłumacz na PL (lokalnie)'
                : 'Rozpoznaj napisy z głosów (lokalnie)'}
            </button>

            <button
              onClick={runOfflineVad}
              disabled={busy || !hasMedia}
              className="flex items-center gap-1.5 rounded-xl border border-overlay/[0.09] bg-[var(--bg-elevated)] px-3 py-2.5 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
              title="Działa od razu bez internetu i bez pobierania modeli AI — wyznacza czasy wypowiedzi i dzieli mówców"
            >
              <Scissors className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              Tylko sloty z mowy (offline)
            </button>

            <button
              onClick={() => srtInputRef.current?.click()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl border border-overlay/[0.09] bg-[var(--bg-elevated)] px-3 py-2.5 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--text-primary)]" />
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

          <p className="text-[12px] text-[var(--text-muted)]">
            Pierwsze uruchomienie AI pobiera model jednorazowo do pamięci podręcznej przeglądarki (następne startują od razu). Przetwarzanie wideo i głosów odbywa się lokalnie na Twoim komputerze (WebGPU / WASM).
          </p>

          {/* Pasek postępu */}
          {progress && (
            <div className="space-y-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3">
              <div className="flex items-center justify-between gap-2 text-[var(--text-primary)]">
                <span className="flex items-center gap-2 font-semibold">
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-primary)]" />}
                  {progress.stage}
                </span>
                <span className="flex items-center gap-2 font-mono-tabular">
                  {busy && elapsedSec > 0 && (
                    <span className="text-[12px] font-normal text-[var(--text-secondary)]">
                      {elapsedSec}s
                    </span>
                  )}
                  <span className="font-bold text-[var(--text-primary)]">{progress.pct}%</span>
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div className="h-full bg-[var(--text-primary)] transition-all" style={{ width: `${progress.pct}%` }} />
              </div>
              {progress.detail && <div className="truncate text-[12px] text-[var(--text-secondary)]">{progress.detail}</div>}
              {busy && elapsedSec >= 20 && (
                <div className="pt-1 text-[12px] text-amber-300/90">
                  Dłuższe nagrania na CPU trwają chwilę (w przeglądarce bez COOP/COEP działa 1 wątek). Jeśli chcesz szybciej: kliknij Anuluj i wybierz <strong>Whisper Tiny (~41 MB)</strong> albo zaznacz <strong>Użyj GPU (WebGPU)</strong>.
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="space-y-2 rounded-xl border border-red-500/45 bg-red-950/45 p-3 text-red-200">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>{error}</div>
                </div>
                {previewCues.length > 0 && detectedLang !== 'pl' && (
                  <button
                    onClick={retryTranslatePreview}
                    disabled={busy}
                    className="shrink-0 rounded-lg border border-red-300/40 bg-red-900/50 px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-red-800/60 disabled:opacity-40"
                  >
                    Przetłumacz ponownie
                  </button>
                )}
              </div>
              {/(503|przeciążon|high demand|overloaded)/i.test(error) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-red-400/20 pt-2">
                  <span className="text-[12px] text-red-100/90">
                    Google ma chwilowy szczyt obciążenia — przełącz się od razu:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEngineMode('cloud');
                      setCloudProvider('groq');
                      setError(null);
                    }}
                    className="rounded-lg bg-[var(--text-primary)] px-2.5 py-1 text-[12px] font-bold text-[var(--bg-canvas)] hover:brightness-105"
                  >
                    Przełącz na Groq (Whisper v3 Turbo)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEngineMode('local');
                      setError(null);
                    }}
                    className="rounded-lg border border-red-300/35 bg-overlay/[0.06] px-2.5 py-1 text-[12px] font-semibold text-red-100 hover:bg-overlay/[0.12]"
                  >
                    Tryb lokalny (offline)
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Podgląd i edycja przed importem */}
          {previewCues.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[var(--text-primary)]">
                    Podgląd ({previewCues.length} kwestii)
                  </span>
                  <span className="rounded bg-[var(--accent-hover)]/15 px-2 py-0.5 text-[12px] font-bold text-[var(--accent-text)]">
                    {originLabel}
                  </span>
                  <span className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)]">
                    Język: {detectedLang.toUpperCase()} {autoTranslate && detectedLang !== 'pl' ? '→ PL' : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)]">
                    <Users className="h-3 w-3 text-[var(--text-primary)]" /> {speakers.length} {speakers.length === 1 ? 'rola' : 'role'}
                  </span>
                  {shortenedCount > 0 && (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[12px] font-semibold text-emerald-300">
                      Skrócono: {shortenedCount}
                    </span>
                  )}
                  {fastCount > 0 && (
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[12px] font-semibold text-amber-300">
                      Za szybkie: {fastCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {hasMedia && (
                    <button
                      onClick={reclusterSpeakers}
                      disabled={busy}
                      className="flex items-center gap-1 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                      title="Przelicza podział na postacie według aktualnie wybranej liczby mówców bez ponownego uruchamiania AI"
                    >
                      <RefreshCw className="h-3 w-3 text-[var(--accent-text)]" />
                      Przelicz role
                    </button>
                  )}
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                    className="rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)]"
                  >
                    <option value="replace">Zastąp obecny scenariusz</option>
                    <option value="append">Dopisz na końcu osi czasu</option>
                  </select>
                </div>
              </div>

              {speakers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {speakers.map((s) => {
                      const targetSeries = project.seriesId || 'paws-of-purity';
                      const roster = getCastingRosterForSeries(targetSeries);
                      const matchedRoster = roster.find((r) => r.name.toLowerCase() === s.label.toLowerCase());
                      return (
                        <span
                          key={s.speakerIndex}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)]"
                          style={{ borderLeft: `3px solid ${s.color}` }}
                        >
                          <CharacterThumb name={s.label} color={s.color} />
                          <select
                            aria-label={`Przypisz postać dla mówcy ${s.speakerIndex + 1}`}
                            value={matchedRoster ? matchedRoster.key : '__custom__'}
                            onChange={(e) => {
                              const picked = roster.find((r) => r.key === e.target.value);
                              if (!picked) return;
                              setSpeakers((prev) =>
                                prev.map((item) =>
                                  item.speakerIndex === s.speakerIndex
                                    ? {
                                        ...item,
                                        label: picked.name,
                                        color: picked.color,
                                        avatarEmoji: picked.avatarEmoji,
                                      }
                                    : item
                                )
                              );
                            }}
                            className="bg-transparent text-[12px] font-semibold text-[var(--text-primary)] focus:outline-none"
                          >
                            {!matchedRoster && (
                              <option value="__custom__" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                                {s.label}
                              </option>
                            )}
                            {roster.map((r) => (
                              <option key={r.key} value={r.key} className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                                {r.name}
                              </option>
                            ))}
                          </select>
                          <span className="font-mono-tabular text-[var(--text-secondary)]">
                            {s.avgPitchHz} Hz
                          </span>
                          {typeof s.cueCount === 'number' && (
                            <span className="text-[var(--text-muted)]">({s.cueCount})</span>
                          )}
                        </span>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        const mapped = suggestRosterMappingForSpeakers(speakers, getCastingRosterForSeries(project.seriesId));
                        if (mapped.size === 0) return;
                        setSpeakers((prev) =>
                          prev.map((s) => {
                            const hit = mapped.get(s.speakerIndex);
                            if (!hit) return s;
                            return {
                              ...s,
                              label: hit.name,
                              color: hit.color,
                              avatarEmoji: hit.avatarEmoji,
                            };
                          })
                        );
                        onNotify(
                          `Dopasowano ${mapped.size} mówców po wysokości głosu (F0) do obsady (Łapy Oczyszczenia).`,
                          'ok'
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/45 bg-[var(--accent)]/18 px-2.5 py-0.5 text-[12px] font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent)]/30"
                      title="Automatycznie dopasuj wykryte głosy (Mówca 1/2/…) po wysokości F0 do postaci z obsady serialu"
                    >
                      <Users className="h-3 w-3" /> Dopasuj do obsady (Łapy Oczyszczenia)
                    </button>
                  </div>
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
                      className="flex flex-col gap-1.5 rounded-lg border border-overlay/[0.06] bg-[var(--bg-panel)] p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex shrink-0 items-center gap-1.5 sm:w-52">
                        {hasMedia && (
                          <button
                            onClick={() => playPreviewSegment(cue, idx)}
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors ${
                              isPlaying
                                ? 'border-[var(--accent)] bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                                : 'border-overlay/[0.08] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]'
                            }`}
                            title={isPlaying ? 'Zatrzymaj odsłuch' : 'Odsłuchaj ten fragment oryginalnego głosu'}
                          >
                            {isPlaying ? <Square className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 fill-current" />}
                          </button>
                        )}
                        <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                          {formatClock(cue.start)}–{formatClock(cue.end)}
                        </span>
                        <select
                          value={cue.speakerIndex}
                          onChange={(e) => {
                            const nextIdx = Number(e.target.value);
                            setPreviewCues((prev) => prev.map((c, i) => (i === idx ? { ...c, speakerIndex: nextIdx } : c)));
                          }}
                          className="min-w-0 flex-1 rounded border border-overlay/[0.08] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[12px] font-semibold text-[var(--text-primary)]"
                          style={{ borderLeft: `3px solid ${spk?.color ?? '#f4f4f5'}` }}
                        >
                          {speakers.map((s) => (
                            <option key={s.speakerIndex} value={s.speakerIndex}>
                              {s.label}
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
                          className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        {cue.textAlt && (
                          <div className="truncate px-1 text-[12px] text-[var(--text-muted)]">Oryg.: {cue.textAlt}</div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-2">
                        <span
                          className={`font-mono-tabular rounded px-1.5 py-0.5 text-[12px] font-bold ${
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
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-red-400"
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
        <div className="flex items-center justify-between border-t border-[var(--border-strong)] bg-[var(--bg-card)] px-5 py-3">
          <button
            onClick={() => {
              cancelRef.current?.();
              onClose();
            }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
            className="flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            Wrzuć {previewCues.length} kwestii na oś czasu
          </button>
        </div>
      </div>
    </div>
  );
};

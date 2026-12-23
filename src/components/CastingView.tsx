import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookmarkCheck,
  CheckCircle2,
  Copy,
  Download,
  Film,
  GitCompareArrows,
  ImagePlus,
  Loader2,
  Maximize2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  compareCastingCandidates,
  exportCastingToCsv,
  filterCastingCharacters,
  type CastingFilterMode,
} from '../lib/castingTools';
import type {
  CollabSession,
  DubCharacter,
  DubbingProject,
  VoiceMatchScore,
  VoiceSampleRecord,
} from '../types/dubbing';
import {
  CASTING_SERIES_OPTIONS,
  GENERAL_AUDITION_LINES_PL,
  HAZBIN_ROSTER,
  getCastingRosterForSeries,
  type HazbinCharacterTemplate,
} from '../lib/hazbinRoster';
import {
  compressAvatarFileToDataUrl,
  loadCustomAvatarMap,
  removeCustomAvatar,
  saveCustomAvatar,
} from '../lib/avatarStore';
import { CharacterAvatar, CharacterPortraitBanner } from './CharacterAvatar';
import {
  compareAgainstProfile,
  compareVoiceFeatures,
  computeBestCastAssignment,
  extractVoiceFeaturesFromAudioBuffer,
} from '../lib/voiceMatcher';
import {
  decodeMediaBlobToMono16k,
  extractCharacterRefsFromMono16k,
  selectCleanReferenceCues,
} from '../lib/castingRefExtractor';
import { encodePcm16MonoWav } from '../lib/geminiAutoDub';
import { decodeBlobToAudioBuffer, getAudioContext, processVoiceBuffer, triggerBlobDownload } from '../lib/audioEngine';
import { cloneVoicePreset } from '../lib/voicePresets';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { loadMediaBlob, saveMediaBlob } from '../lib/audioStore';
import { downloadRoomAudio } from '../lib/collabClient';
import { uid } from '../lib/timecode';

interface CastingViewProps {
  project: DubbingProject;
  samples: VoiceSampleRecord[];
  collabSession: CollabSession | null;
  defaultNickname: string;
  onSaveSample: (sample: VoiceSampleRecord, blob: Blob) => Promise<void>;
  onDeleteSample: (sampleId: string) => Promise<void>;
  onApplyCastingToProject: (
    assignments: Array<{
      name: string;
      role: string;
      color: string;
      avatarEmoji: string;
      avatarUrl?: string;
      defaultVoicePreset: HazbinCharacterTemplate['defaultVoicePreset'];
      actorName: string;
      suggestedPitchHz: number;
    }>,
  ) => void;
  onSaveCastBindingsToSeries?: (
    seriesId: string,
    bindings: Record<string, { actorName: string; defaultVoicePreset: HazbinCharacterTemplate['defaultVoicePreset'] }>,
  ) => void;
  onApplySuggestedFx?: (
    characterName: string,
    suggestedFx: VoiceMatchScore['suggestedFx'],
  ) => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
  syncedAvatars?: Record<string, string>;
  onSyncCharacterAvatar?: (seriesId: string, characterKey: string, avatarUrl: string | undefined) => void;
}

type CastingTab = 'matrix' | 'characters' | 'team' | 'best';

function scoreTone(pct: number): string {
  if (pct >= 82) return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45';
  if (pct >= 68) return 'bg-[#c93b44]/20 text-[#f6eeee] border-[#e35b64]/45';
  if (pct >= 52) return 'bg-amber-500/18 text-amber-200 border-amber-400/40';
  return 'bg-rose-500/16 text-rose-200 border-rose-400/35';
}

function scoreBarColor(pct: number): string {
  if (pct >= 82) return '#38d9a9';
  if (pct >= 68) return '#f6eeee';
  if (pct >= 52) return '#ffa94d';
  return '#ff5b7f';
}

export const CastingView: React.FC<CastingViewProps> = ({
  project,
  samples,
  collabSession,
  defaultNickname,
  onSaveSample,
  onDeleteSample,
  onApplyCastingToProject,
  onSaveCastBindingsToSeries,
  onApplySuggestedFx,
  onNotify,
  syncedAvatars,
  onSyncCharacterAvatar,
}) => {
  const [tab, setTab] = useState<CastingTab>('matrix');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(() => {
    const known = CASTING_SERIES_OPTIONS.some((o) => o.id === project.seriesId);
    return known && project.seriesId ? project.seriesId : 'paws-of-purity';
  });
  const [matchStrategy, setMatchStrategy] = useState<'natural' | 'with_fx'>('natural');
  const [localAvatars, setLocalAvatars] = useState<Record<string, string>>(() => loadCustomAvatarMap());
  const customAvatars = { ...localAvatars, ...(syncedAvatars ?? {}) };
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const pendingAvatarCharRef = useRef<string | null>(null);
  const [customChars, setCustomChars] = useState<HazbinCharacterTemplate[]>([]);
  const [newCharName, setNewCharName] = useState('');
  const [charQuery, setCharQuery] = useState('');
  const [charFilterMode, setCharFilterMode] = useState<CastingFilterMode>('all');
  const [abCharKey, setAbCharKey] = useState<string>('');
  const [newCollabName, setNewCollabName] = useState(defaultNickname || collabSession?.nickname || '');
  const [selectedLineIdx, setSelectedLineIdx] = useState(0);
  const [selectedPair, setSelectedPair] = useState<{ collabId: string; charKey: string } | null>(null);
  const [inspectedCharKey, setInspectedCharKey] = useState<string | null>(null);

  useEffect(() => {
    if (!inspectedCharKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectedCharKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedCharKey]);

  // Recording state (shared mic recorder for either collaborator or character reference)
  const [recordingTarget, setRecordingTarget] = useState<{
    kind: 'collaborator' | 'character_ref';
    subjectName: string;
    characterKey?: string;
  } | null>(null);
  const [recSec, setRecSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [busyAnalysis, setBusyAnalysis] = useState(false);
  const [mp4ExtractStatus, setMp4ExtractStatus] = useState<string | null>(null);
  const mp4FileRef = useRef<HTMLInputElement | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const timerRef = useRef<number | null>(null);
  const playSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRef = useRef<{
    kind: 'collaborator' | 'character_ref';
    subjectName: string;
    characterKey?: string;
  } | null>(null);

  const activeSeriesRoster = useMemo(
    () => getCastingRosterForSeries(selectedSeriesId),
    [selectedSeriesId],
  );

  const allCharacters = useMemo(() => {
    const allBuiltInKeys = new Set(
      CASTING_SERIES_OPTIONS.flatMap((opt) => getCastingRosterForSeries(opt.id).map((c) => c.key)),
    );
    const baseKeys = new Set([...activeSeriesRoster, ...customChars].map((c) => c.key));
    const roomExtras: HazbinCharacterTemplate[] = [];
    for (const s of samples) {
      if (
        s.kind === 'character_ref' &&
        s.characterKey &&
        !baseKeys.has(s.characterKey) &&
        !allBuiltInKeys.has(s.characterKey)
      ) {
        baseKeys.add(s.characterKey);
        roomExtras.push({
          key: s.characterKey,
          name: s.subjectName,
          role: 'Własna postać z pokoju',
          color: '#e35b64',
          avatarEmoji: '🎭',
          voiceArchetype: 'Profil na podstawie wgranej próbki',
          auditionLinePl: GENERAL_AUDITION_LINES_PL[0],
          defaultVoicePreset: 'studio_pro',
          expectedF0Hz: [110, 260],
          expectedBrightness: 0.55,
          expectedRangeSemitones: 8,
        });
      }
    }
    return [...activeSeriesRoster, ...customChars, ...roomExtras];
  }, [activeSeriesRoster, customChars, samples]);

  const collaboratorSamples = useMemo(
    () => samples.filter((s) => s.kind === 'collaborator'),
    [samples],
  );

  const refByCharKey = useMemo(() => {
    const map = new Map<string, VoiceSampleRecord>();
    for (const s of samples) {
      if (s.kind !== 'character_ref' || !s.characterKey) continue;
      const prev = map.get(s.characterKey);
      if (!prev) {
        map.set(s.characterKey, s);
        continue;
      }
      // Prefer v2 engine profiles, then newer sample timestamps
      const prevVer = prev.features.version ?? 1;
      const curVer = s.features.version ?? 1;
      if (curVer > prevVer || (curVer === prevVer && s.createdAt > prev.createdAt)) {
        map.set(s.characterKey, s);
      }
    }
    return map;
  }, [samples]);

  // Compute full % match matrix (collaboratorId -> charKey -> VoiceMatchScore)
  const scoreMatrix = useMemo(() => {
    const matrix: Record<string, Record<string, VoiceMatchScore>> = {};
    for (const col of collaboratorSamples) {
      matrix[col.id] = {};
      for (const ch of allCharacters) {
        const ref = refByCharKey.get(ch.key);
        matrix[col.id][ch.key] = ref
          ? compareVoiceFeatures(col.features, ref.features, ch.defaultVoicePreset, { strategy: matchStrategy })
          : compareAgainstProfile(col.features, ch, { strategy: matchStrategy });
      }
    }
    return matrix;
  }, [collaboratorSamples, allCharacters, refByCharKey, matchStrategy]);

  const cleanScriptSelections = useMemo(
    () => selectCleanReferenceCues(project, allCharacters),
    [project, allCharacters],
  );

  const legacyV1Count = useMemo(
    () => samples.filter((s) => (s.features.version ?? 1) < 2 && Boolean(s.audioId)).length,
    [samples],
  );

  const v2RefCount = useMemo(
    () => allCharacters.filter((ch) => (refByCharKey.get(ch.key)?.features.version ?? 0) >= 2).length,
    [allCharacters, refByCharKey],
  );

  const charactersWithRefs = useMemo(
    () => allCharacters.filter((ch) => refByCharKey.has(ch.key)),
    [allCharacters, refByCharKey],
  );

  const bestAssignments = useMemo(() => {
    const pool = charactersWithRefs.length > 0 ? charactersWithRefs : allCharacters;
    return computeBestCastAssignment(
      collaboratorSamples.map((c) => ({ id: c.id, name: c.subjectName })),
      pool.map((ch) => ({ key: ch.key, name: ch.name })),
      scoreMatrix,
    );
  }, [collaboratorSamples, charactersWithRefs, allCharacters, scoreMatrix]);

  const activeCollab = selectedPair
    ? collaboratorSamples.find((c) => c.id === selectedPair.collabId) ?? null
    : collaboratorSamples[0] ?? null;
  const activeChar = selectedPair
    ? allCharacters.find((c) => c.key === selectedPair.charKey) ?? null
    : charactersWithRefs[0] ?? allCharacters[0] ?? null;
  const activeScore =
    activeCollab && activeChar ? scoreMatrix[activeCollab.id]?.[activeChar.key] ?? null : null;
  const activeRef = activeChar ? refByCharKey.get(activeChar.key) ?? null : null;
  const inspectedChar = inspectedCharKey
    ? allCharacters.find((c) => c.key === inspectedCharKey) ?? null
    : null;

  const stopPlay = () => {
    try {
      playSrcRef.current?.stop();
    } catch {
      /* ignore */
    }
    playSrcRef.current = null;
  };

  const playSample = async (sample: VoiceSampleRecord) => {
    stopPlay();
    if (!sample.audioId) {
      onNotify('Ta próbka nie ma jeszcze zapisanego pliku audio.', 'info');
      return;
    }
    let blob = await loadMediaBlob(sample.audioId).catch(() => null);
    if (!blob && collabSession) {
      blob = await downloadRoomAudio(collabSession, sample.audioId);
      if (blob) await saveMediaBlob(sample.audioId, blob).catch(() => {});
    }
    if (!blob) {
      onNotify('Nie udało się odtworzyć pliku audio tej próbki.', 'warn');
      return;
    }
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const buf = await decodeBlobToAudioBuffer(blob);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      playSrcRef.current = src;
      src.start();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd odtwarzania próbki.', 'warn');
    }
  };

  const playSampleWithFx = async (sample: VoiceSampleRecord, fx: VoiceMatchScore['suggestedFx']) => {
    stopPlay();
    if (!sample.audioId) {
      onNotify('Ta próbka nie ma jeszcze zapisanego pliku audio.', 'info');
      return;
    }
    let blob = await loadMediaBlob(sample.audioId).catch(() => null);
    if (!blob && collabSession) {
      blob = await downloadRoomAudio(collabSession, sample.audioId);
      if (blob) await saveMediaBlob(sample.audioId, blob).catch(() => {});
    }
    if (!blob) {
      onNotify('Nie udało się odtworzyć pliku audio tej próbki.', 'warn');
      return;
    }
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const rawBuf = await decodeBlobToAudioBuffer(blob);
      const base = cloneVoicePreset(fx.presetId);
      const processed = await processVoiceBuffer(
        rawBuf,
        {
          ...base,
          pitchSemitones: fx.pitchSemitones,
          eqLowDb: fx.eqLowDb,
          eqHighDb: fx.eqHighDb,
          bypass: false,
        },
        0,
        0,
        0.01,
        0.02,
        1
      );
      const src = ctx.createBufferSource();
      src.buffer = processed;
      src.connect(ctx.destination);
      playSrcRef.current = src;
      src.start();
      onNotify(
        `Odsłuch z FX: preset ${fx.presetId}, pitch ${fx.pitchSemitones > 0 ? '+' : ''}${fx.pitchSemitones} st, EQ ${fx.eqLowDb}/${fx.eqHighDb} dB.`,
        'info'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd przetwarzania próbki z FX.', 'warn');
    }
  };

  const analyzeAndSaveBlob = async (
    blob: Blob,
    target: { kind: 'collaborator' | 'character_ref'; subjectName: string; characterKey?: string },
    note = '',
  ) => {
    setBusyAnalysis(true);
    try {
      const decoded = await decodeBlobToAudioBuffer(blob);
      if (decoded.duration < 0.4) {
        onNotify('Próbka jest zbyt krótka (minimum ~0.5 s mowy).', 'warn');
        return;
      }
      const { features, waveform } = extractVoiceFeaturesFromAudioBuffer(decoded);
      const audioId = `${target.kind === 'character_ref' ? 'ref' : 'vsmp'}_${uid('a')}`;
      const existingRef =
        target.kind === 'character_ref' && target.characterKey
          ? refByCharKey.get(target.characterKey)
          : undefined;
      const sample: VoiceSampleRecord = {
        id: existingRef?.id ?? uid(target.kind === 'character_ref' ? 'cref' : 'csmp'),
        roomId: collabSession?.roomId,
        kind: target.kind,
        subjectName: target.subjectName.trim() || 'Nieznany',
        characterKey: target.characterKey ?? null,
        audioId,
        mimeType: blob.type || 'audio/webm',
        durationSec: Number(decoded.duration.toFixed(2)),
        features,
        waveform,
        uploadedBy: collabSession?.nickname || defaultNickname || 'Ja',
        notes: note,
        createdAt: Date.now(),
      };
      await onSaveSample(sample, blob);
      onNotify(
        target.kind === 'character_ref'
          ? `Zapisano referencję postaci „${sample.subjectName}” (F0 ${Math.round(features.f0MedianHz)} Hz).`
          : `Zapisano próbkę głosu „${sample.subjectName}” (F0 ${Math.round(features.f0MedianHz)} Hz)!`,
        'ok',
      );
      if (target.kind === 'collaborator') {
        setSelectedPair((prev) => ({
          collabId: sample.id,
          charKey: prev?.charKey || activeChar?.key || HAZBIN_ROSTER[0].key,
        }));
      } else if (target.characterKey) {
        setSelectedPair((prev) => ({
          collabId: prev?.collabId || collaboratorSamples[0]?.id || '',
          charKey: target.characterKey!,
        }));
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Nie udało się przeanalizować pliku audio.', 'warn');
    } finally {
      setBusyAnalysis(false);
    }
  };

  const toggleRecording = async (target: {
    kind: 'collaborator' | 'character_ref';
    subjectName: string;
    characterKey?: string;
  }) => {
    if (recordingTarget) {
      const sess = micRef.current;
      const prevTarget = recordingTarget;
      if (timerRef.current) window.clearInterval(timerRef.current);
      setRecordingTarget(null);
      setMicLevel(0);
      micRef.current = null;
      if (!sess) return;
      try {
        const blob = await sess.stop();
        await analyzeAndSaveBlob(blob, prevTarget);
      } catch (e) {
        onNotify(e instanceof Error ? e.message : 'Błąd nagrywania próbki.', 'warn');
      }
      return;
    }

    if (!target.subjectName.trim()) {
      onNotify('Najpierw wpisz imię/nick współpracownika.', 'warn');
      return;
    }

    try {
      stopPlay();
      const sess = await startMicSession((lv) => setMicLevel(lv));
      micRef.current = sess;
      setRecordingTarget(target);
      setRecSec(0);
      const t0 = performance.now();
      timerRef.current = window.setInterval(() => setRecSec((performance.now() - t0) / 1000), 80);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.', 'warn');
    }
  };

  const triggerFileUpload = (target: {
    kind: 'collaborator' | 'character_ref';
    subjectName: string;
    characterKey?: string;
  }) => {
    if (!target.subjectName.trim()) {
      onNotify('Najpierw wpisz imię/nick współpracownika.', 'warn');
      return;
    }
    pendingUploadRef.current = target;
    fileRef.current?.click();
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = pendingUploadRef.current;
    pendingUploadRef.current = null;
    if (!file || !target) return;
    await analyzeAndSaveBlob(file, target, file.name);
  };

  const extractRefsFromMediaBlob = async (blob: Blob, sourceLabel: string) => {
    if (cleanScriptSelections.length === 0) {
      onNotify('W tym projekcie nie znaleziono czystych kwestii pasujących do postaci wybranego serialu.', 'warn');
      return;
    }
    setBusyAnalysis(true);
    setMp4ExtractStatus(`Dekodowanie audio z ${sourceLabel}…`);
    try {
      const { mono, sampleRate } = await decodeMediaBlobToMono16k(blob);
      const extracted = extractCharacterRefsFromMono16k(mono, sampleRate, project, allCharacters, {
        maxCuesPerChar: 8,
        onProgress: (name, idx, total) => setMp4ExtractStatus(`Wycinanie głosu: ${name} (${idx}/${total})…`),
      });
      if (extracted.length === 0) {
        onNotify('Nie udało się wyodrębnić wystarczająco czystych kwestii z pliku wideo.', 'warn');
        return;
      }

      for (let i = 0; i < extracted.length; i++) {
        const item = extracted[i];
        setMp4ExtractStatus(`Zapisywanie referencji: ${item.characterName} (${i + 1}/${extracted.length})…`);
        // Remove previous reference(s) for this character to avoid stale v1 duplicates
        const existingRefs = samples.filter((s) => s.kind === 'character_ref' && s.characterKey === item.characterKey);
        for (const old of existingRefs) {
          await onDeleteSample(old.id).catch(() => {});
        }
        const wavBytes = encodePcm16MonoWav(item.mono16k, sampleRate);
        const wavBlob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
        const audioId = `ref_${uid('a')}`;
        const sample: VoiceSampleRecord = {
          id: uid('vs'),
          roomId: collabSession?.roomId,
          kind: 'character_ref',
          subjectName: item.characterName,
          characterKey: item.characterKey,
          audioId,
          mimeType: 'audio/wav',
          durationSec: item.durationSec,
          features: item.features,
          waveform: item.waveform,
          uploadedBy: collabSession?.nickname || defaultNickname || 'Studio',
          notes: `Auto z MP4 (${item.usedCues} kwestii${item.rejectedCues > 0 ? `, odrz. ${item.rejectedCues}` : ''}, jakość ${Math.round(item.sampleQuality * 100)}%)`,
          createdAt: Date.now(),
        };
        await onSaveSample(sample, wavBlob);
      }

      onNotify(
        `Gotowe! Wycięto referencje v2 dla ${extracted.length} postaci z ${sourceLabel} (tryb audio-do-audio aktywny).`,
        'ok',
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Nie udało się odczytać ścieżki audio z pliku MP4.', 'warn');
    } finally {
      setMp4ExtractStatus(null);
      setBusyAnalysis(false);
    }
  };

  const handleExtractRefsFromProjectMp4 = async () => {
    if (cleanScriptSelections.length === 0) {
      onNotify('Otwórz projekt z kwestiami (np. Łapy Oczyszczenia — Pilot), aby wyciąć głosy postaci z MP4.', 'info');
      return;
    }
    const candidateId = project.originalAudio.audioId || project.video.videoId;
    if (candidateId) {
      setMp4ExtractStatus('Szukanie wgranego pliku MP4/audio w pamięci lokalnej…');
      const storedBlob = await loadMediaBlob(candidateId).catch(() => null);
      if (storedBlob) {
        const label = project.video.fileName || 'wgranego MP4';
        await extractRefsFromMediaBlob(storedBlob, label);
        return;
      }
      setMp4ExtractStatus(null);
    }
    mp4FileRef.current?.click();
  };

  const handleMp4FilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await extractRefsFromMediaBlob(file, file.name);
  };

  const handleUpgradeLegacySamples = async () => {
    const legacy = samples.filter((s) => (s.features.version ?? 1) < 2 && Boolean(s.audioId));
    if (legacy.length === 0) return;
    setBusyAnalysis(true);
    let upgraded = 0;
    try {
      for (let i = 0; i < legacy.length; i++) {
        const s = legacy[i];
        setMp4ExtractStatus(`Przeliczanie próbki v2: ${s.subjectName} (${i + 1}/${legacy.length})…`);
        let blob = await loadMediaBlob(s.audioId!).catch(() => null);
        if (!blob && collabSession && s.audioId) {
          blob = await downloadRoomAudio(collabSession, s.audioId).catch(() => null);
          if (blob) await saveMediaBlob(s.audioId, blob).catch(() => {});
        }
        if (!blob) continue;
        const decoded = await decodeBlobToAudioBuffer(blob);
        const { features, waveform } = extractVoiceFeaturesFromAudioBuffer(decoded);
        await onSaveSample({ ...s, features, waveform, createdAt: Date.now() }, blob);
        upgraded += 1;
      }
      onNotify(
        upgraded > 0
          ? `Przeliczono ${upgraded} próbek nowym silnikiem akustycznym v2 (YIN + voiced-only MFCC)!`
          : 'Nie znaleziono plików audio do przeliczenia.',
        upgraded > 0 ? 'ok' : 'warn',
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd przeliczania próbek.', 'warn');
    } finally {
      setMp4ExtractStatus(null);
      setBusyAnalysis(false);
    }
  };

  const handleAddCustomChar = () => {
    const clean = newCharName.trim();
    if (!clean) return;
    const key = `custom-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`;
    setCustomChars((prev) => [
      ...prev,
      {
        key,
        name: clean,
        role: 'Własna postać',
        color: '#e35b64',
        avatarEmoji: '🎭',
        voiceArchetype: 'Wgraj próbkę referencyjną, aby obliczyć dopasowanie %',
        auditionLinePl: GENERAL_AUDITION_LINES_PL[0],
        defaultVoicePreset: 'studio_pro',
        expectedF0Hz: [120, 240],
        expectedBrightness: 0.55,
        expectedRangeSemitones: 8,
      },
    ]);
    setNewCharName('');
    onNotify(`Dodano postać „${clean}”. Wgraj jej próbkę referencyjną!`, 'ok');
  };

  const buildCastingReportMd = () => {
    const lines = [
      `# 🎙️ Karta obsady — ${project.title}`,
      collabSession ? `> Pokój: **${collabSession.roomId}**` : '> Tryb lokalny',
      '',
      '| Postać | Głos (kandydat) | Dopasowanie | Sugerowany FX | Pitch / EQ |',
      '| --- | --- | :---: | --- | --- |',
    ];
    for (const a of bestAssignments) {
      const tpl = allCharacters.find((c) => c.key === a.characterKey);
      const fx = a.score.suggestedFx;
      const pitchStr = `${fx.pitchSemitones > 0 ? '+' : ''}${fx.pitchSemitones} st`;
      const eqStr = `L${fx.eqLowDb >= 0 ? '+' : ''}${fx.eqLowDb} H${fx.eqHighDb >= 0 ? '+' : ''}${fx.eqHighDb}`;
      lines.push(
        `| ${tpl?.avatarEmoji ?? '🎭'} **${tpl?.name ?? a.characterKey}** | ${a.collaboratorName} | **${a.score.overall}%** | \`${fx.presetId}\` | ${pitchStr} / ${eqStr} |`
      );
    }
    return lines.join('\n');
  };

  const handleCopyCastingDiscord = async () => {
    if (bestAssignments.length === 0) {
      onNotify('Brak dopasowań do skopiowania — dodaj próbki ekipy.', 'warn');
      return;
    }
    const header = `**🎙️ Karta obsady — ${project.title}**${collabSession ? ` (Pokój \`${collabSession.roomId}\`)` : ''}`;
    const body = bestAssignments.map((a) => {
      const tpl = allCharacters.find((c) => c.key === a.characterKey);
      const fx = a.score.suggestedFx;
      return `• ${tpl?.avatarEmoji ?? '🎭'} **${tpl?.name ?? a.characterKey}** → ${a.collaboratorName} (**${a.score.overall}%**, FX: \`${fx.presetId}\`, ${fx.pitchSemitones > 0 ? '+' : ''}${fx.pitchSemitones} st)`;
    });
    const text = [header, ...body].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Skopiowano kartę obsady w formacie Discord!', 'ok');
    } catch {
      onNotify('Nie udało się skopiować do schowka.', 'warn');
    }
  };

  const handleDownloadCastingMd = () => {
    if (bestAssignments.length === 0) {
      onNotify('Brak dopasowań do eksportu — dodaj próbki ekipy.', 'warn');
      return;
    }
    const md = buildCastingReportMd();
    triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'karta-obsady-haraka.md');
    onNotify('Pobrano raport obsady (.md).', 'ok');
  };

  const handleDownloadCastingCsv = () => {
    if (bestAssignments.length === 0) {
      onNotify('Brak dopasowań do eksportu CSV — dodaj próbki ekipy.', 'warn');
      return;
    }
    const csv = exportCastingToCsv(project.title, bestAssignments, allCharacters);
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'karta-obsady-haraka.csv');
    onNotify('Pobrano kartę obsady (.csv, Excel UTF-8).', 'ok');
  };

  const handleAvatarFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const charKey = pendingAvatarCharRef.current;
    pendingAvatarCharRef.current = null;
    if (!file || !charKey) return;
    try {
      const dataUrl = await compressAvatarFileToDataUrl(file, 224);
      setLocalAvatars(saveCustomAvatar(charKey, dataUrl));
      onSyncCharacterAvatar?.(selectedSeriesId, charKey, dataUrl);
      onNotify(
        onSyncCharacterAvatar
          ? 'Zaktualizowano portret postaci i zsynchronizowano z pokojem!'
          : 'Zaktualizowano portret postaci na tym urządzeniu.',
        'ok',
      );
    } catch {
      onNotify('Nie udało się odczytać wybranego obrazu.', 'warn');
    }
  };

  const triggerAvatarUpload = (charKey: string) => {
    pendingAvatarCharRef.current = charKey;
    avatarFileRef.current?.click();
  };

  const handleApplyBestCast = () => {
    if (bestAssignments.length === 0) {
      onNotify('Dodaj najpierw co najmniej jedną próbkę współpracownika.', 'warn');
      return;
    }
    const items = bestAssignments.map((a) => {
      const tpl = allCharacters.find((c) => c.key === a.characterKey) ?? HAZBIN_ROSTER[0];
      const ref = refByCharKey.get(a.characterKey);
      const col = collaboratorSamples.find((c) => c.id === a.collaboratorId);
      return {
        name: tpl.name,
        role: `${tpl.role} · Głos: ${a.collaboratorName} (${a.score.overall}%)`,
        color: tpl.color,
        avatarEmoji: tpl.avatarEmoji,
        avatarUrl: customAvatars[tpl.key] ?? tpl.avatarUrl,
        defaultVoicePreset: a.score.suggestedFx.presetId,
        actorName: a.collaboratorName,
        suggestedPitchHz: Math.round(ref?.features.f0MedianHz ?? col?.features.f0MedianHz ?? 165),
      };
    });
    onApplyCastingToProject(items);
  };

  const handleSaveToSeriesCast = () => {
    if (!onSaveCastBindingsToSeries || bestAssignments.length === 0) return;
    const bindings: Record<string, { actorName: string; defaultVoicePreset: HazbinCharacterTemplate['defaultVoicePreset'] }> = {};
    for (const a of bestAssignments) {
      bindings[a.characterKey] = {
        actorName: a.collaboratorName,
        defaultVoicePreset: a.score.suggestedFx.presetId,
      };
    }
    onSaveCastBindingsToSeries(selectedSeriesId, bindings);
  };

  const existingCharNames = new Set(project.characters.map((c: DubCharacter) => c.name.toLowerCase()));

  return (
    <div className="h-full overflow-y-auto bg-[#070405] p-4 sm:p-6">
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={handleFilePicked}
      />
      <input
        ref={avatarFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarFilePicked}
      />

      <div className="mx-auto max-w-7xl space-y-5">
        {/* Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl border border-[#c93b44]/40 bg-gradient-to-br from-[#280e15] via-[#14080b] to-[#1a0a0f] p-5 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex max-w-2xl items-start gap-4">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="hidden h-16 w-16 shrink-0 rounded-full border border-[#f6eeee]/30 object-cover shadow-[0_0_24px_rgba(201,59,68,0.48)] sm:block"
              />
              <div>
                <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#e35b64]/45 bg-[#c93b44]/18 px-2.5 py-0.5 text-[11px] font-bold text-[#ffd2d6]">
                  <Sparkles className="h-3 w-3" /> Inteligentny Casting bez ręcznych próbek postaci
                </div>
              <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                Dopasowanie głosów ekipy <span className="text-[#f6eeee]">(%)</span>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#dfc5c8] sm:text-sm">
                Nie musisz wrzucać próbek postaci! Algorytm porównuje głosy ekipy z pełnymi profilami akustycznymi{' '}
                (<strong>rejestr P10–P90</strong>, <strong>jasność</strong>, <strong>chrypa/faktura</strong>,{' '}
                <strong>ekspresja</strong> i <strong>tempo mowy</strong>) dla wszystkich 3 seriali — a jeśli wgrasz
                oryginał, dodatkowo uruchamia dokładne porównanie <strong>MFCC + Log-Mel</strong>.
              </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl border border-white/[0.08] bg-black/35 px-3 py-2 text-center">
                <div className="font-mono-tabular text-lg font-bold text-[#f6eeee]">{collaboratorSamples.length}</div>
                <div className="text-[10px] text-[#b39498]">Próbki ekipy</div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-black/35 px-3 py-2 text-center">
                <div className="font-mono-tabular text-lg font-bold text-[#ff5b7f]">
                  {charactersWithRefs.length}/{allCharacters.length}
                </div>
                <div className="text-[10px] text-[#b39498]">Próbki postaci</div>
              </div>
              <button
                onClick={handleApplyBestCast}
                disabled={bestAssignments.length === 0}
                className="comic-badge flex items-center gap-1.5 rounded-xl bg-[#f6eeee] px-3.5 py-2.5 text-xs font-bold text-[#14070a] hover:brightness-105 disabled:opacity-40"
              >
                <Wand2 className="h-4 w-4" /> Wrzuć najlepszą obsadę do Studia
              </button>
              <button
                onClick={handleCopyCastingDiscord}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[#f0dede] hover:bg-white/[0.1] disabled:opacity-35"
                title="Kopiuj kartę obsady do wklejenia na Discordzie"
              >
                <Copy className="h-3.5 w-3.5 text-[#e35b64]" /> Discord
              </button>
              <button
                onClick={handleDownloadCastingMd}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[#f0dede] hover:bg-white/[0.1] disabled:opacity-35"
                title="Pobierz raport obsady (.md)"
              >
                <Download className="h-3.5 w-3.5 text-[#e35b64]" /> .MD
              </button>
              <button
                onClick={handleDownloadCastingCsv}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[#f0dede] hover:bg-white/[0.1] disabled:opacity-35"
                title="Pobierz kartę obsady jako CSV (Excel UTF-8)"
              >
                <Download className="h-3.5 w-3.5 text-[#e35b64]" /> CSV
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-[11px] text-[#b39498]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#9f8286]">Serial:</span>
              {CASTING_SERIES_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedSeriesId(opt.id);
                    setSelectedPair(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    selectedSeriesId === opt.id
                      ? 'bg-[#c93b44] text-white shadow'
                      : 'border border-white/[0.08] bg-black/35 text-[#d8c0c3] hover:border-[#e35b64]/50 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#9f8286]">Tryb:</span>
              <button
                type="button"
                onClick={() => setMatchStrategy('natural')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  matchStrategy === 'natural'
                    ? 'bg-[#f6eeee] text-[#14070a]'
                    : 'border border-white/[0.08] bg-black/35 text-[#d8c0c3] hover:text-white'
                }`}
                title="Preferuj role pasujące bez zmiany wysokości głosu"
              >
                Naturalny głos
              </button>
              <button
                type="button"
                onClick={() => setMatchStrategy('with_fx')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  matchStrategy === 'with_fx'
                    ? 'bg-[#f6eeee] text-[#14070a]'
                    : 'border border-white/[0.08] bg-black/35 text-[#d8c0c3] hover:text-white'
                }`}
                title="Uwzględnij lekką korektę pitch ±4 półtony i EQ"
              >
                Z korektą FX (±4 st)
              </button>
            </div>
          </div>

          {/* MP4 Auto-Reference Extraction & v2 Engine Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#e35b64]/28 bg-[#16090e]/90 px-3.5 py-2.5 text-[11px]">
            <div className="flex min-w-0 items-center gap-2 text-[#e6d0d3]">
              <Film className="h-4 w-4 shrink-0 text-[#e35b64]" />
              <div className="min-w-0">
                <div className="font-bold text-[#f6eeee]">
                  Silnik Casting v2 (YIN + voiced-only MFCC)
                  {v2RefCount > 0 && (
                    <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                      {v2RefCount}/{allCharacters.length} referencji v2
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[#b39498]">
                  {cleanScriptSelections.length > 0
                    ? `Gotowe do wycięcia z MP4 po kwestiach projektu: ${cleanScriptSelections.length} postaci (uśrednia do 8 najczystszych zdań bez nakładek).`
                    : 'Aby wyciąć czyste referencje z MP4, otwórz projekt z rozpisanymi kwestiami (np. Łapy Oczyszczenia — Pilot).'}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {legacyV1Count > 0 && (
                <button
                  type="button"
                  disabled={busyAnalysis}
                  onClick={() => void handleUpgradeLegacySamples()}
                  className="flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 hover:bg-amber-950/60 disabled:opacity-45"
                  title="Przelicza starsze próbki v1 nowym algorytmem v2"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Przelicz v1→v2 ({legacyV1Count})
                </button>
              )}
              <button
                type="button"
                disabled={busyAnalysis || cleanScriptSelections.length === 0}
                onClick={() => void handleExtractRefsFromProjectMp4()}
                className="flex items-center gap-1.5 rounded-lg bg-[#c93b44] px-3 py-1.5 text-[11px] font-bold text-[#fff7f7] transition hover:brightness-110 disabled:opacity-40"
                title="Wycina po 6–8 czystych kwestii każdej postaci z wgranego MP4 (lub wskazanego pliku z dysku)"
              >
                {mp4ExtractStatus ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                {v2RefCount > 0 ? 'Odśwież głosy z MP4' : 'Wytnij głosy z MP4'}
              </button>
              <input
                ref={mp4FileRef}
                type="file"
                accept="video/*,audio/*"
                className="hidden"
                onChange={(e) => void handleMp4FilePicked(e)}
              />
            </div>
          </div>
          {mp4ExtractStatus && (
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#e35b64]/35 bg-[#c93b44]/12 px-3 py-1.5 text-[11px] text-[#ffd6d9]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-[#e35b64]" />
              <span>{mp4ExtractStatus}</span>
            </div>
          )}
        </div>

        {/* Recording Live Bar */}
        {recordingTarget && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c93b44] bg-[#c93b44]/15 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 animate-pulse rounded-full bg-[#c93b44]" />
              <div>
                <div className="text-sm font-bold text-white">
                  Nagrywanie: {recordingTarget.subjectName}{' '}
                  <span className="font-mono-tabular text-[#f6eeee]">({recSec.toFixed(1)} s)</span>
                </div>
                <div className="text-xs text-[#d8c0c3]">
                  Mów wyraźnie przez 4–10 sekund (najlepiej w swoim naturalnym tonie lub wczuwając się w rolę).
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-2.5 w-32 overflow-hidden rounded-full bg-black/50">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-[#f6eeee] to-[#c93b44] transition-all"
                  style={{ width: `${Math.min(100, Math.round(micLevel * 180))}%` }}
                />
              </div>
              <button
                onClick={() => toggleRecording(recordingTarget)}
                className="flex items-center gap-1.5 rounded-lg bg-[#c93b44] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> Stop i analizuj
              </button>
            </div>
          </div>
        )}

        {busyAnalysis && (
          <div className="rounded-xl border border-[#e35b64]/40 bg-[#e35b64]/10 px-4 py-2.5 text-xs font-semibold text-[#f6c9ce]">
            Analizuję widmo akustyczne, wysokość F0, 12 pasm Log-Mel oraz współczynniki MFCC…
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1 rounded-xl border border-white/[0.06] bg-[#0f0609] p-1">
            {(
              [
                { id: 'matrix', label: 'Macierz dopasowań %' },
                { id: 'characters', label: `Postacie & Referencje (${allCharacters.length})` },
                { id: 'team', label: `Głosy ekipy (${collaboratorSamples.length})` },
                { id: 'best', label: 'Auto-obsada' },
              ] as Array<{ id: CastingTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === t.id ? 'bg-[#f6eeee] text-[#14070a]' : 'text-[#d8c0c3] hover:bg-[#231017] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Quick Add Collaborator Sample */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newCollabName}
              onChange={(e) => setNewCollabName(e.target.value)}
              placeholder="Nick współpracownika…"
              maxLength={40}
              className="w-44 rounded-lg border border-white/[0.08] bg-[#11080b] px-2.5 py-1.5 text-xs text-white placeholder:text-[#84666b] focus:border-[#e35b64] focus:outline-none"
            />
            <button
              onClick={() =>
                toggleRecording({
                  kind: 'collaborator',
                  subjectName: newCollabName || collabSession?.nickname || 'Kandydat',
                })
              }
              className="flex items-center gap-1 rounded-lg bg-[#c93b44] px-3 py-1.5 text-xs font-bold text-white hover:brightness-110"
            >
              <Mic className="h-3.5 w-3.5" /> Nagraj swój głos
            </button>
            <button
              onClick={() =>
                triggerFileUpload({
                  kind: 'collaborator',
                  subjectName: newCollabName || collabSession?.nickname || 'Kandydat',
                })
              }
              className="flex items-center gap-1 rounded-lg border border-[#44222c] bg-[#1f0e13] px-3 py-1.5 text-xs font-semibold text-[#efe3e3] hover:border-[#e35b64]"
            >
              <Upload className="h-3.5 w-3.5 text-[#e35b64]" /> Wgraj próbkę
            </button>
          </div>
        </div>

        {/* Audition line prompt */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#10080b] px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-[#f6eeee]">Kwestia próbna do nagrania: </span>
            <span className="italic text-[#efe3e3]">
              „{GENERAL_AUDITION_LINES_PL[selectedLineIdx % GENERAL_AUDITION_LINES_PL.length]}”
            </span>
          </div>
          <button
            onClick={() => setSelectedLineIdx((i) => i + 1)}
            className="text-[11px] font-semibold text-[#e35b64] hover:underline"
          >
            Losuj inną kwestię →
          </button>
        </div>

        {/* TAB: MATRIX */}
        {tab === 'matrix' && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="overflow-hidden rounded-2xl border border-white/[0.065] bg-[#11080b]">
              {collaboratorSamples.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 p-12 text-center">
                  <Users className="h-10 w-10 text-[#7f6267]" />
                  <div className="text-sm font-bold text-white">Dodaj pierwszą próbkę głosu z ekipy</div>
                  <p className="max-w-md text-xs text-[#b39498]">
                    Wpisz nick u góry i kliknij <strong>„Nagraj swój głos”</strong> lub <strong>„Wgraj próbkę”</strong>.
                    Następnie przejdź do zakładki <strong>„Postacie & Referencje”</strong> i wrzuć oryginalne klipy
                    głosowe postaci z <em>Hazbin Hotel</em>, aby porównać realną barwę MFCC/Mel i wysokość F0!
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] bg-[#0f0609]">
                        <th className="sticky left-0 z-10 min-w-[235px] bg-[#0f0609] px-3.5 py-2.5 font-bold text-[#d8c0c3]">
                          Postać \ Współpracownik
                        </th>
                        {collaboratorSamples.map((col) => (
                          <th key={col.id} className="px-2.5 py-2.5 text-center">
                            <div className="font-bold text-white">{col.subjectName}</div>
                            <div className="font-mono-tabular text-[10px] font-normal text-[#b39498]">
                              {Math.round(col.features.f0MedianHz)} Hz · {col.durationSec.toFixed(1)}s
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#271319]">
                      {allCharacters.map((ch) => {
                        const ref = refByCharKey.get(ch.key);
                        return (
                          <tr key={ch.key} className="hover:bg-[#1d0d12]">
                            <td className="sticky left-0 z-10 min-w-[235px] bg-[#11080b] px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => setInspectedCharKey(ch.key)}
                                title={`Otwórz kartę postaci: ${ch.name}`}
                                className="group flex w-full items-center gap-3 rounded-xl text-left transition hover:bg-white/[0.04] focus:outline-none focus:ring-1 focus:ring-[#e35b64]"
                              >
                                <div className="relative shrink-0">
                                  <CharacterAvatar
                                    name={ch.name}
                                    characterKey={ch.key}
                                    color={ch.color}
                                    avatarUrl={ch.avatarUrl}
                                    customAvatars={customAvatars}
                                    size="lg"
                                    rounded="xl"
                                    className="transition-transform duration-200 group-hover:scale-105"
                                  />
                                </div>
                                <div className="min-w-0 flex-1 pr-1">
                                  <div className="truncate text-[13px] font-bold text-white group-hover:text-[#ffd6d9]">
                                    {ch.name}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                                    {ref ? (
                                      <span className="text-emerald-300">
                                        ● Oryginał {Math.round(ref.features.f0MedianHz)} Hz
                                      </span>
                                    ) : (
                                      <span className="text-[#a88a8f]">
                                        ○ {ch.expectedF0Hz[0]}–{ch.expectedF0Hz[1]} Hz
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            </td>
                            {collaboratorSamples.map((col) => {
                              const sc = scoreMatrix[col.id]?.[ch.key];
                              const selected = activeCollab?.id === col.id && activeChar?.key === ch.key;
                              if (!sc) return <td key={col.id} />;
                              return (
                                <td key={col.id} className="px-2 py-2 text-center">
                                  <button
                                    onClick={() => setSelectedPair({ collabId: col.id, charKey: ch.key })}
                                    className={`inline-flex min-w-16 flex-col items-center rounded-lg border px-2.5 py-1 transition ${scoreTone(
                                      sc.overall,
                                    )} ${selected ? 'ring-2 ring-white' : 'hover:brightness-110'}`}
                                  >
                                    <span className="font-mono-tabular text-sm font-bold leading-none">
                                      {sc.overall}%
                                    </span>
                                    <span className="mt-0.5 text-[9px] opacity-80">
                                      {sc.mode === 'sample' ? 'audio' : 'profil'}
                                    </span>
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Detail comparison sidebar */}
            <aside className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11080b] shadow-2xl xl:sticky xl:top-4 xl:self-start">
              {activeCollab && activeChar && activeScore ? (
                <div>
                  <CharacterPortraitBanner
                    name={activeChar.name}
                    characterKey={activeChar.key}
                    color={activeChar.color}
                    avatarUrl={activeChar.avatarUrl}
                    customAvatars={customAvatars}
                    className="h-56 w-full"
                    onClick={() => setInspectedCharKey(activeChar.key)}
                    title={`Kliknij, aby otworzyć pełną kartę postaci: ${activeChar.name}`}
                    topLeft={
                      <span className="rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#f3e1e3] backdrop-blur-md">
                        Karta postaci
                      </span>
                    }
                    topRight={
                      <>
                        <div
                          className="flex h-12 min-w-12 items-center justify-center rounded-xl border-2 px-2 font-mono-tabular text-base font-bold shadow-lg backdrop-blur-md"
                          style={{
                            borderColor: scoreBarColor(activeScore.overall),
                            color: scoreBarColor(activeScore.overall),
                            backgroundColor: 'rgba(11, 5, 8, 0.78)',
                          }}
                        >
                          {activeScore.overall}%
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedCharKey(activeChar.key);
                          }}
                          title="Powiększ kartę postaci"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-black/55 text-white/90 backdrop-blur-md transition hover:bg-black/80"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    }
                    bottomContent={
                      <div>
                        <div className="text-[11px] font-semibold text-[#ffd6d9]">
                          {activeCollab.subjectName} → {activeScore.verdict}
                        </div>
                        <h3 className="font-display text-2xl font-bold leading-tight text-white drop-shadow">
                          {activeChar.name}
                        </h3>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-[#e0c8cb]">
                          {activeChar.role}
                        </p>
                      </div>
                    }
                  />
                  <div className="space-y-4 p-4">

                  {activeScore.mode === 'profile' ? (
                    <div className="rounded-xl border border-[#e35b64]/35 bg-[#c93b44]/12 p-2.5 text-[11px] text-[#f3d4d7]">
                      Analiza <strong>bez próbki postaci</strong> ({activeScore.matchStrategy === 'with_fx' ? 'tryb Z korektą FX ±4 st' : 'tryb Naturalny głos'}).
                      Porównuje rejestr P10–P90, jasność, chrypę, ekspresję i tempo mowy.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-[11px] text-emerald-100">
                      Tryb <strong>audio-do-audio (v2)</strong> · {activeScore.matchStrategy === 'with_fx' ? 'Z korektą FX (±4 st)' : 'Naturalny głos'} · pewność:{' '}
                      <strong>{activeScore.confidence === 'high' ? 'wysoka' : activeScore.confidence === 'medium' ? 'średnia' : 'niska'}</strong>
                      {activeChar && (refByCharKey.get(activeChar.key)?.features.segmentCount ?? 0) >= 2 && (
                        <> · uśrednione z <strong>{refByCharKey.get(activeChar.key)?.features.segmentCount}</strong> czystych kwestii</>
                      )}
                    </div>
                  )}

                  {/* Reasons & Cautions */}
                  {((activeScore.reasons?.length ?? 0) > 0 || (activeScore.cautions?.length ?? 0) > 0) && (
                    <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-[#0f0609] p-2.5 text-[11px]">
                      {activeScore.reasons?.map((r, i) => (
                        <div key={`r-${i}`} className="flex items-start gap-1.5 text-emerald-200">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          <span>{r}</span>
                        </div>
                      ))}
                      {activeScore.cautions?.map((c, i) => (
                        <div key={`c-${i}`} className="flex items-start gap-1.5 text-amber-200">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span>{c}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 5 component bars */}
                  <div className="space-y-2.5 text-xs">
                    {(activeScore.mode === 'profile'
                      ? [
                          { label: 'Rejestr F0 (P10–P90)', value: activeScore.pitchScore },
                          { label: 'Jasność (centroid + rolloff)', value: activeScore.brightnessScore },
                          { label: 'Faktura / chrypa głosu', value: activeScore.textureScore ?? activeScore.timbreScore },
                          { label: 'Ekspresja i intonacja', value: activeScore.rangeScore },
                          { label: 'Energia i tempo mowy', value: activeScore.energyScore ?? activeScore.dynamicsScore },
                        ]
                      : [
                          { label: 'Barwa (MFCC + Log-Mel, 35%)', value: activeScore.timbreScore },
                          { label: 'Wysokość tonu F0 (30%)', value: activeScore.pitchScore },
                          { label: 'Jasność i faktura (13%)', value: activeScore.brightnessScore },
                          { label: 'Zakres i ekspresja (12%)', value: activeScore.rangeScore },
                          { label: 'Dynamika głosu (10%)', value: activeScore.dynamicsScore },
                        ]
                    ).map((row) => (
                      <div key={row.label}>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-[#d8c0c3]">{row.label}</span>
                          <span className="font-mono-tabular font-bold text-white">{row.value}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#261219]">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${row.value}%`, backgroundColor: scoreBarColor(row.value) }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quick stats */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0f0609] p-2.5 text-[11px]">
                    <div>
                      <div className="text-[#96777c]">F0 {activeCollab.subjectName}</div>
                      <div className="font-mono-tabular font-bold text-white">
                        {Math.round(activeCollab.features.f0MedianHz)} Hz
                      </div>
                    </div>
                    <div>
                      <div className="text-[#96777c]">
                        {activeRef ? `F0 ${activeChar.name}` : 'Zakres postaci'}
                      </div>
                      <div className="font-mono-tabular font-bold text-white">
                        {activeRef
                          ? `${Math.round(activeRef.features.f0MedianHz)} Hz`
                          : `${activeChar.expectedF0Hz[0]}–${activeChar.expectedF0Hz[1]} Hz`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#96777c]">Różnica tonacji</div>
                      <div className="font-mono-tabular font-bold text-[#e35b64]">
                        {activeScore.pitchDiffSemitones > 0 ? '+' : ''}
                        {activeScore.pitchDiffSemitones} st
                      </div>
                    </div>
                    <div>
                      <div className="text-[#96777c]">Pewność pomiaru</div>
                      <div className="font-bold text-white">
                        {activeScore.confidence === 'high'
                          ? 'Wysoka'
                          : activeScore.confidence === 'medium'
                          ? 'Średnia'
                          : 'Niska (krótka próbka)'}
                      </div>
                    </div>
                  </div>

                  {/* Suggested FX */}
                  <div className="rounded-xl border border-white/[0.08] bg-[#1b0c11] p-3 text-[11px]">
                    <div className="mb-1 font-bold text-[#f6eeee]">Sugerowana korekta w inspektorze DSP</div>
                    <div className="text-[#d8c0c3]">
                      Preset: <strong className="text-white">{activeScore.suggestedFx.presetId}</strong> · Pitch:{' '}
                      <strong className="text-white">
                        {activeScore.suggestedFx.pitchSemitones > 0 ? '+' : ''}
                        {activeScore.suggestedFx.pitchSemitones} st
                      </strong>{' '}
                      · EQ Low:{' '}
                      <strong className="text-white">
                        {activeScore.suggestedFx.eqLowDb > 0 ? '+' : ''}
                        {activeScore.suggestedFx.eqLowDb} dB
                      </strong>{' '}
                      · EQ High:{' '}
                      <strong className="text-white">
                        {activeScore.suggestedFx.eqHighDb > 0 ? '+' : ''}
                        {activeScore.suggestedFx.eqHighDb} dB
                      </strong>
                    </div>
                  </div>

                  {/* Side-by-side playback (dry, with suggested FX, original) & apply FX */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => playSample(activeCollab)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-[#1b0d11] py-2 text-xs font-semibold text-white hover:border-[#f6eeee]/55"
                    >
                      <Play className="h-3.5 w-3.5 text-[#f6eeee]" /> Kandydat
                    </button>
                    <button
                      onClick={() => playSampleWithFx(activeCollab, activeScore.suggestedFx)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[#c93b44]/55 bg-[#c93b44]/18 py-2 text-xs font-semibold text-[#ffd9dc] hover:bg-[#c93b44]/30"
                      title="Odsłuchaj próbkę kandydata z nałożonym sugerowanym pitch, EQ i presetem DSP"
                    >
                      <Wand2 className="h-3.5 w-3.5 text-[#ff7e87]" /> Kandydat + FX
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {activeRef ? (
                      <button
                        onClick={() => playSample(activeRef)}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-[#1b0d11] py-2 text-xs font-semibold text-white hover:border-[#e35b64]"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-[#e35b64]" /> Oryginał
                      </button>
                    ) : (
                      <button
                        onClick={() =>
                          triggerFileUpload({
                            kind: 'character_ref',
                            subjectName: activeChar.name,
                            characterKey: activeChar.key,
                          })
                        }
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[#e35b64]/45 bg-[#e35b64]/12 py-2 text-xs font-semibold text-[#ffb3b8] hover:bg-[#e35b64]/22"
                      >
                        <Upload className="h-3.5 w-3.5" /> Wgraj oryginał
                      </button>
                    )}
                    {onApplySuggestedFx && (
                      <button
                        onClick={() => onApplySuggestedFx(activeChar.name, activeScore.suggestedFx)}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-[#f6eeee] py-2 text-xs font-bold text-[#14070a] hover:bg-white"
                        title="Ustaw sugerowany preset, pitch i EQ dla tej postaci w projekcie"
                      >
                        Zastosuj FX do roli
                      </button>
                    )}
                  </div>
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-[#96777c]">
                  Kliknij dowolny wynik <strong>%</strong> w tabeli, aby zobaczyć rozkład barwy, wysokości i sugerowany preset FX.
                </div>
              )}
            </aside>
          </div>
        )}

        {/* TAB: CHARACTERS & REFERENCES */}
        {tab === 'characters' && (() => {
          const matchedCharKeys = new Set(bestAssignments.map((a) => a.characterKey));
          const filteredChars = filterCastingCharacters(allCharacters, {
            query: charQuery,
            mode: charFilterMode,
            assignedNamesLower: existingCharNames,
            matchedCharKeys,
          });
          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#96777c]" />
                  <input
                    value={charQuery}
                    onChange={(e) => setCharQuery(e.target.value)}
                    placeholder="Szukaj postaci lub zakresu F0…"
                    className="w-56 rounded-lg border border-white/[0.08] bg-[#11080b] py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-[#84666b] focus:border-[#e35b64] focus:outline-none"
                  />
                </div>
                {([
                  { id: 'all', label: `Wszystkie (${allCharacters.length})` },
                  { id: 'assigned', label: 'Obsadzone' },
                  { id: 'unassigned', label: 'Wolne' },
                ] as const).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCharFilterMode(pill.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      charFilterMode === pill.id
                        ? 'bg-[#c93b44] text-[#fff7f7]'
                        : 'border border-white/[0.08] bg-white/[0.03] text-[#c7a7ac] hover:bg-white/[0.07]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={newCharName}
                  onChange={(e) => setNewCharName(e.target.value)}
                  placeholder="Dodaj własną postać spoza listy…"
                  className="w-56 rounded-lg border border-white/[0.08] bg-[#11080b] px-3 py-1.5 text-xs text-white placeholder:text-[#84666b] focus:border-[#e35b64] focus:outline-none"
                />
                <button
                  onClick={handleAddCustomChar}
                  className="flex items-center gap-1 rounded-lg border border-[#e35b64]/45 bg-[#e35b64]/12 px-3 py-1.5 text-xs font-bold text-[#f6c9ce] hover:bg-[#e35b64]/22"
                >
                  <Plus className="h-3.5 w-3.5" /> Dodaj postać
                </button>
              </div>
            </div>

            {filteredChars.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.06] bg-[#11080b] p-8 text-center text-xs text-[#b39498]">
                Brak postaci pasujących do wybranych filtrów.
              </div>
            ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredChars.map((ch) => {
                const ref = refByCharKey.get(ch.key);
                const ranking = collaboratorSamples
                  .map((col) => ({ col, score: scoreMatrix[col.id]?.[ch.key] }))
                  .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
                  .sort((a, b) => b.score.overall - a.score.overall);

                return (
                  <div
                    key={ch.key}
                    className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#16090e] shadow-xl transition hover:border-white/[0.18]"
                  >
                    <CharacterPortraitBanner
                      name={ch.name}
                      characterKey={ch.key}
                      color={ch.color}
                      avatarUrl={ch.avatarUrl}
                      customAvatars={customAvatars}
                      className="h-56 w-full"
                      onClick={() => setInspectedCharKey(ch.key)}
                      title={`Otwórz pełną kartę postaci: ${ch.name}`}
                      topLeft={
                        <>
                          <span className="rounded-full border border-white/15 bg-black/60 px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-[#f3e1e3] backdrop-blur-md">
                            {ch.expectedF0Hz[0]}–{ch.expectedF0Hz[1]} Hz
                          </span>
                          {existingCharNames.has(ch.name.toLowerCase()) && (
                            <span
                              title="Postać jest już w projekcie"
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-950/75 px-2 py-0.5 text-[10px] font-bold text-emerald-200 backdrop-blur-md"
                            >
                              <CheckCircle2 className="h-3 w-3" /> W obsadzie
                            </span>
                          )}
                        </>
                      }
                      topRight={
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerAvatarUpload(ch.key);
                            }}
                            title="Podmień zdjęcie postaci (z dysku)"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-black/60 text-white/90 backdrop-blur-md transition hover:bg-black/85"
                          >
                            <ImagePlus className="h-3.5 w-3.5" />
                          </button>
                          {customAvatars[ch.key] && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLocalAvatars(removeCustomAvatar(ch.key));
                                onSyncCharacterAvatar?.(selectedSeriesId, ch.key, undefined);
                                onNotify('Usunięto własny portret — przywrócono domyślny obrazek.', 'info');
                              }}
                              title="Usuń własny portret"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-400/35 bg-black/60 text-rose-200 backdrop-blur-md transition hover:bg-rose-500/35"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </>
                      }
                      bottomContent={
                        <div>
                          <h4 className="font-display text-xl font-bold leading-tight text-white drop-shadow">
                            {ch.name}
                          </h4>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-[#e0c8cb]">{ch.role}</p>
                        </div>
                      }
                    />

                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <p className="text-[11px] leading-relaxed text-[#d8c0c3]">{ch.voiceArchetype}</p>

                    {/* Reference sample status */}
                    {ref ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="font-bold text-emerald-200">
                            Oryginał: {Math.round(ref.features.f0MedianHz)} Hz · {ref.durationSec.toFixed(1)} s
                          </div>
                          <div className="truncate text-[10px] text-emerald-300/75">
                            Dodał: {ref.uploadedBy || 'lokalnie'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => playSample(ref)}
                            className="rounded-lg bg-black/30 p-1.5 text-emerald-200 hover:bg-black/50"
                            title="Odtwórz próbkę oryginalnego głosu"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteSample(ref.id)}
                            className="rounded-lg bg-black/30 p-1.5 text-rose-300 hover:bg-rose-500/20"
                            title="Usuń próbkę referencyjną"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#4a2531] bg-[#0f0609] px-3 py-2 text-[11px] text-[#b39498]">
                        Brak próbki oryginału — wgraj czysty fragment głosu (3–15 s bez muzyki).
                      </div>
                    )}

                    {/* Mini waveform when ref exists */}
                    {ref && ref.waveform.length > 0 && (
                      <div className="flex h-7 items-center gap-0.5 rounded-lg bg-[#0c0608] px-2">
                        {ref.waveform.slice(0, 48).map((v, i) => (
                          <span
                            key={i}
                            className="flex-1 rounded-full"
                            style={{
                              height: `${Math.max(12, Math.round(v * 100))}%`,
                              backgroundColor: ch.color,
                              opacity: 0.8,
                            }}
                          />
                        ))}
                      </div>
                    )}

                    {/* Top matches */}
                    {ranking.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase text-[#96777c]">Najlepiej pasują</div>
                        {ranking.slice(0, 3).map(({ col, score }, idx) => (
                          <div
                            key={col.id}
                            onClick={() => {
                              setSelectedPair({ collabId: col.id, charKey: ch.key });
                              setTab('matrix');
                            }}
                            className="flex cursor-pointer items-center justify-between rounded-lg bg-[#0f0609] px-2.5 py-1.5 text-xs hover:bg-[#231017]"
                          >
                            <span className="text-[#efe3e3]">
                              <strong className="mr-1.5 text-[#96777c]">#{idx + 1}</strong>
                              {col.subjectName}
                            </span>
                            <span
                              className="font-mono-tabular font-bold"
                              style={{ color: scoreBarColor(score.overall) }}
                            >
                              {score.overall}%
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                      <button
                        onClick={() =>
                          triggerFileUpload({
                            kind: 'character_ref',
                            subjectName: ch.name,
                            characterKey: ch.key,
                          })
                        }
                        className="flex items-center justify-center gap-1 rounded-lg border border-[#44222c] bg-[#231017] py-1.5 font-semibold text-white hover:border-[#e35b64]"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#f6eeee]" /> {ref ? 'Podmień plik' : 'Wgraj oryginał'}
                      </button>
                      <button
                        onClick={() =>
                          toggleRecording({
                            kind: 'character_ref',
                            subjectName: ch.name,
                            characterKey: ch.key,
                          })
                        }
                        className="flex items-center justify-center gap-1 rounded-lg border border-[#ff5b7f]/40 bg-[#ff5b7f]/12 py-1.5 font-semibold text-[#ff9bb2] hover:bg-[#ff5b7f]/22"
                      >
                        <Mic className="h-3.5 w-3.5" /> Nagraj referencję
                      </button>
                    </div>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
          );
        })()}

        {/* TAB: TEAM VOICES */}
        {tab === 'team' && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {collaboratorSamples.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-white/[0.085] bg-[#11080b] p-12 text-center text-sm text-[#b39498]">
                Brak nagranych próbek głosu ekipy. Użyj przycisku <strong>„Nagraj swój głos”</strong> lub{' '}
                <strong>„Wgraj próbkę”</strong> u góry.
              </div>
            ) : (
              collaboratorSamples.map((col) => {
                const topRoles = allCharacters
                  .map((ch) => ({ ch, score: scoreMatrix[col.id]?.[ch.key] }))
                  .filter((x): x is { ch: HazbinCharacterTemplate; score: VoiceMatchScore } => Boolean(x.score))
                  .sort((a, b) => b.score.overall - a.score.overall)
                  .slice(0, 3);

                return (
                  <div key={col.id} className="space-y-3 rounded-2xl border border-white/[0.065] bg-[#16090e] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-display text-base font-bold text-white">{col.subjectName}</h4>
                        <div className="font-mono-tabular text-[11px] text-[#b39498]">
                          F0: {Math.round(col.features.f0MedianHz)} Hz ({Math.round(col.features.f0P10Hz)}–
                          {Math.round(col.features.f0P90Hz)}) · {col.durationSec.toFixed(1)} s
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => playSample(col)}
                          className="rounded-lg bg-[#271319] p-2 text-[#f6eeee] hover:bg-[#391c25]"
                          title="Odtwórz próbkę"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteSample(col.id)}
                          className="rounded-lg bg-[#271319] p-2 text-rose-300 hover:bg-rose-500/20"
                          title="Usuń próbkę"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {col.waveform.length > 0 && (
                      <div className="flex h-8 items-center gap-0.5 rounded-lg bg-[#0c0608] px-2">
                        {col.waveform.slice(0, 48).map((v, i) => (
                          <span
                            key={i}
                            className="flex-1 rounded-full bg-[#e35b64]/80"
                            style={{ height: `${Math.max(12, Math.round(v * 100))}%` }}
                          />
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                      <div className="rounded-lg bg-[#0f0609] py-1.5">
                        <div className="text-[#96777c]">Jasność</div>
                        <div className="font-mono-tabular font-bold text-white">
                          {Math.round(col.features.spectralCentroidHz)} Hz
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#0f0609] py-1.5">
                        <div className="text-[#96777c]">Zakres</div>
                        <div className="font-mono-tabular font-bold text-white">
                          {col.features.f0RangeSemitones.toFixed(1)} st
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#0f0609] py-1.5">
                        <div className="text-[#96777c]">Dynamika</div>
                        <div className="font-mono-tabular font-bold text-white">
                          {col.features.dynamicRangeDb.toFixed(1)} dB
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase text-[#96777c]">Najlepsze role</div>
                      {topRoles.map(({ ch, score }) => (
                        <div
                          key={ch.key}
                          onClick={() => {
                            setSelectedPair({ collabId: col.id, charKey: ch.key });
                            setTab('matrix');
                          }}
                          className="flex cursor-pointer items-center justify-between rounded-lg bg-[#0f0609] px-2.5 py-1.5 text-xs hover:bg-[#231017]"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-[#efe3e3]">
                            <CharacterAvatar
                              name={ch.name}
                              characterKey={ch.key}
                              color={ch.color}
                              avatarUrl={ch.avatarUrl}
                              customAvatars={customAvatars}
                              size="sm"
                              rounded="lg"
                            />
                            <span className="truncate">{ch.name}</span>
                          </span>
                          <span
                            className="font-mono-tabular font-bold"
                            style={{ color: scoreBarColor(score.overall) }}
                          >
                            {score.overall}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB: OPTIMAL AUTO-CAST */}
        {tab === 'best' && (
          <div className="rounded-2xl border border-white/[0.065] bg-[#11080b] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 font-display text-lg font-bold text-white">
                  <Award className="h-5 w-5 text-[#f6eeee]" /> Optymalne przypisanie ról dla ekipy
                </h3>
                <p className="text-xs text-[#b39498]">
                  Algorytm dobiera unikalne role tak, aby zmaksymalizować łączny wynik <strong>%</strong> całej grupy
                  {charactersWithRefs.length > 0
                    ? ` (uwzględnia ${charactersWithRefs.length} postaci z wgranymi próbkami oryginału).`
                    : ' (tryb orientacyjny po zakresie F0 — wgraj próbki oryginału, by uwzględnić barwę MFCC/Mel).'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onSaveCastBindingsToSeries && (
                  <button
                    onClick={handleSaveToSeriesCast}
                    disabled={bestAssignments.length === 0}
                    className="flex items-center gap-1.5 rounded-xl border border-[#e35b64]/50 bg-[#c93b44]/20 px-3.5 py-2 text-xs font-bold text-[#ffd6d9] hover:bg-[#c93b44]/32 disabled:opacity-40"
                  >
                    <BookmarkCheck className="h-4 w-4" /> Zapisz do Stałej obsady serialu
                  </button>
                )}
                <button
                  onClick={handleApplyBestCast}
                  disabled={bestAssignments.length === 0}
                  className="comic-badge flex items-center gap-2 rounded-xl bg-[#f6eeee] px-4 py-2 text-xs font-bold text-[#14070a] hover:brightness-105 disabled:opacity-40"
                >
                  <Wand2 className="h-4 w-4" /> Zastosuj w zakładce Obsada
                </button>
              </div>
            </div>

            {bestAssignments.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#96777c]">
                Dodaj próbki głosów współpracowników, aby wygenerować optymalną obsadę.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {bestAssignments.map((a, idx) => {
                  const tpl = allCharacters.find((c) => c.key === a.characterKey);
                  return (
                    <div
                      key={`${a.collaboratorId}-${a.characterKey}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0f0609] p-3.5"
                      style={{ borderLeft: `4px solid ${tpl?.color ?? '#f6eeee'}` }}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setInspectedCharKey(a.characterKey)}
                          title={`Otwórz kartę postaci: ${a.characterName}`}
                          className="shrink-0 transition hover:scale-105 focus:outline-none"
                        >
                          <CharacterAvatar
                            name={a.characterName}
                            characterKey={a.characterKey}
                            color={tpl?.color ?? '#f6eeee'}
                            avatarUrl={tpl?.avatarUrl}
                            customAvatars={customAvatars}
                            size="xl"
                            rounded="2xl"
                          />
                        </button>
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase text-[#96777c]">Przypisanie #{idx + 1}</div>
                          <div className="truncate text-sm font-bold text-white">
                            {a.collaboratorName} → {a.characterName}
                          </div>
                          <div className="text-[11px] text-[#b39498]">
                            {a.score.verdict} · Preset: <span className="text-[#efe3e3]">{a.score.suggestedFx.presetId}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className="font-mono-tabular text-2xl font-bold leading-none"
                          style={{ color: scoreBarColor(a.score.overall) }}
                        >
                          {a.score.overall}%
                        </div>
                        <div className="mt-1 text-[10px] text-[#96777c]">
                          {a.score.mode === 'sample' ? 'audio-do-audio' : 'profil F0'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {collaboratorSamples.length >= 2 && allCharacters.length > 0 && (() => {
              const targetChar = allCharacters.find((c) => c.key === abCharKey) ?? allCharacters[0];
              const rankedForChar = collaboratorSamples
                .map((col) => ({ col, score: scoreMatrix[col.id]?.[targetChar.key] }))
                .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
                .sort((a, b) => b.score.overall - a.score.overall);
              if (rankedForChar.length < 2) return null;
              const topA = rankedForChar[0];
              const topB = rankedForChar[1];
              const cmp = compareCastingCandidates(topA.col.subjectName, topA.score, topB.col.subjectName, topB.score);
              return (
                <div className="mt-6 rounded-2xl border border-[#e35b64]/28 bg-[#0f0609] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#f6eeee]">
                      <GitCompareArrows className="h-4 w-4 text-[#e35b64]" /> Porównanie A/B kandydatów
                    </div>
                    <select
                      value={targetChar.key}
                      onChange={(e) => setAbCharKey(e.target.value)}
                      className="rounded-lg border border-white/[0.1] bg-[#160a0e] px-2.5 py-1 text-xs text-white focus:border-[#e35b64] focus:outline-none"
                    >
                      {allCharacters.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      { label: 'Kandydat A', item: topA, isWin: cmp.winner === 'a' },
                      { label: 'Kandydat B', item: topB, isWin: cmp.winner === 'b' },
                    ].map(({ label, item, isWin }) => (
                      <div
                        key={item.col.id}
                        className={`rounded-xl border p-3 ${
                          isWin ? 'border-emerald-400/45 bg-emerald-950/15' : 'border-white/[0.08] bg-white/[0.02]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#9f8286]">{label}</div>
                            <div className="text-sm font-bold text-white">{item.col.subjectName}</div>
                          </div>
                          <div
                            className="font-mono-tabular text-xl font-bold"
                            style={{ color: scoreBarColor(item.score.overall) }}
                          >
                            {item.score.overall}%
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#c7a7ac]">
                          <span>F0: <strong className="text-white">{item.score.pitchScore ?? '—'}%</strong></span>
                          <span>Barwa: <strong className="text-white">{item.score.timbreScore ?? '—'}%</strong></span>
                          <span>FX: <code className="text-[#f6c9ce]">{item.score.suggestedFx.presetId}</code></span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11px] text-[#d6bcc0]">{cmp.summary}</p>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Character Card Spotlight Modal */}
      {inspectedChar && (() => {
        const ref = refByCharKey.get(inspectedChar.key);
        const ranking = collaboratorSamples
          .map((col) => ({ col, score: scoreMatrix[col.id]?.[inspectedChar.key] }))
          .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
          .sort((a, b) => b.score.overall - a.score.overall);

        const traits = [
          { label: 'Jasność barwy', val: Math.round((inspectedChar.expectedBrightness ?? 0.5) * 100) },
          { label: 'Ekspresja (zakres)', val: Math.min(100, Math.round(((inspectedChar.expectedRangeSemitones ?? 8) / 14) * 100)) },
          { label: 'Energia głosu', val: Math.round((inspectedChar.expectedEnergy ?? 0.6) * 100) },
          { label: 'Faktura / chrypa', val: Math.round((inspectedChar.expectedGravel ?? 0.25) * 100) },
          { label: 'Tempo mowy', val: Math.round((inspectedChar.expectedSpeechRate ?? 0.55) * 100) },
        ];

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
            onClick={() => setInspectedCharKey(null)}
          >
            <div
              className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/[0.12] bg-[#14080c] shadow-[0_24px_80px_rgba(0,0,0,0.85)] md:flex-row"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setInspectedCharKey(null)}
                title="Zamknij kartę (Esc)"
                className="absolute right-3.5 top-3.5 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/90 backdrop-blur-md transition hover:bg-black/90"
              >
                <X className="h-4 w-4" />
              </button>

              {/* Left Portrait */}
              <CharacterPortraitBanner
                name={inspectedChar.name}
                characterKey={inspectedChar.key}
                color={inspectedChar.color}
                avatarUrl={inspectedChar.avatarUrl}
                customAvatars={customAvatars}
                className="h-72 w-full shrink-0 md:h-auto md:min-h-[440px] md:w-[340px]"
                topLeft={
                  <span className="rounded-full border border-white/15 bg-black/60 px-2.5 py-0.5 font-mono-tabular text-[11px] font-bold text-white backdrop-blur-md">
                    {inspectedChar.expectedF0Hz[0]}–{inspectedChar.expectedF0Hz[1]} Hz
                  </span>
                }
                bottomContent={
                  <div>
                    <div className="mb-1 inline-flex rounded-full border border-white/15 bg-black/50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#f3d4d7]">
                      {inspectedChar.expectedRegister ? `Rejestr: ${inspectedChar.expectedRegister}` : 'Karta postaci'}
                    </div>
                    <h3 className="font-display text-3xl font-bold leading-tight text-white drop-shadow">
                      {inspectedChar.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#e3cbce]">{inspectedChar.role}</p>
                  </div>
                }
              />

              {/* Right Details */}
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 sm:p-6">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#b39498]">
                    Profil głosu i charakter
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-[#f0dede]">
                    {inspectedChar.voiceArchetype}
                  </p>
                  <div className="mt-2.5 rounded-xl border border-white/[0.08] bg-[#0e0609] px-3.5 py-2.5 text-xs italic text-[#f3e1e3]">
                    „{inspectedChar.auditionLinePl}”
                  </div>
                </div>

                {/* Trait bars */}
                <div className="grid gap-2 sm:grid-cols-2">
                  {traits.map((t) => (
                    <div key={t.label} className="rounded-xl bg-[#0e0609] px-3 py-2">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#c9adb1]">{t.label}</span>
                        <span className="font-mono-tabular font-bold text-white">{t.val}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#261219]">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${t.val}%`, backgroundColor: inspectedChar.color }}
                        />
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between rounded-xl bg-[#0e0609] px-3 py-2 text-[11px]">
                    <span className="text-[#c9adb1]">Domyślny preset FX</span>
                    <span className="font-mono-tabular font-bold text-[#ffd6d9]">
                      {inspectedChar.defaultVoicePreset}
                    </span>
                  </div>
                </div>

                {/* Top matching collaborators */}
                {ranking.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#b39498]">
                      Najlepsze dopasowania z ekipy
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {ranking.slice(0, 6).map(({ col, score }, idx) => (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => {
                            setSelectedPair({ collabId: col.id, charKey: inspectedChar.key });
                            setTab('matrix');
                            setInspectedCharKey(null);
                          }}
                          className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0e0609] px-3 py-2 text-xs transition hover:border-[#e35b64]/50 hover:bg-[#1f0d13]"
                        >
                          <span className="truncate text-[#efe3e3]">
                            <strong className="mr-1.5 text-[#96777c]">#{idx + 1}</strong>
                            {col.subjectName}
                          </span>
                          <span
                            className="ml-2 font-mono-tabular font-bold"
                            style={{ color: scoreBarColor(score.overall) }}
                          >
                            {score.overall}%
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="mt-auto flex flex-wrap gap-2 border-t border-white/[0.08] pt-3">
                  <button
                    type="button"
                    onClick={() => triggerAvatarUpload(inspectedChar.key)}
                    className="flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.1]"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[#e35b64]" /> Podmień zdjęcie
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerFileUpload({
                        kind: 'character_ref',
                        subjectName: inspectedChar.name,
                        characterKey: inspectedChar.key,
                      });
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-[#44222c] bg-[#231017] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#e35b64]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#f6eeee]" /> {ref ? 'Podmień oryginał' : 'Wgraj oryginał'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleRecording({
                        kind: 'character_ref',
                        subjectName: inspectedChar.name,
                        characterKey: inspectedChar.key,
                      });
                      setInspectedCharKey(null);
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-[#ff5b7f]/45 bg-[#ff5b7f]/15 px-3.5 py-2 text-xs font-semibold text-[#ffb3c5] hover:bg-[#ff5b7f]/25"
                  >
                    <Mic className="h-3.5 w-3.5" /> Nagraj referencję
                  </button>
                  {ref && (
                    <button
                      type="button"
                      onClick={() => playSample(ref)}
                      className="flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <Play className="h-3.5 w-3.5" /> Odsłuchaj oryginał
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

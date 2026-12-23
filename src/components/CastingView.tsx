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
  Search,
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
  groupPeople,
  personId,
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
  getCastingRosterForSeries,
  type CharacterTemplate,
} from '../lib/castRoster';
import {
  compressAvatarFileToDataUrl,
  loadCustomAvatarMap,
  removeCustomAvatar,
  saveCustomAvatar,
} from '../lib/avatarStore';
import { CharacterAvatar, CharacterPortraitBanner } from './CharacterAvatar';
import {
  compareVoiceFeatures,
  computeBestCastAssignment,
  SCORE_WEIGHTS,
} from '../lib/voiceMatcher';
import {
  decodeMediaBlobToMono16k,
  extractCharacterRefsFromMono16k,
  selectCleanReferenceCues,
} from '../lib/castingRefExtractor';
import { meetClipOfProject } from '../lib/meetClips';
import { cutLeadVoice, measureBlob, measureMono, toWav } from '../lib/voiceMeasure';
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
  /** Without a blob only the measurement changes. */
  onSaveSample: (sample: VoiceSampleRecord, blob?: Blob) => Promise<void>;
  onDeleteSample: (sampleId: string) => Promise<void>;
  onApplyCastingToProject: (
    assignments: Array<{
      name: string;
      role: string;
      color: string;
      avatarEmoji: string;
      avatarUrl?: string;
      defaultVoicePreset: CharacterTemplate['defaultVoicePreset'];
      actorName: string;
      suggestedPitchHz: number;
    }>,
  ) => void;
  onSaveCastBindingsToSeries?: (
    seriesId: string,
    bindings: Record<string, { actorName: string; defaultVoicePreset: CharacterTemplate['defaultVoicePreset'] }>,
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
  if (pct >= 70) return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45';
  if (pct >= 55) return 'bg-[var(--accent)]/20 text-[var(--text-primary)] border-[var(--accent)]/45';
  if (pct >= 40) return 'bg-amber-500/18 text-amber-200 border-amber-400/40';
  return 'bg-rose-500/16 text-rose-200 border-rose-400/35';
}

function scoreBarColor(pct: number): string {
  if (pct >= 70) return '#38d9a9';
  if (pct >= 55) return '#f4f4f5';
  if (pct >= 40) return '#ffa94d';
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
  const [customChars, setCustomChars] = useState<CharacterTemplate[]>([]);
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
    const roomExtras: CharacterTemplate[] = [];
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
          color: '#dc717a',
          avatarEmoji: '🎭',
          voiceArchetype: 'Profil na podstawie wgranej próbki',
          auditionLinePl: GENERAL_AUDITION_LINES_PL[0],
          defaultVoicePreset: 'studio_pro',
          expectedF0Hz: [110, 260],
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
      // Newest first, but one without a measurement cannot be compared yet.
      const measured = Number(Boolean(s.features.voiceprint)) - Number(Boolean(prev.features.voiceprint));
      if (measured > 0 || (measured === 0 && s.createdAt > prev.createdAt)) {
        map.set(s.characterKey, s);
      }
    }
    return map;
  }, [samples]);

  const people = useMemo(() => groupPeople(collaboratorSamples), [collaboratorSamples]);

  // personId -> charKey -> score. A character without an original voice has no scores.
  const scoreMatrix = useMemo(() => {
    const matrix: Record<string, Record<string, VoiceMatchScore>> = {};
    for (const person of people) {
      matrix[person.id] = {};
      for (const ch of allCharacters) {
        const ref = refByCharKey.get(ch.key);
        const score = ref && compareVoiceFeatures(person.features, ref.features, ch.defaultVoicePreset, { strategy: matchStrategy });
        if (score) matrix[person.id][ch.key] = score;
      }
    }
    return matrix;
  }, [people, allCharacters, refByCharKey, matchStrategy]);

  const cleanScriptSelections = useMemo(
    () => selectCleanReferenceCues(project, allCharacters),
    [project, allCharacters],
  );

  // Samples saved before the voice model existed are measured here, one by one.
  const meetClip = useMemo(() => meetClipOfProject(project), [project]);
  const canCutVoices = meetClip !== null || cleanScriptSelections.length > 0;

  const [measuring, setMeasuring] = useState<VoiceSampleRecord | null>(null);
  const [measureFailed, setMeasureFailed] = useState<ReadonlySet<string>>(new Set());
  const samplesRef = useRef(samples);
  useEffect(() => {
    samplesRef.current = samples;
  }, [samples]);
  const unmeasured = samples.filter((s) => s.audioId && !s.features.voiceprint?.length && !measureFailed.has(s.id));

  const loadSampleBlob = async (audioId: string): Promise<Blob | null> => {
    const local = await loadMediaBlob(audioId).catch(() => null);
    if (local || !collabSession) return local;
    const remote = await downloadRoomAudio(collabSession, audioId).catch(() => null);
    if (remote) await saveMediaBlob(audioId, remote).catch(() => {});
    return remote;
  };

  useEffect(() => {
    const next = unmeasured[0];
    if (measuring || !next?.audioId) return;
    setMeasuring(next);
    void (async () => {
      try {
        const blob = await loadSampleBlob(next.audioId!);
        if (!blob) throw new Error('brak pliku');
        const { features, waveform } = await measureBlob(blob);
        if (!features.voiceprint) throw new Error('brak pomiaru');
        const current = samplesRef.current.find((s) => s.id === next.id);
        if (current && current.audioId === next.audioId) await onSaveSample({ ...current, features, waveform });
      } catch {
        setMeasureFailed((prev) => new Set(prev).add(next.id));
      } finally {
        setMeasuring(null);
      }
    })();
    // Runs again after each sample; the other values do not change what is left to measure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples, measuring, measureFailed]);

  const charactersWithRefs = useMemo(
    () => allCharacters.filter((ch) => refByCharKey.has(ch.key)),
    [allCharacters, refByCharKey],
  );

  const bestAssignments = useMemo(
    () =>
      computeBestCastAssignment(
        people.filter((c) => Object.keys(scoreMatrix[c.id]).length > 0).map((c) => ({ id: c.id, name: c.subjectName })),
        charactersWithRefs.map((ch) => ({ key: ch.key, name: ch.name })),
        scoreMatrix,
      ),
    [people, charactersWithRefs, scoreMatrix],
  );

  const activeCollab = selectedPair
    ? people.find((c) => c.id === selectedPair.collabId) ?? null
    : people[0] ?? null;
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
    const blob = await loadSampleBlob(sample.audioId);
    if (!blob) {
      onNotify('Nagrania tej próbki nie ma ani w pokoju, ani na tym urządzeniu. Wyśle je studio otwarte tam, gdzie próbka powstała.', 'warn');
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
    const blob = await loadSampleBlob(sample.audioId);
    if (!blob) {
      onNotify('Nagrania tej próbki nie ma ani w pokoju, ani na tym urządzeniu. Wyśle je studio otwarte tam, gdzie próbka powstała.', 'warn');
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
      const { features, waveform, durationSec } = await measureBlob(blob, (p) => setMp4ExtractStatus(`Mierzę głos: ${Math.round(p * 100)}%`));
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
        durationSec,
        features,
        waveform,
        uploadedBy: collabSession?.nickname || defaultNickname || 'Ja',
        notes: note,
        createdAt: Date.now(),
      };
      await onSaveSample(sample, blob);
      onNotify(
        target.kind === 'character_ref'
          ? `Zapisano oryginalny głos: ${sample.subjectName}.`
          : `Zapisano próbkę: ${sample.subjectName}.`,
        'ok',
      );
      if (target.kind === 'collaborator') {
        setSelectedPair((prev) => ({
          collabId: personId(sample.subjectName),
          charKey: prev?.charKey || activeChar?.key || '',
        }));
      } else if (target.characterKey) {
        setSelectedPair((prev) => ({
          collabId: prev?.collabId || people[0]?.id || '',
          charKey: target.characterKey!,
        }));
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Nie udało się przeanalizować pliku audio.', 'warn');
    } finally {
      setMp4ExtractStatus(null);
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

  const saveReference = async (characterKey: string, name: string, voice: { features: VoiceSampleRecord['features']; waveform: number[]; durationSec: number }, wav: Blob, notes: string) => {
    const [kept, ...older] = samplesRef.current.filter((s) => s.kind === 'character_ref' && s.characterKey === characterKey);
    for (const old of older) await onDeleteSample(old.id).catch(() => {});
    await onSaveSample(
      {
        id: kept?.id ?? uid('cref'),
        roomId: collabSession?.roomId,
        kind: 'character_ref',
        subjectName: name,
        characterKey,
        audioId: `ref_${uid('a')}`,
        mimeType: 'audio/wav',
        ...voice,
        uploadedBy: collabSession?.nickname || defaultNickname || 'Ja',
        notes,
        createdAt: Date.now(),
      },
      wav,
    );
  };

  const extractRefsFromMediaBlob = async (blob: Blob, sourceLabel: string) => {
    setBusyAnalysis(true);
    setMp4ExtractStatus(`Czytam dźwięk: ${sourceLabel}`);
    try {
      if (meetClip) {
        const name = allCharacters.find((c) => c.key === meetClip.characterKey)?.name ?? meetClip.characterKey;
        const voice = await cutLeadVoice(blob, (p) => setMp4ExtractStatus(`Szukam głosu: ${name} (${Math.round(p * 100)}%)`));
        if (!voice) {
          onNotify('W tym filmie nie udało się znaleźć wyraźnego głosu. Wgraj czysty fragment ręcznie.', 'warn');
          return;
        }
        const { wav, ...measured } = voice;
        await saveReference(meetClip.characterKey, name, measured, wav, `Auto z filmu ${sourceLabel}`);
        onNotify(`Oryginalny głos gotowy: ${name}. Odsłuchaj go, zanim obsadzicie rolę.`, 'ok');
        return;
      }
      const { mono, sampleRate } = await decodeMediaBlobToMono16k(blob);
      const extracted = extractCharacterRefsFromMono16k(mono, sampleRate, project, allCharacters, { maxCuesPerChar: 8 });
      if (extracted.length === 0) {
        onNotify('Nie udało się wyciąć wystarczająco czystych kwestii z tego pliku.', 'warn');
        return;
      }
      for (const [i, item] of extracted.entries()) {
        const step = `${item.characterName} (${i + 1} z ${extracted.length})`;
        const measured = await measureMono(item.mono16k, (p) => setMp4ExtractStatus(`Mierzę głos: ${step}, ${Math.round(p * 100)}%`));
        await saveReference(
          item.characterKey,
          item.characterName,
          { ...measured, features: { ...item.features, voiceprint: measured.features.voiceprint } },
          toWav(item.mono16k),
          `Auto z filmu ${sourceLabel}, kwestie: ${item.usedCues}`,
        );
      }
      onNotify(`Oryginalne głosy gotowe: ${extracted.length}. Odsłuchaj je, zanim obsadzicie role.`, 'ok');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Nie udało się odczytać dźwięku z tego pliku.', 'warn');
    } finally {
      setMp4ExtractStatus(null);
      setBusyAnalysis(false);
    }
  };

  const handleExtractRefsFromProjectMp4 = async () => {
    for (const id of [project.originalAudio.audioId, project.video.videoId]) {
      if (!id) continue;
      setMp4ExtractStatus('Szukam pliku filmu');
      const stored = await loadSampleBlob(id);
      setMp4ExtractStatus(null);
      if (stored) {
        await extractRefsFromMediaBlob(stored, project.video.fileName || project.title);
        return;
      }
    }
    mp4FileRef.current?.click();
  };

  const handleMp4FilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await extractRefsFromMediaBlob(file, file.name);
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
        color: '#dc717a',
        avatarEmoji: '🎭',
        voiceArchetype: 'Wgraj próbkę referencyjną, aby obliczyć dopasowanie %',
        auditionLinePl: GENERAL_AUDITION_LINES_PL[0],
        defaultVoicePreset: 'studio_pro',
        expectedF0Hz: [120, 240],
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
      onNotify('Nie ma jeszcze obsady do skopiowania.', 'warn');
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
      onNotify('Nie ma jeszcze obsady do pobrania.', 'warn');
      return;
    }
    const md = buildCastingReportMd();
    triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'karta-obsady-haraka.md');
    onNotify('Pobrano raport obsady (.md).', 'ok');
  };

  const handleDownloadCastingCsv = () => {
    if (bestAssignments.length === 0) {
      onNotify('Nie ma jeszcze obsady do pobrania.', 'warn');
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
      onNotify('Najpierw dodaj oryginalne głosy postaci i próbki ekipy.', 'warn');
      return;
    }
    const items = bestAssignments.map((a) => {
      const tpl = allCharacters.find((c) => c.key === a.characterKey) ?? allCharacters[0];
      const ref = refByCharKey.get(a.characterKey);
      const col = people.find((c) => c.id === a.collaboratorId);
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
    const bindings: Record<string, { actorName: string; defaultVoicePreset: CharacterTemplate['defaultVoicePreset'] }> = {};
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
    <div className="h-full overflow-y-auto bg-[var(--bg-root)] p-4 sm:p-6">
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
        <div className="relative overflow-hidden rounded-2xl border border-[var(--accent)]/40 bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-panel)] to-[var(--bg-card)] p-5 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex max-w-2xl items-start gap-4">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="hidden h-16 w-16 shrink-0 rounded-full border border-overlay/30 object-cover shadow-[0_0_24px_rgba(0,0,0,0.55)] sm:block"
              />
              <div>
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
                Kto brzmi jak oryginał
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                Porównujemy głosy ekipy z oryginalnymi głosami postaci: barwę, wysokość i jasność. Postać bez
                oryginalnego głosu nie dostaje wyniku. Wgraj film „Meet” w Projektach, a jej głos wytniemy z niego.
              </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl border border-overlay/[0.08] bg-overlay/[0.06] px-3 py-2 text-center">
                <div className="font-mono-tabular text-lg font-bold text-[var(--text-primary)]">{people.length}</div>
                <div className="text-[12px] text-[var(--text-secondary)]">Osoby</div>
              </div>
              <div className="rounded-xl border border-overlay/[0.08] bg-overlay/[0.06] px-3 py-2 text-center">
                <div className="font-mono-tabular text-lg font-bold text-[var(--accent-text)]">
                  {charactersWithRefs.length}/{allCharacters.length}
                </div>
                <div className="text-[12px] text-[var(--text-secondary)]">Oryginalne głosy</div>
              </div>
              <button
                onClick={handleApplyBestCast}
                disabled={bestAssignments.length === 0}
                className="comic-badge flex items-center gap-1.5 rounded-xl bg-[var(--text-primary)] px-3.5 py-2.5 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105 disabled:opacity-40"
              >
                <Wand2 className="h-4 w-4" /> Wrzuć najlepszą obsadę do Studia
              </button>
              <button
                onClick={handleCopyCastingDiscord}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-overlay/[0.1] bg-overlay/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.1] disabled:opacity-35"
                title="Kopiuj kartę obsady do wklejenia na Discordzie"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Discord
              </button>
              <button
                onClick={handleDownloadCastingMd}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-overlay/[0.1] bg-overlay/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.1] disabled:opacity-35"
                title="Pobierz raport obsady (.md)"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-text)]" /> .MD
              </button>
              <button
                onClick={handleDownloadCastingCsv}
                disabled={bestAssignments.length === 0}
                className="flex items-center gap-1 rounded-xl border border-overlay/[0.1] bg-overlay/[0.05] px-2.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.1] disabled:opacity-35"
                title="Pobierz kartę obsady jako CSV (Excel UTF-8)"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-text)]" /> CSV
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-overlay/10 pt-3 text-[12px] text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">Serial:</span>
              {CASTING_SERIES_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedSeriesId(opt.id);
                    setSelectedPair(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[12px] font-bold transition ${
                    selectedSeriesId === opt.id
                      ? 'bg-[var(--accent)] text-white shadow'
                      : 'border border-overlay/[0.08] bg-overlay/[0.06] text-[var(--text-secondary)] hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">Tryb:</span>
              <button
                type="button"
                onClick={() => setMatchStrategy('natural')}
                className={`rounded-lg px-2.5 py-1 text-[12px] font-bold transition ${
                  matchStrategy === 'natural'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                    : 'border border-overlay/[0.08] bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Preferuj role pasujące bez zmiany wysokości głosu"
              >
                Naturalny głos
              </button>
              <button
                type="button"
                onClick={() => setMatchStrategy('with_fx')}
                className={`rounded-lg px-2.5 py-1 text-[12px] font-bold transition ${
                  matchStrategy === 'with_fx'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                    : 'border border-overlay/[0.08] bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Uwzględnij lekką korektę pitch ±4 półtony i EQ"
              >
                Z korektą FX (±4 st)
              </button>
            </div>
          </div>

          {/* Original voices from the open project */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--accent)]/28 bg-[var(--bg-card)]/90 px-3.5 py-2.5 text-[12px]">
            <div className="flex min-w-0 items-center gap-2">
              <Film className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
              <div className="min-w-0">
                <div className="font-bold text-[var(--text-primary)]">Oryginalne głosy z filmu: {project.title}</div>
                <div className="text-[var(--text-secondary)]">
                  {meetClip
                    ? 'Wycinamy głos, którego w tym filmie słychać najwięcej.'
                    : cleanScriptSelections.length > 0
                      ? `Wycinamy głosy według scenariusza. Postacie z czystymi kwestiami: ${cleanScriptSelections.length}.`
                      : 'Ten projekt nie ma jeszcze kwestii. Otwórz film „Meet” albo projekt ze scenariuszem.'}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busyAnalysis || !canCutVoices}
                onClick={() => void handleExtractRefsFromProjectMp4()}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:brightness-110 disabled:opacity-40"
              >
                {mp4ExtractStatus ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                Wytnij głosy z filmu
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
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent)]/12 px-3 py-1.5 text-[12px] text-[var(--accent-ink)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-[var(--accent-text)]" />
              <span>{mp4ExtractStatus}</span>
            </div>
          )}
        </div>

        {/* Recording Live Bar */}
        {recordingTarget && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent)] bg-[var(--accent)]/15 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 animate-pulse rounded-full bg-[var(--accent)]" />
              <div>
                <div className="text-sm font-bold text-[var(--text-primary)]">
                  Nagrywanie: {recordingTarget.subjectName}{' '}
                  <span className="font-mono-tabular text-[var(--text-primary)]">({recSec.toFixed(1)} s)</span>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Mów wyraźnie przez 10–20 sekund (najlepiej w swoim naturalnym tonie lub wczuwając się w rolę).
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-2.5 w-32 overflow-hidden rounded-full bg-overlay/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-[var(--text-primary)] to-[var(--accent)] transition-all"
                  style={{ width: `${Math.min(100, Math.round(micLevel * 180))}%` }}
                />
              </div>
              <button
                onClick={() => toggleRecording(recordingTarget)}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> Stop i analizuj
              </button>
            </div>
          </div>
        )}

        {measuring && (
          <p role="status" className="flex items-center gap-2 px-1 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-text)]" />
            Mierzę wcześniejsze próbki, zostało: {unmeasured.length || 1}. Możesz normalnie pracować.
          </p>
        )}
        {measureFailed.size > 0 && (
          <p className="flex flex-wrap items-center gap-2 px-1 text-xs text-[var(--text-secondary)]">
            Nie udało się zmierzyć próbek: {measureFailed.size}.
            <button type="button" onClick={() => setMeasureFailed(new Set())} className="font-semibold text-[var(--accent-text)] hover:underline">
              Spróbuj ponownie
            </button>
          </p>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1 rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-1">
            {(
              [
                { id: 'matrix', label: 'Porównanie' },
                { id: 'characters', label: `Postacie (${allCharacters.length})` },
                { id: 'team', label: `Głosy ekipy (${collaboratorSamples.length})` },
                { id: 'best', label: 'Auto-obsada' },
              ] as Array<{ id: CastingTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === t.id ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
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
              className="w-44 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              onClick={() =>
                toggleRecording({
                  kind: 'collaborator',
                  subjectName: newCollabName || collabSession?.nickname || 'Kandydat',
                })
              }
              className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-white hover:brightness-110"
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
              className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Wgraj próbkę
            </button>
          </div>
        </div>

        {/* Audition line prompt */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Kwestia próbna do nagrania: </span>
            <span className="italic text-[var(--text-primary)]">
              „{GENERAL_AUDITION_LINES_PL[selectedLineIdx % GENERAL_AUDITION_LINES_PL.length]}”
            </span>
          </div>
          <button
            onClick={() => setSelectedLineIdx((i) => i + 1)}
            className="text-[12px] font-semibold text-[var(--accent-text)] hover:underline"
          >
            Losuj inną kwestię →
          </button>
        </div>

        {/* TAB: MATRIX */}
        {tab === 'matrix' && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="overflow-hidden rounded-2xl border border-overlay/[0.065] bg-[var(--bg-panel)]">
              {people.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 p-12 text-center">
                  <Users className="h-10 w-10 text-[var(--text-muted)]" />
                  <div className="text-sm font-bold text-[var(--text-primary)]">Dodaj pierwszą próbkę głosu z ekipy</div>
                  <p className="max-w-md text-xs text-[var(--text-secondary)]">
                    Wpisz nick u góry i nagraj głos albo wgraj próbkę.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-overlay/[0.06] bg-[var(--bg-panel)]">
                        <th className="sticky left-0 z-10 min-w-[235px] bg-[var(--bg-panel)] px-3.5 py-2.5 font-bold text-[var(--text-secondary)]">
                          Postać
                        </th>
                        {people.map((col) => (
                          <th key={col.id} className="px-2.5 py-2.5 text-center">
                            <div className="font-bold text-[var(--text-primary)]">{col.subjectName}</div>
                            <div className="font-mono-tabular text-[12px] font-normal text-[var(--text-secondary)]">
                              {Math.round(col.features.f0MedianHz)} Hz · {col.durationSec.toFixed(1)}s
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-strong)]">
                      {allCharacters.map((ch) => {
                        const ref = refByCharKey.get(ch.key);
                        return (
                          <tr key={ch.key} className="hover:bg-[var(--bg-elevated)]">
                            <td className="sticky left-0 z-10 min-w-[235px] bg-[var(--bg-panel)] px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => setInspectedCharKey(ch.key)}
                                title={`Otwórz kartę postaci: ${ch.name}`}
                                className="group flex w-full items-center gap-3 rounded-xl text-left transition hover:bg-overlay/[0.04] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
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
                                  <div className="truncate text-[13px] font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-ink)]">
                                    {ch.name}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px]">
                                    {ref ? (
                                      <span className="text-emerald-300">Oryginał: {Math.round(ref.features.f0MedianHz)} Hz</span>
                                    ) : (
                                      <span className="text-[var(--text-secondary)]">Brak oryginału</span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            </td>
                            {!ref && people.length > 0 && (
                              <td colSpan={people.length} className="px-2.5 py-2 text-center text-[12px] text-[var(--text-secondary)]">
                                Wgraj film „Meet” albo próbkę tej postaci
                              </td>
                            )}
                            {ref && people.map((col) => {
                              const sc = scoreMatrix[col.id]?.[ch.key];
                              const selected = activeCollab?.id === col.id && activeChar?.key === ch.key;
                              if (!sc) {
                                return (
                                  <td key={col.id} className="px-2 py-2 text-center text-[12px] text-[var(--text-secondary)]">
                                    {measuring ? 'mierzę' : 'brak pomiaru'}
                                  </td>
                                );
                              }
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
            <aside className="overflow-hidden rounded-2xl border border-overlay/[0.08] bg-[var(--bg-panel)] shadow-2xl xl:sticky xl:top-4 xl:self-start">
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
                      <span className="rounded-full border border-overlay/15 bg-black/55 px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-wider text-[var(--text-primary)] backdrop-blur-md">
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
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-overlay/15 bg-black/55 text-white/90 backdrop-blur-md transition hover:bg-black/80"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    }
                    bottomContent={
                      <div>
                        <div className="text-[12px] font-semibold text-[var(--accent-ink)]">
                          {activeCollab.subjectName} → {activeScore.verdict}
                        </div>
                        <h3 className="font-display text-2xl font-bold leading-tight text-[var(--text-primary)] drop-shadow">
                          {activeChar.name}
                        </h3>
                        <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--accent-ink)]">
                          {activeChar.role}
                        </p>
                      </div>
                    }
                  />
                  <div className="space-y-4 p-4">

                  {/* Reasons & Cautions */}
                  {((activeScore.reasons?.length ?? 0) > 0 || (activeScore.cautions?.length ?? 0) > 0) && (
                    <div className="space-y-1.5 rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-2.5 text-[12px]">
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

                  <div className="space-y-2.5 text-xs">
                    {[
                      { label: 'Barwa', weight: SCORE_WEIGHTS.timbre, value: activeScore.timbreScore },
                      { label: 'Wysokość', weight: SCORE_WEIGHTS.pitch, value: activeScore.pitchScore },
                      { label: 'Jasność', weight: SCORE_WEIGHTS.brightness, value: activeScore.brightnessScore },
                    ].map((row) => (
                      <div key={row.label}>
                        <div className="mb-1 flex justify-between text-[12px]">
                          <span className="text-[var(--text-secondary)]">
                            {row.label} ({Math.round(row.weight * 100)}% wyniku)
                          </span>
                          <span className="font-mono-tabular font-bold text-[var(--text-primary)]">{row.value}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${row.value}%`, backgroundColor: scoreBarColor(row.value) }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quick stats */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-panel)] p-2.5 text-[12px]">
                    <div>
                      <div className="text-[var(--text-muted)]">{activeCollab.subjectName}</div>
                      <div className="font-mono-tabular font-bold text-[var(--text-primary)]">
                        {Math.round(activeCollab.features.f0MedianHz)} Hz
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">
                        Oryginał
                      </div>
                      <div className="font-mono-tabular font-bold text-[var(--text-primary)]">
                        {activeRef ? `${Math.round(activeRef.features.f0MedianHz)} Hz` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">Różnica tonacji</div>
                      <div className="font-mono-tabular font-bold text-[var(--accent-text)]">
                        {activeScore.pitchDiffSemitones > 0 ? '+' : ''}
                        {activeScore.pitchDiffSemitones} st
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">Pewność pomiaru</div>
                      <div className="font-bold text-[var(--text-primary)]">
                        {activeScore.confidence === 'high'
                          ? 'Wysoka'
                          : activeScore.confidence === 'medium'
                          ? 'Średnia'
                          : 'Niska (krótka próbka)'}
                      </div>
                    </div>
                  </div>

                  {/* Suggested FX */}
                  <div className="rounded-xl border border-overlay/[0.08] bg-[var(--bg-elevated)] p-3 text-[12px]">
                    <div className="mb-1 font-bold text-[var(--text-primary)]">Sugerowana korekta w inspektorze DSP</div>
                    <div className="text-[var(--text-secondary)]">
                      Preset: <strong className="text-[var(--text-primary)]">{activeScore.suggestedFx.presetId}</strong> · Pitch:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeScore.suggestedFx.pitchSemitones > 0 ? '+' : ''}
                        {activeScore.suggestedFx.pitchSemitones} st
                      </strong>{' '}
                      · EQ Low:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeScore.suggestedFx.eqLowDb > 0 ? '+' : ''}
                        {activeScore.suggestedFx.eqLowDb} dB
                      </strong>{' '}
                      · EQ High:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeScore.suggestedFx.eqHighDb > 0 ? '+' : ''}
                        {activeScore.suggestedFx.eqHighDb} dB
                      </strong>
                    </div>
                  </div>

                  {/* Side-by-side playback (dry, with suggested FX, original) & apply FX */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => playSample(activeCollab)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-[var(--bg-elevated)] py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-overlay/55"
                    >
                      <Play className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Kandydat
                    </button>
                    <button
                      onClick={() => playSampleWithFx(activeCollab, activeScore.suggestedFx)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/55 bg-[var(--accent)]/18 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)]/30"
                      title="Odsłuchaj próbkę kandydata z nałożonym sugerowanym pitch, EQ i presetem DSP"
                    >
                      <Wand2 className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Kandydat + FX
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {activeRef ? (
                      <button
                        onClick={() => playSample(activeRef)}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-[var(--bg-elevated)] py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Oryginał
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
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-hover)]/12 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]/22"
                      >
                        <Upload className="h-3.5 w-3.5" /> Wgraj oryginał
                      </button>
                    )}
                    {onApplySuggestedFx && (
                      <button
                        onClick={() => onApplySuggestedFx(activeChar.name, activeScore.suggestedFx)}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--text-primary)] py-2 text-xs font-bold text-[var(--bg-canvas)] hover:bg-white"
                        title="Ustaw sugerowany preset, pitch i EQ dla tej postaci w projekcie"
                      >
                        Zastosuj FX do roli
                      </button>
                    )}
                  </div>
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-[var(--text-muted)]">
                  Wyniki pojawią się, gdy dodasz oryginalny głos postaci.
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
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={charQuery}
                    onChange={(e) => setCharQuery(e.target.value)}
                    placeholder="Szukaj postaci"
                    className="w-56 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] py-1.5 pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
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
                    className={`rounded-full px-2.5 py-1 text-[12px] font-semibold transition ${
                      charFilterMode === pill.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)] hover:bg-overlay/[0.07]'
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
                  className="w-56 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  onClick={handleAddCustomChar}
                  className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-hover)]/12 px-3 py-1.5 text-xs font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]/22"
                >
                  <Plus className="h-3.5 w-3.5" /> Dodaj postać
                </button>
              </div>
            </div>

            {filteredChars.length === 0 ? (
              <div className="rounded-2xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Brak postaci pasujących do wybranych filtrów.
              </div>
            ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredChars.map((ch) => {
                const ref = refByCharKey.get(ch.key);
                const ranking = people
                  .map((col) => ({ col, score: scoreMatrix[col.id]?.[ch.key] }))
                  .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
                  .sort((a, b) => b.score.overall - a.score.overall);

                return (
                  <div
                    key={ch.key}
                    className="flex flex-col overflow-hidden rounded-2xl border border-overlay/[0.08] bg-[var(--bg-card)] shadow-xl transition hover:border-overlay/[0.18]"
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
                          {existingCharNames.has(ch.name.toLowerCase()) && (
                            <span
                              title="Postać jest już w projekcie"
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-950/75 px-2 py-0.5 text-[12px] font-bold text-emerald-200 backdrop-blur-md"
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
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-overlay/15 bg-black/60 text-white/90 backdrop-blur-md transition hover:bg-black/85"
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
                          <h4 className="font-display text-xl font-bold leading-tight text-[var(--text-primary)] drop-shadow">
                            {ch.name}
                          </h4>
                          <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--accent-ink)]">{ch.role}</p>
                        </div>
                      }
                    />

                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">{ch.voiceArchetype}</p>

                    {/* Reference sample status */}
                    {ref ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[12px]">
                        <div className="min-w-0">
                          <div className="font-bold text-emerald-200">
                            Oryginał: {Math.round(ref.features.f0MedianHz)} Hz · {ref.durationSec.toFixed(1)} s
                          </div>
                          <div className="truncate text-[12px] text-emerald-300/75">
                            Dodał: {ref.uploadedBy || 'lokalnie'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => playSample(ref)}
                            className="rounded-lg bg-overlay/[0.06] p-1.5 text-emerald-200 hover:bg-overlay/[0.12]"
                            title="Odtwórz próbkę oryginalnego głosu"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteSample(ref.id)}
                            className="rounded-lg bg-overlay/[0.06] p-1.5 text-rose-300 hover:bg-rose-500/20"
                            title="Usuń próbkę referencyjną"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
                        Brak oryginalnego głosu. Wgraj film „Meet” w Projektach albo czysty fragment mowy bez muzyki.
                      </div>
                    )}

                    {/* Mini waveform when ref exists */}
                    {ref && ref.waveform.length > 0 && (
                      <div className="flex h-7 items-center gap-0.5 rounded-lg bg-[var(--bg-panel)] px-2">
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
                        <div className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Najlepiej pasują</div>
                        {ranking.slice(0, 3).map(({ col, score }, idx) => (
                          <div
                            key={col.id}
                            onClick={() => {
                              setSelectedPair({ collabId: col.id, charKey: ch.key });
                              setTab('matrix');
                            }}
                            className="flex cursor-pointer items-center justify-between rounded-lg bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                          >
                            <span className="text-[var(--text-primary)]">
                              <strong className="mr-1.5 text-[var(--text-muted)]">#{idx + 1}</strong>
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

                    <div className="grid grid-cols-2 gap-1.5 pt-1 text-[12px]">
                      <button
                        onClick={() =>
                          triggerFileUpload({
                            kind: 'character_ref',
                            subjectName: ch.name,
                            characterKey: ch.key,
                          })
                        }
                        className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-1.5 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <Upload className="h-3.5 w-3.5 text-[var(--text-primary)]" /> {ref ? 'Podmień plik' : 'Wgraj oryginał'}
                      </button>
                      <button
                        onClick={() =>
                          toggleRecording({
                            kind: 'character_ref',
                            subjectName: ch.name,
                            characterKey: ch.key,
                          })
                        }
                        className="flex items-center justify-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-hover)]/12 py-1.5 font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/22"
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
              <div className="col-span-full rounded-2xl border border-dashed border-overlay/[0.085] bg-[var(--bg-panel)] p-12 text-center text-sm text-[var(--text-secondary)]">
                Brak nagranych próbek głosu ekipy. Użyj przycisku <strong>„Nagraj swój głos”</strong> lub{' '}
                <strong>„Wgraj próbkę”</strong> u góry.
              </div>
            ) : (
              collaboratorSamples.map((col) => {
                const topRoles = allCharacters
                  .map((ch) => ({ ch, score: scoreMatrix[personId(col.subjectName)]?.[ch.key] }))
                  .filter((x): x is { ch: CharacterTemplate; score: VoiceMatchScore } => Boolean(x.score))
                  .sort((a, b) => b.score.overall - a.score.overall)
                  .slice(0, 3);

                return (
                  <div key={col.id} className="space-y-3 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-card)] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-display text-base font-bold text-[var(--text-primary)]">{col.subjectName}</h4>
                        <div className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                          {Math.round(col.features.f0MedianHz)} Hz ({Math.round(col.features.f0P10Hz)}–
                          {Math.round(col.features.f0P90Hz)}) · {col.durationSec.toFixed(1)} s
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => playSample(col)}
                          className="rounded-lg bg-[var(--bg-elevated)] p-2 text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                          title="Odtwórz próbkę"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteSample(col.id)}
                          className="rounded-lg bg-[var(--bg-elevated)] p-2 text-rose-300 hover:bg-rose-500/20"
                          title="Usuń próbkę"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {col.waveform.length > 0 && (
                      <div className="flex h-8 items-center gap-0.5 rounded-lg bg-[var(--bg-panel)] px-2">
                        {col.waveform.slice(0, 48).map((v, i) => (
                          <span
                            key={i}
                            className="flex-1 rounded-full bg-[var(--accent-hover)]/80"
                            style={{ height: `${Math.max(12, Math.round(v * 100))}%` }}
                          />
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 text-center text-[12px]">
                      <div className="rounded-lg bg-[var(--bg-panel)] py-1.5">
                        <div className="text-[var(--text-muted)]">Jasność</div>
                        <div className="font-mono-tabular font-bold text-[var(--text-primary)]">
                          {Math.round(col.features.spectralCentroidHz)} Hz
                        </div>
                      </div>
                      <div className="rounded-lg bg-[var(--bg-panel)] py-1.5">
                        <div className="text-[var(--text-muted)]">Zakres</div>
                        <div className="font-mono-tabular font-bold text-[var(--text-primary)]">
                          {col.features.f0RangeSemitones.toFixed(1)} st
                        </div>
                      </div>
                      <div className="rounded-lg bg-[var(--bg-panel)] py-1.5">
                        <div className="text-[var(--text-muted)]">Dynamika</div>
                        <div className="font-mono-tabular font-bold text-[var(--text-primary)]">
                          {col.features.dynamicRangeDb.toFixed(1)} dB
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Najlepsze role</div>
                      {topRoles.map(({ ch, score }) => (
                        <div
                          key={ch.key}
                          onClick={() => {
                            setSelectedPair({ collabId: personId(col.subjectName), charKey: ch.key });
                            setTab('matrix');
                          }}
                          className="flex cursor-pointer items-center justify-between rounded-lg bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-[var(--text-primary)]">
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
          <div className="rounded-2xl border border-overlay/[0.065] bg-[var(--bg-panel)] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 font-display text-lg font-bold text-[var(--text-primary)]">
                  <Award className="h-5 w-5 text-[var(--text-primary)]" /> Propozycja obsady
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Każda osoba dostaje jedną rolę, tak by suma podobieństw była jak największa. Role bez oryginalnego
                  głosu nie biorą udziału. Teraz oryginalne głosy mają: {charactersWithRefs.length} z {allCharacters.length}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onSaveCastBindingsToSeries && (
                  <button
                    onClick={handleSaveToSeriesCast}
                    disabled={bestAssignments.length === 0}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent)]/20 px-3.5 py-2 text-xs font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)]/32 disabled:opacity-40"
                  >
                    <BookmarkCheck className="h-4 w-4" /> Zapisz do Stałej obsady serialu
                  </button>
                )}
                <button
                  onClick={handleApplyBestCast}
                  disabled={bestAssignments.length === 0}
                  className="comic-badge flex items-center gap-2 rounded-xl bg-[var(--text-primary)] px-4 py-2 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105 disabled:opacity-40"
                >
                  <Wand2 className="h-4 w-4" /> Zastosuj w zakładce Obsada
                </button>
              </div>
            </div>

            {bestAssignments.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                {people.length === 0 ? 'Dodaj próbki głosów ekipy.' : 'Dodaj oryginalne głosy postaci, żeby zobaczyć propozycję obsady.'}
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {bestAssignments.map((a, idx) => {
                  const tpl = allCharacters.find((c) => c.key === a.characterKey);
                  return (
                    <div
                      key={`${a.collaboratorId}-${a.characterKey}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] p-3.5"
                      style={{ borderLeft: `4px solid ${tpl?.color ?? '#f4f4f5'}` }}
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
                            color={tpl?.color ?? '#f4f4f5'}
                            avatarUrl={tpl?.avatarUrl}
                            customAvatars={customAvatars}
                            size="xl"
                            rounded="2xl"
                          />
                        </button>
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Przypisanie #{idx + 1}</div>
                          <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                            {a.collaboratorName} → {a.characterName}
                          </div>
                          <div className="text-[12px] text-[var(--text-secondary)]">
                            {a.score.verdict} · Preset: <span className="text-[var(--text-primary)]">{a.score.suggestedFx.presetId}</span>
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
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {people.length >= 2 && allCharacters.length > 0 && (() => {
              const targetChar = allCharacters.find((c) => c.key === abCharKey) ?? allCharacters[0];
              const rankedForChar = people
                .map((col) => ({ col, score: scoreMatrix[col.id]?.[targetChar.key] }))
                .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
                .sort((a, b) => b.score.overall - a.score.overall);
              if (rankedForChar.length < 2) return null;
              const topA = rankedForChar[0];
              const topB = rankedForChar[1];
              const cmp = compareCastingCandidates(topA.col.subjectName, topA.score, topB.col.subjectName, topB.score);
              return (
                <div className="mt-6 rounded-2xl border border-[var(--accent)]/28 bg-[var(--bg-panel)] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                      <GitCompareArrows className="h-4 w-4 text-[var(--accent-text)]" /> Porównanie A/B kandydatów
                    </div>
                    <select
                      value={targetChar.key}
                      onChange={(e) => setAbCharKey(e.target.value)}
                      className="rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                          isWin ? 'border-emerald-400/45 bg-emerald-950/15' : 'border-overlay/[0.08] bg-overlay/[0.02]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">{label}</div>
                            <div className="text-sm font-bold text-[var(--text-primary)]">{item.col.subjectName}</div>
                          </div>
                          <div
                            className="font-mono-tabular text-xl font-bold"
                            style={{ color: scoreBarColor(item.score.overall) }}
                          >
                            {item.score.overall}%
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-3 text-[12px] text-[var(--text-secondary)]">
                          <span>Wysokość: <strong className="text-[var(--text-primary)]">{item.score.pitchScore ?? '—'}%</strong></span>
                          <span>Barwa: <strong className="text-[var(--text-primary)]">{item.score.timbreScore ?? '—'}%</strong></span>
                          <span>FX: <code className="text-[var(--accent-ink)]">{item.score.suggestedFx.presetId}</code></span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[12px] text-[var(--text-secondary)]">{cmp.summary}</p>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Character Card Spotlight Modal */}
      {inspectedChar && (() => {
        const ref = refByCharKey.get(inspectedChar.key);
        const ranking = people
          .map((col) => ({ col, score: scoreMatrix[col.id]?.[inspectedChar.key] }))
          .filter((x): x is { col: VoiceSampleRecord; score: VoiceMatchScore } => Boolean(x.score))
          .sort((a, b) => b.score.overall - a.score.overall);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
            onClick={() => setInspectedCharKey(null)}
          >
            <div
              className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-overlay/[0.12] bg-[var(--bg-panel)] shadow-[0_24px_80px_rgba(0,0,0,0.85)] md:flex-row"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setInspectedCharKey(null)}
                title="Zamknij kartę (Esc)"
                className="absolute right-3.5 top-3.5 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-overlay/15 bg-black/65 text-white/90 backdrop-blur-md transition hover:bg-black/90"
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
                bottomContent={
                  <div>
                    <h3 className="font-display text-3xl font-bold leading-tight text-[var(--text-primary)] drop-shadow">
                      {inspectedChar.name}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--accent-ink)]">{inspectedChar.role}</p>
                  </div>
                }
              />

              {/* Right Details */}
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 sm:p-6">
                <div>
                  <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Profil głosu i charakter
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--text-primary)]">
                    {inspectedChar.voiceArchetype}
                  </p>
                  <div className="mt-2.5 rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] px-3.5 py-2.5 text-xs italic text-[var(--text-primary)]">
                    „{inspectedChar.auditionLinePl}”
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between rounded-xl bg-[var(--bg-panel)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Domyślny preset FX</span>
                    <span className="font-mono-tabular font-bold text-[var(--accent-ink)]">
                      {inspectedChar.defaultVoicePreset}
                    </span>
                  </div>
                </div>

                {/* Top matching collaborators */}
                {ranking.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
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
                          className="flex items-center justify-between rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] px-3 py-2 text-xs transition hover:border-[var(--accent)]/50 hover:bg-[var(--bg-elevated)]"
                        >
                          <span className="truncate text-[var(--text-primary)]">
                            <strong className="mr-1.5 text-[var(--text-muted)]">#{idx + 1}</strong>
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
                <div className="mt-auto flex flex-wrap gap-2 border-t border-overlay/[0.08] pt-3">
                  <button
                    type="button"
                    onClick={() => triggerAvatarUpload(inspectedChar.key)}
                    className="flex items-center gap-1.5 rounded-xl border border-overlay/[0.12] bg-overlay/[0.05] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.1]"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Podmień zdjęcie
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
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--text-primary)]" /> {ref ? 'Podmień oryginał' : 'Wgraj oryginał'}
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
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-hover)]/15 px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]/25"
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

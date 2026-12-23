import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BuiltinSfxId,
  CollabPeer,
  CollabSession,
  DubCharacter,
  DubCue,
  DubbingProject,
  InspectorTab,
  ProjectSnapshot,
  QaIssue,
  SfxClip,
  StudioView,
  VoiceEffectSettings,
  VoicePresetId,
  VoiceSampleRecord,
} from './types/dubbing';
import { useAdrCountIn } from './hooks/useAdrCountIn';
import { useProjectHistory } from './hooks/useProjectHistory';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useToasts } from './hooks/useToasts';
import { useAppUpdatePrompt } from './hooks/useAppUpdatePrompt';
import { buildCloudAvatarMap, inferCharacterKey } from './lib/avatarStore';
import { buildProjectDiscordSummary } from './lib/discordSummary';
import { createPawsTrailerProject, PAWS_TRAILER_PROJECT_ID } from './lib/pawsOfPurityTrailerProject';
import { normalizePolishDialogueTypography } from './lib/scriptStats';
import type { GuideActionTarget } from './lib/studioGuide';
import { useStudioGuide } from './hooks/useStudioGuide';
import {
  cloneCueForClipboard,
  compactTrackCues,
  computeAudioMixSignature,
  hasWebAudioContent,
  findCueToSplit,
  instantiatePastedCue,
  moveCuesByDelta,
  moveCuesToCharacter,
  resolveTrackOverlaps,
  rippleDeleteCue,
  type CueClipboardPayload,
} from './lib/timelineActions';
import { useUiLayout } from './hooks/useUiLayout';
import { createBlankProject } from './lib/demoProject';
import {
  deleteMediaBlob,
  deleteProjectById,
  deleteVoiceSample,
  loadAllProjects,
  loadAllVoiceSamples,
  loadMediaBlob,
  saveMediaBlob,
  saveProject,
  saveSnapshot,
  saveVoiceSample,
} from './lib/audioStore';
import {
  collectProjectAudioIds,
  connectRoomChannel,
  deleteRoomAudio,
  deleteRoomVoiceSample,
  downloadRoomAudio,
  fetchCollabRoom,
  fetchRoomCatalogState,
  fetchRoomProject,
  getOrCreateClientId,
  listRoomMedia,
  listRoomProjects,
  listRoomVoiceSamples,
  loadSavedCollabSession,
  loadSavedNickname,
  mergeIncomingCloudProject,
  readRoomCodeFromUrl,
  saveCollabRoomProject,
  saveRoomCatalogState,
  saveRoomProjectToLibrary,
  saveCollabSession,
  setRoomCodeInUrl,
  uploadRoomAudio,
  upsertRoomVoiceSample,
  type RoomChannelHandle,
  type RoomMediaMeta,
  type RoomProjectSummary,
  PRIMARY_ROOM_ID,
} from './lib/collabClient';
import { PREVIEW_QUALITY_CONFIGS, type ResolvedPreviewQuality } from './lib/previewQuality';
import {
  SERIES_CATALOG,
  createBlankSeriesTemplateProject,
  createEpisodeTemplateProject,
  loadLocalCatalogState,
  makeEpisodeMetaKey,
  mergeSeriesCatalogs,
  saveLocalCatalogState,
  type CatalogTeamState,
  type SeriesCatalogEntry,
  type SeriesEpisodeEntry,
  type SeriesSeasonEntry,
} from './lib/seriesCatalog';
import {
  AUTO_TRIM_KEY,
  clearVoiceCache,
  computeWaveformBars,
  decodeBlobToAudioBuffer,
  detectSpeechBounds,
  evictDecodedMedia,
  getAudioContext,
  mixProjectAudio,
  resolveCueAudio,
  synthesizeSfx,
} from './lib/audioEngine';
import { startMicSession, type ActiveMicSession } from './lib/micRecorder';
import { extractVideoMetadataAndThumbnails } from './lib/videoThumbnails';
import {
  applyPawsOfPurityPilotScript,
  shouldAutoLoadPawsPilot,
  shouldAutoUpgradePawsPilotTiming,
} from './lib/pawsOfPurityPilotScript';
import { applySafeQaFixes, runProjectQa } from './lib/qa';
import { cloneVoicePreset } from './lib/voicePresets';
import { calcAutoFitSpeed, calcProjectTotalDuration, clamp, estimatePolishDuration, getCueEffectiveDuration, uid } from './lib/timecode';
import type { TranscriptCue } from './lib/transcript';
import { STUDIO_COMMANDS } from './lib/commandPalette';

import { StudioMobileNav, StudioRail, StudioTopBar } from './components/StudioHeader';
import { StageMonitor } from './components/StageMonitor';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import { InspectorPanel } from './components/InspectorPanel';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import type { AutoDubApplyPayload } from './components/AutoDubModal';
import { RoomAccessGate } from './components/RoomAccessGate';
import { ToastBar } from './components/ToastBar';
import { detectEmbeddedSubtitles, type EmbeddedSubtitleResult } from './lib/embeddedSubtitles';

// Code-split heavier studio views & modals for faster initial load
const ScriptView = lazy(() => import('./components/ScriptView').then((m) => ({ default: m.ScriptView })));
const CastView = lazy(() => import('./components/CastView').then((m) => ({ default: m.CastView })));
const ProjectsModal = lazy(() => import('./components/ProjectsModal').then((m) => ({ default: m.ProjectsModal })));
const HelpQaModal = lazy(() => import('./components/HelpQaModal').then((m) => ({ default: m.HelpQaModal })));
const BoothView = lazy(() => import('./components/BoothView').then((m) => ({ default: m.BoothView })));
const CastingView = lazy(() => import('./components/CastingView').then((m) => ({ default: m.CastingView })));
const SeriesCatalogView = lazy(() => import('./components/SeriesCatalogView').then((m) => ({ default: m.SeriesCatalogView })));
const StartEpisodeModal = lazy(() => import('./components/StartEpisodeModal').then((m) => ({ default: m.StartEpisodeModal })));
const CollabModal = lazy(() => import('./components/CollabModal').then((m) => ({ default: m.CollabModal })));
const TeleprompterModal = lazy(() => import('./components/TeleprompterModal').then((m) => ({ default: m.TeleprompterModal })));
const ScratchpadModal = lazy(() => import('./components/ScratchpadModal').then((m) => ({ default: m.ScratchpadModal })));
const InboxModal = lazy(() => import('./components/InboxModal').then((m) => ({ default: m.InboxModal })));
const ExportModal = lazy(() => import('./components/ExportModal').then((m) => ({ default: m.ExportModal })));
const AutoDubModal = lazy(() => import('./components/AutoDubModal').then((m) => ({ default: m.AutoDubModal })));
const StudioGuideModal = lazy(() => import('./components/StudioGuideModal').then((m) => ({ default: m.StudioGuideModal })));

const ACTIVE_PROJECT_KEY = 'dubbing_studio_active_project_v1';

// Distinct role colors harmonized with Haraka Studio's crimson rose & starlight palette
const CHAR_PALETTE = ['#f43f5e', '#f4f4f5', '#a1a1aa', '#b197fc', '#ffa94d', '#38d9a9', '#f06595', '#74c0fc'];

function calcTotalDuration(p: DubbingProject): number {
  return calcProjectTotalDuration(p);
}

export default function App() {
  const [projects, setProjects] = useState<DubbingProject[]>([]);
  const [project, setProject] = useState<DubbingProject>(() => createBlankProject('Nowy projekt'));
  const [hydrated, setHydrated] = useState(false);

  const [view, setView] = useState<StudioView>('studio');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cue');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');

  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;
  const { toasts, notify, dismissToast } = useToasts();
  const { updateAvailable, applyUpdate, dismiss: dismissUpdate } = useAppUpdatePrompt();
  const [abOriginalMode, setAbOriginalMode] = useState(false);
  const abOriginalModeRef = useRef(false);
  const abGainNodeRef = useRef<GainNode | null>(null);
  useEffect(() => {
    abOriginalModeRef.current = abOriginalMode;
    if (abGainNodeRef.current) {
      abGainNodeRef.current.gain.value = abOriginalMode ? 0 : 1;
    }
  }, [abOriginalMode]);
  const {
    canUndo,
    canRedo,
    commitProject,
    handleUndo,
    handleRedo,
    clearHistory,
    pushSnapshotBeforeReplace,
  } = useProjectHistory(setProject, projectRef, notify, 45);

  // Transport & Playback
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [loopCue, setLoopCue] = useState(false);
  const [loopRange, setLoopRange] = useState(false);
  const autoLoadedPilotIdsRef = useRef<Set<string>>(new Set());
  const [playbackRate, setPlaybackRate] = useState(1);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const activeMicRef = useRef<ActiveMicSession | null>(null);
  const recCueIdRef = useRef<string | null>(null);
  const recTimerRef = useRef<number | null>(null);

  // Video object URL
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoUrlRef = useRef<string | null>(null);

  // Loudness meter
  const [loudnessReading, setLoudnessReading] = useState<{ lufs: number; peakDb: number } | null>(null);
  const [measuringLoudness, setMeasuringLoudness] = useState(false);

  // Modals
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [catalogState, setCatalogState] = useState<CatalogTeamState>(() => loadLocalCatalogState());
  const [cloudProjects, setCloudProjects] = useState<RoomProjectSummary[]>([]);
  const [cloudCatalogSyncing, setCloudCatalogSyncing] = useState(false);
  const [startEpTarget, setStartEpTarget] = useState<{
    series: SeriesCatalogEntry;
    season: SeriesSeasonEntry;
    episode: SeriesEpisodeEntry;
  } | null>(null);
  const saveCatalogTimerRef = useRef<number | null>(null);
  const mergedCatalog = useMemo(
    () => mergeSeriesCatalogs(SERIES_CATALOG, catalogState.customSeries),
    [catalogState.customSeries]
  );
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxNewCount, setInboxNewCount] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'shortcuts' | 'qa'>('shortcuts');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const {
    adrCountInEnabled,
    setAdrCountInEnabled,
    adrCountdown,
    isCountingDown,
    cancelCountIn,
    startCountIn,
  } = useAdrCountIn();
  const { canInstallPwa, handleInstallPwa } = usePwaInstall();
  const { inspectorOpen, setInspectorOpen, timelineHeight, setTimelineHeight, startTimelineResize } = useUiLayout();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('haraka_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('haraka_theme', theme);
    } catch {
      /* ignore quota */
    }
  }, [theme]);
  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  const [autoDubOpen, setAutoDubOpen] = useState(false);
  const [autoDubFile, setAutoDubFile] = useState<File | null>(null);
  const [autoDubScan, setAutoDubScan] = useState<EmbeddedSubtitleResult | null>(null);
  const [clipboardCue, setClipboardCue] = useState<CueClipboardPayload | null>(null);
  const [selectedCueIds, setSelectedCueIds] = useState<string[]>([]);
  const [razorMode, setRazorMode] = useState(false);
  const quickVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Collaboration (Haraka Studio live rooms + PIN) & Hazbin Hotel Casting samples
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabSession, setCollabSession] = useState<CollabSession | null>(() => loadSavedCollabSession());

  // Automatically fetch unread recruitment inbox count when signed into primary team room
  useEffect(() => {
    if (!collabSession || collabSession.roomId !== PRIMARY_ROOM_ID) {
      setInboxNewCount(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { SUPABASE_ANON_KEY, SUPABASE_URL } = await import('./lib/supabaseConfig');
        const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/haraka_list_contact_messages`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            p_room_id: collabSession.roomId,
            p_token: collabSession.token,
          }),
        });
        if (!res.ok) return;
        const rows = (await res.json()) as Array<{ status?: string }>;
        if (!cancelled && Array.isArray(rows)) {
          setInboxNewCount(rows.filter((r) => r.status === 'new').length);
        }
      } catch {
        // silent background check
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [collabSession?.roomId, collabSession?.token]);
  const [gateState, setGateState] = useState<'checking' | 'verified' | 'error'>('checking');
  const { guideOpen, guideInitialTab, openGuide, closeGuide } = useStudioGuide(gateState);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [gateRetryNonce, setGateRetryNonce] = useState(0);
  const [collabStatus, setCollabStatus] = useState<'offline' | 'connecting' | 'connected' | 'error'>('offline');
  const [collabPeers, setCollabPeers] = useState<CollabPeer[]>([]);
  const [followDirector, setFollowDirector] = useState(true);
  const [syncingMedia, setSyncingMedia] = useState(false);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => readRoomCodeFromUrl());
  const [voiceSamples, setVoiceSamples] = useState<VoiceSampleRecord[]>([]);

  const collabSessionRef = useRef<CollabSession | null>(collabSession);
  collabSessionRef.current = collabSession;
  const collabChannelRef = useRef<RoomChannelHandle | null>(null);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const followDirectorRef = useRef(followDirector);
  followDirectorRef.current = followDirector;
  const lastRemoteProjectAtRef = useRef(0);
  const saveRoomTimerRef = useRef<number | null>(null);
  const broadcastTimerRef = useRef<number | null>(null);
  const directorTimerRef = useRef<number | null>(null);
  const uploadedMediaIdsRef = useRef<Set<string>>(new Set());

  // Audio playback nodes & race-condition / caching refs
  const playSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playTokenRef = useRef(0);
  const mixCacheRef = useRef<{ key: string; buffer: AudioBuffer; durationSec: number } | null>(null);
  const scrubTimerRef = useRef<number | null>(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartPosRef = useRef(0);
  const playheadRef = useRef(playheadSec);
  const uiCommitIntervalMsRef = useRef<number>(PREVIEW_QUALITY_CONFIGS.full.uiCommitIntervalMs);
  const nativeVideoClockRef = useRef<{ timeSec: number; wallMs: number } | null>(null);
  const handlePreviewQualityChange = useCallback((tier: ResolvedPreviewQuality) => {
    uiCommitIntervalMsRef.current = PREVIEW_QUALITY_CONFIGS[tier].uiCommitIntervalMs;
  }, []);
  const handleNativeVideoTime = useCallback((timeSec: number) => {
    nativeVideoClockRef.current = { timeSec, wallMs: performance.now() };
  }, []);
  playheadRef.current = playheadSec;
  const playbackRateRef = useRef(playbackRate);
  const rafRef = useRef(0);

  // Load projects from IndexedDB on boot
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await loadAllProjects();
        if (!alive) return;
        if (list.length > 0) {
          const isUntouchedOldDemo =
            list.length === 1 &&
            list[0].id === 'demo-krakow-dub' &&
            !list[0].video.videoId &&
            list[0].cues.every((c) => c.takes.length === 0);
          if (isUntouchedOldDemo) {
            await deleteProjectById('demo-krakow-dub').catch(() => {});
            const blank = createBlankProject('Nowy projekt');
            await saveProject(blank);
            if (!alive) return;
            setProjects([blank]);
            setProject(blank);
            setSelectedCueId(null);
          } else {
            const savedId = (() => {
              try {
                return localStorage.getItem(ACTIVE_PROJECT_KEY);
              } catch {
                return null;
              }
            })();
            const active = list.find((p) => p.id === savedId) ?? list[0];
            setProjects(list);
            setProject(active);
            setSelectedCueId(active.cues[0]?.id ?? null);
          }
        } else {
          const blank = createBlankProject('Nowy projekt');
          await saveProject(blank);
          if (!alive) return;
          setProjects([blank]);
          setProject(blank);
          setSelectedCueId(null);
        }
      } catch {
        const blank = createBlankProject('Nowy projekt');
        setProjects([blank]);
        setProject(blank);
        setSelectedCueId(null);
      } finally {
        if (alive) setHydrated(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Sync video blob URL from IndexedDB when videoId changes
  useEffect(() => {
    let cancelled = false;
    const vidId = project.video.videoId;
    if (!vidId) {
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
      setVideoUrl(null);
      return;
    }
    loadMediaBlob(vidId)
      .then((blob) => {
        if (cancelled) return;
        if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
        if (blob) {
          const url = URL.createObjectURL(blob);
          videoUrlRef.current = url;
          setVideoUrl(url);
        } else {
          setVideoUrl(null);
        }
      })
      .catch(() => {
        if (!cancelled) setVideoUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project.video.videoId]);

  // Debounced autosave to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      try {
        await saveProject(project);
        try {
          localStorage.setItem(ACTIVE_PROJECT_KEY, project.id);
        } catch {
          /* ignore */
        }
        setProjects((prev) => {
          const exists = prev.some((p) => p.id === project.id);
          return exists ? prev.map((p) => (p.id === project.id ? project : p)) : [project, ...prev];
        });
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    }, 380);
    return () => window.clearTimeout(timer);
  }, [project, hydrated]);

  // --- Collaboration & Cloud Sync (Haraka Studio live rooms) ---
  const syncVoiceSamplesFromRoom = useCallback(async (session: CollabSession) => {
    try {
      const remote = await listRoomVoiceSamples(session);
      setVoiceSamples((local) => {
        const map = new Map<string, VoiceSampleRecord>();
        for (const s of local) {
          if (!s.roomId || s.roomId === session.roomId) map.set(s.id, s);
        }
        for (const r of remote) map.set(r.id, r);
        return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
      });
    } catch {
      /* ignore */
    }
  }, []);

  const downloadSingleRoomAudio = useCallback(
    async (session: CollabSession, audioId: string) => {
      try {
        const existing = await loadMediaBlob(audioId).catch(() => null);
        if (existing) {
          uploadedMediaIdsRef.current.add(audioId);
          return false;
        }
        const blob = await downloadRoomAudio(session, audioId);
        if (!blob) return false;
        await saveMediaBlob(audioId, blob);
        uploadedMediaIdsRef.current.add(audioId);
        evictDecodedMedia(audioId);
        clearVoiceCache();
        mixCacheRef.current = null;
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const syncRoomMediaNow = useCallback(
    async (sessionOverride?: CollabSession, projectOverride?: DubbingProject) => {
      const sess = sessionOverride ?? collabSessionRef.current;
      if (!sess) return;
      const proj = projectOverride ?? projectRef.current;
      setSyncingMedia(true);
      try {
        const remoteMeta = await listRoomMedia(sess.roomId, sess.token);
        const remoteIds = new Set(remoteMeta.map((m) => m.id));
        let downloaded = 0;
        let uploaded = 0;

        for (const meta of remoteMeta) {
          const got = await downloadSingleRoomAudio(sess, meta.id);
          if (got) downloaded += 1;
        }

        // Push any local audio from active project that isn't in cloud yet
        const localAudioItems = collectProjectAudioIds(proj);
        for (const item of localAudioItems) {
          if (remoteIds.has(item.id) || uploadedMediaIdsRef.current.has(item.id)) continue;
          const blob = await loadMediaBlob(item.id).catch(() => null);
          if (!blob || blob.size > 24 * 1024 * 1024) continue;
          const res = await uploadRoomAudio(sess, item.id, blob, { kind: item.kind, label: item.label });
          if (res.ok) {
            uploadedMediaIdsRef.current.add(item.id);
            collabChannelRef.current?.broadcastMediaUploaded(item.id, item.kind, item.label, sess.nickname);
            uploaded += 1;
          }
        }

        if (downloaded > 0 || uploaded > 0) {
          notify(`Zsynchronizowano nagrania (pobrano: ${downloaded}, wysłano: ${uploaded}).`, 'ok');
          // Nudge playback cache refresh without triggering an outbound room save
          lastRemoteProjectAtRef.current = Date.now();
          setProject((p) => ({ ...p }));
        }
      } finally {
        setSyncingMedia(false);
      }
    },
    [downloadSingleRoomAudio, notify]
  );

  const uploadAndBroadcastAudio = useCallback(
    async (audioId: string, blob: Blob, kind: RoomMediaMeta['kind'], label: string, durationSec = 0) => {
      const sess = collabSessionRef.current;
      if (!sess || blob.size > 24 * 1024 * 1024) return;
      const res = await uploadRoomAudio(sess, audioId, blob, { kind, label, durationSec });
      if (res.ok) {
        uploadedMediaIdsRef.current.add(audioId);
        collabChannelRef.current?.broadcastMediaUploaded(audioId, kind, label, sess.nickname);
      } else {
        notify(`Nie udało się wysłać nagrania do pokoju: ${res.message || 'błąd sieci'}.`, 'warn');
      }
    },
    [notify]
  );

  // Load local voice casting samples on boot
  useEffect(() => {
    loadAllVoiceSamples()
      .then((list) => setVoiceSamples(list))
      .catch(() => {});
  }, []);

  // Connect Supabase Realtime channel when a room session is active (and verify access gate)
  useEffect(() => {
    if (!hydrated || !collabSession) {
      collabChannelRef.current?.disconnect();
      collabChannelRef.current = null;
      setCollabStatus('offline');
      setCollabPeers([]);
      return;
    }

    let alive = true;
    setRoomCodeInUrl(collabSession.roomId);

    const handle = connectRoomChannel(
      collabSession,
      clientIdRef.current,
      {
        view,
        selectedCueId,
        isDirector: collabSession.isDirector,
      },
      {
        onStatusChange: (st) => {
          if (alive) setCollabStatus(st);
        },
        onPeersChange: (peers) => {
          if (alive) setCollabPeers(peers);
        },
        onProjectBroadcast: ({ project: remoteProj, version, by }) => {
          if (!alive) return;
          lastRemoteProjectAtRef.current = Date.now();
          setProject((local) => {
            const merged = mergeIncomingCloudProject(local, remoteProj);
            return merged;
          });
          setCollabSession((prev) => {
            if (!prev) return prev;
            const next = { ...prev, version: Math.max(prev.version, version || prev.version) };
            saveCollabSession(next);
            return next;
          });
          clearVoiceCache();
          mixCacheRef.current = null;
          if (by && by !== collabSession.nickname) {
            setSaveStatus('saved');
          }
        },
        onMediaUploaded: async ({ audioId, label, by }) => {
          if (!alive) return;
          const got = await downloadSingleRoomAudio(collabSession, audioId);
          if (got && alive) {
            lastRemoteProjectAtRef.current = Date.now();
            setProject((p) => ({ ...p }));
            notify(`${by} dodał(a) nagranie „${label || 'audio'}” — gotowe do odsłuchu!`, 'info');
          }
        },
        onCastingUpdated: async () => {
          if (!alive) return;
          await syncVoiceSamplesFromRoom(collabSession);
        },
        onDirectorState: (state) => {
          if (!alive || collabSessionRef.current?.isDirector || !followDirectorRef.current) return;
          if (state.view) setView(state.view);
          if (state.selectedCueId !== undefined) setSelectedCueId(state.selectedCueId);
          if (typeof state.playheadSec === 'number' && Math.abs(state.playheadSec - playheadRef.current) > 0.35) {
            setPlayheadSec(Math.max(0, state.playheadSec));
          }
        },
      }
    );
    collabChannelRef.current = handle;

    // Fetch latest room snapshot & voice samples on reconnect / verify gate token
    (async () => {
      try {
        const snap = await fetchCollabRoom(collabSession.roomId, collabSession.token);
        if (!alive) return;
        if (!snap.ok) {
          if (snap.error === 'unauthorized') {
            saveCollabSession(null);
            setCollabSession(null);
            setGateNotice('Kod pokoju został zmieniony lub sesja wygasła — wpisz aktualny kod Haraka Studio.');
            setGateState('checking');
          } else {
            setGateState('error');
          }
          return;
        }
        setGateState('verified');
        setGateNotice(null);
        if (snap.project_json && typeof snap.project_json === 'object' && Array.isArray(snap.project_json.cues)) {
          lastRemoteProjectAtRef.current = Date.now();
          setProject((local) => mergeIncomingCloudProject(local, snap.project_json!));
          setCollabSession((prev) => {
            if (!prev) return prev;
            const next = { ...prev, version: Number(snap.version) || prev.version, roomName: snap.name || prev.roomName };
            saveCollabSession(next);
            return next;
          });
        }
        await syncVoiceSamplesFromRoom(collabSession);
        await syncRoomMediaNow(collabSession, snap.project_json ?? projectRef.current);
        void refreshCloudCatalogAndProjects(collabSession);
      } catch {
        if (alive) setGateState('error');
      }
    })();

    return () => {
      alive = false;
      handle.disconnect();
      if (collabChannelRef.current === handle) collabChannelRef.current = null;
    };
    // Only reconnect when room identity, token, or manual retry changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, collabSession?.roomId, collabSession?.token, gateRetryNonce]);

  const refreshCloudCatalogAndProjects = useCallback(async (sessionOverride?: CollabSession | null) => {
    const sess = sessionOverride ?? collabSessionRef.current;
    if (!sess) return;
    setCloudCatalogSyncing(true);
    try {
      const [catRes, projRes] = await Promise.all([
        fetchRoomCatalogState(sess),
        listRoomProjects(sess),
      ]);
      if (catRes.ok && catRes.state) {
        const next: CatalogTeamState = {
          customSeries: catRes.state.customSeries as SeriesCatalogEntry[],
          castBindings: catRes.state.castBindings as CatalogTeamState['castBindings'],
          episodeMeta: catRes.state.episodeMeta as CatalogTeamState['episodeMeta'],
        };
        setCatalogState(next);
        saveLocalCatalogState(next);
      }
      if (projRes.ok) {
        setCloudProjects(projRes.projects);
      }
    } finally {
      setCloudCatalogSyncing(false);
    }
  }, []);

  const syncedCharacterAvatars = useMemo(
    () => buildCloudAvatarMap(catalogState.castBindings),
    [catalogState.castBindings],
  );

  const updateCatalogState = useCallback((updater: (prev: CatalogTeamState) => CatalogTeamState) => {
    setCatalogState((prev) => {
      const next = updater(prev);
      saveLocalCatalogState(next);
      const sess = collabSessionRef.current;
      if (sess) {
        if (saveCatalogTimerRef.current) window.clearTimeout(saveCatalogTimerRef.current);
        saveCatalogTimerRef.current = window.setTimeout(() => {
          void saveRoomCatalogState(sess, next);
        }, 550);
      }
      return next;
    });
  }, []);

  // Update presence only when view, selected cue, recording state, or director role changes (never on playhead ticks!)
  useEffect(() => {
    if (!collabSession || !collabChannelRef.current) return;
    collabChannelRef.current.updatePresence({
      view,
      selectedCueId,
      recordingCueId: isRecording ? recCueIdRef.current : null,
      isDirector: collabSession.isDirector,
    });
    if (!collabSession.isDirector) return;
    collabChannelRef.current.broadcastDirectorState({
      view,
      selectedCueId,
      playheadSec: playheadRef.current,
      updatedBy: collabSession.nickname,
      updatedAt: Date.now(),
    });
  }, [collabSession?.roomId, collabSession?.nickname, collabSession?.isDirector, view, selectedCueId, isRecording]);

  // Throttle playhead broadcasts from director to ~2 Hz
  useEffect(() => {
    if (!collabSession?.isDirector || !collabChannelRef.current) return;
    if (directorTimerRef.current) return;
    directorTimerRef.current = window.setTimeout(() => {
      directorTimerRef.current = null;
      const sess = collabSessionRef.current;
      if (!sess?.isDirector) return;
      collabChannelRef.current?.broadcastDirectorState({
        view,
        selectedCueId,
        playheadSec: playheadRef.current,
        updatedBy: sess.nickname,
        updatedAt: Date.now(),
      });
    }, 500);
  }, [collabSession?.isDirector, playheadSec, view, selectedCueId]);

  // Broadcast & persist project edits live to the active collaborative room
  useEffect(() => {
    if (!hydrated || !collabSession) return;
    if (Date.now() - lastRemoteProjectAtRef.current < 260) return;

    if (broadcastTimerRef.current) window.clearTimeout(broadcastTimerRef.current);
    broadcastTimerRef.current = window.setTimeout(() => {
      const sess = collabSessionRef.current;
      if (!sess) return;
      collabChannelRef.current?.broadcastProject(project, sess.version, sess.nickname);
    }, 140);

    if (saveRoomTimerRef.current) window.clearTimeout(saveRoomTimerRef.current);
    saveRoomTimerRef.current = window.setTimeout(async () => {
      const sess = collabSessionRef.current;
      if (!sess) return;
      const res = await saveCollabRoomProject(sess.roomId, sess.token, project, sess.version, sess.nickname);
      if (res.ok && res.version) {
        void saveRoomProjectToLibrary(sess, project, null).catch(() => {});
        setCollabSession((prev) => {
          if (!prev || prev.roomId !== sess.roomId) return prev;
          const next = { ...prev, version: Number(res.version) };
          saveCollabSession(next);
          return next;
        });
        setSaveStatus('saved');
      } else if (res.conflict && res.project_json) {
        // Optimistic conflict: accept newer version from room & bump local version
        lastRemoteProjectAtRef.current = Date.now();
        setCollabSession((prev) => {
          if (!prev) return prev;
          const next = { ...prev, version: Number(res.version) || prev.version + 1 };
          saveCollabSession(next);
          return next;
        });
        setProject((local) => mergeIncomingCloudProject(local, res.project_json!));
        notify(`Zsynchronizowano nowszą wersję projektu od ${res.updated_by || 'ekipy'}.`, 'info');
      }
    }, 620);

    return () => {
      if (broadcastTimerRef.current) window.clearTimeout(broadcastTimerRef.current);
      if (saveRoomTimerRef.current) window.clearTimeout(saveRoomTimerRef.current);
    };
  }, [project, hydrated, collabSession?.roomId, collabSession?.token, notify]);

  const handleCollabConnected = useCallback(
    async (session: CollabSession, remoteProject: DubbingProject | null, isCreator: boolean, persistLocal?: boolean) => {
      const keepLocal =
        persistLocal !== undefined
          ? persistLocal
          : (() => {
              try {
                return Boolean(localStorage.getItem('haraka_active_room_session_v1'));
              } catch {
                return true;
              }
            })();
      saveCollabSession(session, keepLocal);
      setCollabSession(session);
      setGateState('verified');
      setGateNotice(null);
      setRoomCodeInUrl(session.roomId);
      setPendingRoomCode(null);
      setCollabOpen(false);
      setFollowDirector(!isCreator);
      if (!isCreator && remoteProject && Array.isArray(remoteProject.cues)) {
        lastRemoteProjectAtRef.current = Date.now();
        setProject((local) => mergeIncomingCloudProject(local, remoteProject));
        setSelectedCueId(remoteProject.cues[0]?.id ?? null);
      }
      if (isCreator) {
        // Upload existing local project takes/media right away so joiners can hear them
        void syncRoomMediaNow(session, projectRef.current);
      }
    },
    [syncRoomMediaNow]
  );

  const handleLeaveCollab = useCallback(() => {
    collabChannelRef.current?.disconnect();
    collabChannelRef.current = null;
    saveCollabSession(null);
    setCollabSession(null);
    setGateState('checking');
    setGateNotice('Wylogowano z pokoju Haraka Studio — wpisz kod, aby wejść ponownie.');
    setCollabStatus('offline');
    setCollabPeers([]);
    setRoomCodeInUrl(null);
    setPendingRoomCode(null);
    setCollabOpen(false);
  }, []);

  const handleSaveVoiceSample = useCallback(
    async (sample: VoiceSampleRecord, blob: Blob) => {
      if (sample.audioId) {
        await saveMediaBlob(sample.audioId, blob);
      }
      await saveVoiceSample(sample);
      setVoiceSamples((prev) => {
        const rest = prev.filter((x) => x.id !== sample.id);
        return [sample, ...rest].sort((a, b) => b.createdAt - a.createdAt);
      });
      const sess = collabSessionRef.current;
      if (sess) {
        if (sample.audioId) {
          await uploadAndBroadcastAudio(
            sample.audioId,
            blob,
            sample.kind === 'character_ref' ? 'ref_sample' : 'voice_sample',
            sample.subjectName,
            sample.durationSec
          );
        }
        const savedRemote = await upsertRoomVoiceSample(sess, sample);
        if (savedRemote) {
          collabChannelRef.current?.broadcastCastingUpdated('upsert', savedRemote.id, sess.nickname);
        }
      }
    },
    [uploadAndBroadcastAudio]
  );

  const handleDeleteVoiceSample = useCallback(
    async (sampleId: string) => {
      const target = voiceSamples.find((s) => s.id === sampleId);
      await deleteVoiceSample(sampleId).catch(() => {});
      if (target?.audioId) {
        await deleteMediaBlob(target.audioId).catch(() => {});
      }
      setVoiceSamples((prev) => prev.filter((s) => s.id !== sampleId));
      const sess = collabSessionRef.current;
      if (sess) {
        await deleteRoomVoiceSample(sess, sampleId);
        if (target?.audioId) await deleteRoomAudio(sess, target.audioId);
        collabChannelRef.current?.broadcastCastingUpdated('delete', sampleId, sess.nickname);
      }
      notify('Usunięto próbkę głosu.', 'info');
    },
    [voiceSamples, notify]
  );

  const handleApplyCastingToProject = useCallback(
    (
      assignments: Array<{
        name: string;
        role: string;
        color: string;
        avatarEmoji: string;
        avatarUrl?: string;
        defaultVoicePreset: VoicePresetId;
        actorName: string;
        suggestedPitchHz: number;
      }>
    ) => {
      commitProject((prev) => {
        const nextChars = [...prev.characters];
        for (const a of assignments) {
          const existingIdx = nextChars.findIndex((c) => c.name.toLowerCase() === a.name.toLowerCase());
          if (existingIdx >= 0) {
            nextChars[existingIdx] = {
              ...nextChars[existingIdx],
              role: a.role,
              color: a.color,
              avatarEmoji: a.avatarEmoji,
              avatarUrl: a.avatarUrl ?? nextChars[existingIdx].avatarUrl,
              actorName: a.actorName || nextChars[existingIdx].actorName,
              defaultVoicePreset: a.defaultVoicePreset,
              demoPitchHz: a.suggestedPitchHz,
            };
          } else {
            nextChars.push({
              id: uid('char'),
              name: a.name,
              role: a.role,
              color: a.color,
              avatarEmoji: a.avatarEmoji,
              avatarUrl: a.avatarUrl,
              actorName: a.actorName,
              defaultVoicePreset: a.defaultVoicePreset,
              demoPitchHz: a.suggestedPitchHz,
              muted: false,
              solo: false,
              volume: 1,
              pan: 0,
              armed: false,
            });
          }
        }
        return { ...prev, characters: nextChars };
      });
      setView('cast');
      notify(`Zaktualizowano obsadę (${assignments.length} ról z castingu Hazbin Hotel)!`, 'ok');
    },
    [commitProject, notify]
  );

  const handleApplySuggestedFx = useCallback(
    (
      characterName: string,
      suggestedFx: { pitchSemitones: number; eqLowDb: number; eqHighDb: number; presetId: VoicePresetId }
    ) => {
      const target = projectRef.current.characters.find(
        (c) => c.name.toLowerCase() === characterName.toLowerCase()
      );
      if (!target) {
        notify(`Najpierw dodaj postać „${characterName}” do obsady (np. przyciskiem „Wrzuć najlepszą obsadę”).`, 'info');
        return;
      }
      const nextFx: VoiceEffectSettings = {
        ...cloneVoicePreset(suggestedFx.presetId),
        pitchSemitones: suggestedFx.pitchSemitones,
        eqLowDb: suggestedFx.eqLowDb,
        eqHighDb: suggestedFx.eqHighDb,
      };
      commitProject((prev) => ({
        ...prev,
        characters: prev.characters.map((ch) =>
          ch.id === target.id
            ? { ...ch, defaultVoicePreset: suggestedFx.presetId, updatedAt: Date.now() }
            : ch
        ),
        cues: prev.cues.map((q) =>
          q.characterId === target.id ? { ...q, voiceEffects: { ...nextFx }, updatedAt: Date.now() } : q
        ),
      }));
      clearVoiceCache();
      notify(`Zastosowano sugerowane FX do roli „${target.name}” (${suggestedFx.presetId}, ${suggestedFx.pitchSemitones > 0 ? '+' : ''}${suggestedFx.pitchSemitones} st).`, 'ok');
    },
    [commitProject, notify]
  );

  const handleAutoFitCueSpeed = useCallback(
    (cueId: string) => {
      const cue = projectRef.current.cues.find((c) => c.id === cueId);
      if (!cue) return;
      const fit = calcAutoFitSpeed(cue);
      if (!fit) {
        notify('Ta kwestia nie ma jeszcze dubla do dopasowania.', 'info');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId
            ? { ...c, voiceEffects: { ...c.voiceEffects, speed: fit.speed }, updatedAt: Date.now() }
            : c
        ),
      }));
      clearVoiceCache();
      notify(
        fit.clamped
          ? `Dopasowano tempo do bezpiecznego limitu ${fit.speed.toFixed(2)}× (z ${fit.rawDurSec}s → ${fit.fittedDurSec}s).`
          : `Idealnie dopasowano tempo ${fit.speed.toFixed(2)}× (${fit.rawDurSec}s → ${fit.fittedDurSec}s / okno ${fit.slotDurSec}s).`,
        'ok'
      );
    },
    [commitProject, notify]
  );

  const handleAutoMasterScene = useCallback(() => {
    commitProject((prev) => {
      const charPeaks = new Map<string, number[]>();
      for (const cue of prev.cues) {
        const take = cue.takes.find((t) => t.id === cue.activeTakeId) ?? cue.takes[cue.takes.length - 1];
        if (!take || typeof take.peakDb !== 'number' || !Number.isFinite(take.peakDb)) continue;
        const arr = charPeaks.get(cue.characterId) ?? [];
        arr.push(take.peakDb);
        charPeaks.set(cue.characterId, arr);
      }

      const nextChars = prev.characters.map((ch) => {
        const peaks = charPeaks.get(ch.id);
        if (!peaks || peaks.length === 0) return ch;
        const avgPeak = peaks.reduce((a, b) => a + b, 0) / peaks.length;
        // Aim voices near -6 dBFS average peak before master limiter
        const deltaDb = clamp(-6 - avgPeak, -6, 7);
        const linear = clamp(Math.pow(10, deltaDb / 20), 0.65, 1.45);
        return { ...ch, volume: Number(linear.toFixed(2)), updatedAt: Date.now() };
      });

      const nextCues = prev.cues.map((c) => ({
        ...c,
        voiceEffects: {
          ...c.voiceEffects,
          noiseGate: true,
          compressor: true,
          deEsser: true,
          studioEnhance: true,
          normalize: true,
        },
        updatedAt: Date.now(),
      }));

      return {
        ...prev,
        targetLufs: prev.targetLufs ?? -14,
        characters: nextChars,
        cues: nextCues,
        music: {
          ...prev.music,
          duckingEnabled: prev.music.id !== 'none' ? true : prev.music.duckingEnabled,
          duckAmountDb: prev.music.id !== 'none' ? Math.max(prev.music.duckAmountDb, 12) : prev.music.duckAmountDb,
        },
      };
    });
    clearVoiceCache();
    mixCacheRef.current = null;
    notify('Auto-Mastering gotowy: wyrównano poziomy aktorów, włączono bramkę/kompresor/de-esser i cel −14 LUFS!', 'ok');
  }, [commitProject, notify]);

  // Stop playback helper (always invalidates any in-flight async mix!)
  const stopPlayback = useCallback((keepPlayingFlag = false) => {
    playTokenRef.current += 1;
    if (scrubTimerRef.current) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const oldSrc = playSourceRef.current;
    playSourceRef.current = null;
    if (oldSrc) {
      oldSrc.onended = null;
      try {
        oldSrc.stop();
      } catch {
        /* ignore */
      }
      try {
        oldSrc.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (!keepPlayingFlag) {
      setIsPlaying(false);
      setIsBuffering(false);
    }
  }, []);

  const stopPreview = useCallback(() => {
    try {
      previewSourceRef.current?.stop();
    } catch {
      /* ignore */
    }
    previewSourceRef.current = null;
  }, []);

  const handlePlayOriginalWindow = useCallback(
    async (startSec: number, endSec: number) => {
      const origId = projectRef.current.originalAudio.audioId;
      if (!origId) {
        notify('Brak wgranej ścieżki oryginału — wskaż plik wideo lub audio, aby go odsłuchać.', 'info');
        return;
      }
      stopPreview();
      try {
        const blob = await loadMediaBlob(origId);
        if (!blob) return;
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await decodeBlobToAudioBuffer(blob);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        previewSourceRef.current = src;
        const dur = Math.max(0.4, endSec - startSec);
        src.start(0, clamp(startSec, 0, Math.max(0, buf.duration - 0.1)), dur);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się odtworzyć oryginału.', 'warn');
      }
    },
    [stopPreview, notify]
  );

  const totalDurationSec = useMemo(() => calcTotalDuration(project), [project]);

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) ?? null,
    [project.cues, selectedCueId]
  );

  const deferredProject = useDeferredValue(project);
  const qaIssues = useMemo(() => runProjectQa(deferredProject), [deferredProject]);
  const qaErrorCount = useMemo(() => qaIssues.filter((i) => i.severity === 'error').length, [qaIssues]);
  const qaWarnCount = useMemo(() => qaIssues.filter((i) => i.severity === 'warn').length, [qaIssues]);

  // Real-time synchronized audio playback with mix caching & race-condition guard
  const startPlaybackFrom = useCallback(
    async (fromSec: number) => {
      stopPreview();
      stopPlayback(true);
      const token = playTokenRef.current;

      const proj = projectRef.current;
      const total = calcTotalDuration(proj);
      const activeCue = loopCue ? proj.cues.find((c) => c.id === selectedCueId) : null;
      const hasSceneRange =
        loopRange &&
        typeof proj.rangeInSec === 'number' &&
        typeof proj.rangeOutSec === 'number' &&
        proj.rangeOutSec > proj.rangeInSec + 0.2;
      const loopActive = Boolean(activeCue && loopCue) || hasSceneRange;
      const cueStart = activeCue && loopCue ? activeCue.startSec : hasSceneRange ? proj.rangeInSec! : 0;
      const cueEnd =
        activeCue && loopCue
          ? activeCue.startSec + getCueEffectiveDuration(activeCue)
          : hasSceneRange
          ? proj.rangeOutSec!
          : total;

      // Jeśli kursor jest na samym końcu nagrania — wystartuj od początku.
      // W trybie ADR Loop lub pętli In–Out skocz na początek zakresu.
      let startAt = fromSec;
      if (loopActive && (fromSec < cueStart - 0.05 || fromSec >= cueEnd - 0.08)) {
        startAt = cueStart;
      } else if (fromSec >= total - 0.12) {
        startAt = 0;
      }
      startAt = clamp(startAt, 0, Math.max(0, total - 0.05));
      setPlayheadSec(startAt);
      setIsPlaying(true);

      // FAST PATH (0 ms, 0 MB RAM): when there are no takes, music, SFX or demo audio,
      // skip allocating a ~1.2 GB offline mix buffer on 25-min videos and clock directly off performance.now()
      // while the browser plays the MP4 natively on GPU!
      if (!hasWebAudioContent(proj)) {
        setIsBuffering(false);
        let wallStart = performance.now();
        let posBase = startAt;
        let lastUiCommit = 0;
        nativeVideoClockRef.current = null;
        const fastTick = (nowMs: number) => {
          if (token !== playTokenRef.current) return;
          const r = playbackRateRef.current;
          const nativeClock = nativeVideoClockRef.current;
          // Follow the GPU <video> decoder clock when active so slow 4K frames never cause seek-thrashing
          const pos =
            nativeClock && nowMs - nativeClock.wallMs < 1500
              ? nativeClock.timeSec + ((nowMs - nativeClock.wallMs) / 1000) * r
              : posBase + ((nowMs - wallStart) / 1000) * r;
          if (loopActive && pos >= cueEnd) {
            posBase = cueStart;
            wallStart = nowMs;
            nativeVideoClockRef.current = null;
            playheadRef.current = cueStart;
            setPlayheadSec(cueStart);
            lastUiCommit = nowMs;
            rafRef.current = requestAnimationFrame(fastTick);
            return;
          }
          if (pos >= total) {
            playheadRef.current = 0;
            nativeVideoClockRef.current = null;
            setPlayheadSec(0);
            stopPlayback();
            return;
          }
          playheadRef.current = pos;
          if (nowMs - lastUiCommit >= uiCommitIntervalMsRef.current) {
            lastUiCommit = nowMs;
            setPlayheadSec(pos);
          }
          rafRef.current = requestAnimationFrame(fastTick);
        };
        rafRef.current = requestAnimationFrame(fastTick);
        return;
      }

      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume();
          if (token !== playTokenRef.current) return;
        }

        const cacheKey = `${computeAudioMixSignature(proj)}|${ctx.sampleRate}`;
        let buffer: AudioBuffer;
        let durationSec: number;

        if (mixCacheRef.current && mixCacheRef.current.key === cacheKey) {
          buffer = mixCacheRef.current.buffer;
          durationSec = mixCacheRef.current.durationSec;
          setIsBuffering(false);
        } else {
          setIsBuffering(true);
          const mix = await mixProjectAudio(proj, { kind: 'master' }, ctx.sampleRate);
          if (token !== playTokenRef.current) return;
          mixCacheRef.current = { key: cacheKey, buffer: mix.buffer, durationSec: mix.durationSec };
          buffer = mix.buffer;
          durationSec = mix.durationSec;
          setIsBuffering(false);
          if (mix.warnings && mix.warnings.length > 0) {
            notify(mix.warnings[0], 'warn');
          }
        }

        if (token !== playTokenRef.current) return;

        const safeOffset = clamp(startAt, 0, Math.max(0, buffer.duration - 0.02));
        let lastUiCommit = 0;

        const launchBuffer = (offsetSec: number) => {
          if (token !== playTokenRef.current) return;
          const prev = playSourceRef.current;
          if (prev) {
            prev.onended = null;
            try {
              prev.stop();
            } catch {
              /* ignore */
            }
          }

          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.playbackRate.value = playbackRateRef.current;
          const gain = ctx.createGain();
          gain.gain.value = abOriginalModeRef.current ? 0 : 1;
          abGainNodeRef.current = gain;
          src.connect(gain);
          gain.connect(ctx.destination);

          playStartCtxTimeRef.current = ctx.currentTime;
          playStartPosRef.current = offsetSec;
          playSourceRef.current = src;
          playheadRef.current = offsetSec;
          setPlayheadSec(offsetSec);

          src.onended = () => {
            if (token !== playTokenRef.current || playSourceRef.current !== src) return;
            if (loopActive) {
              launchBuffer(clamp(cueStart, 0, Math.max(0, buffer.duration - 0.02)));
              return;
            }
            playheadRef.current = 0;
            setPlayheadSec(0);
            stopPlayback();
          };

          src.start(0, offsetSec);
        };

        // Throttle React playhead state to ~20 Hz while Web Audio & GPU video run at full 60 fps / 48 kHz
        const tick = (nowMs: number) => {
          if (token !== playTokenRef.current) return;
          const r = playbackRateRef.current;
          const elapsed = (ctx.currentTime - playStartCtxTimeRef.current) * r;
          const pos = playStartPosRef.current + elapsed;
          if (loopActive && pos >= cueEnd) {
            launchBuffer(clamp(cueStart, 0, Math.max(0, buffer.duration - 0.02)));
            lastUiCommit = nowMs;
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          if (pos >= Math.min(durationSec, total)) {
            playheadRef.current = 0;
            setPlayheadSec(0);
            stopPlayback();
            return;
          }
          playheadRef.current = pos;
          if (nowMs - lastUiCommit >= uiCommitIntervalMsRef.current) {
            lastUiCommit = nowMs;
            setPlayheadSec(pos);
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        launchBuffer(safeOffset);
        rafRef.current = requestAnimationFrame(tick);
      } catch (e) {
        if (token !== playTokenRef.current) return;
        stopPlayback();
        notify(e instanceof Error ? e.message : 'Nie udało się uruchomić odtwarzania.', 'warn');
      }
    },
    [loopCue, loopRange, selectedCueId, stopPlayback, stopPreview, notify]
  );

  // Zmiana prędkości odtwarzania w locie — bez skoku czasu!
  useEffect(() => {
    const oldRate = playbackRateRef.current;
    playbackRateRef.current = playbackRate;
    const src = playSourceRef.current;
    if (!src) return;
    try {
      const ctx = getAudioContext();
      const now = ctx.currentTime;
      const curPos = playStartPosRef.current + (now - playStartCtxTimeRef.current) * oldRate;
      playStartPosRef.current = curPos;
      playStartCtxTimeRef.current = now;
      src.playbackRate.setValueAtTime(playbackRate, now);
    } catch {
      /* ignore */
    }
  }, [playbackRate]);

  // Zmiana wyciszenia/solo/głośności w trakcie odtwarzania natychmiast odświeża miks (z cache'u zdekodowanych plików!)
  const mixerSig = useMemo(
    () =>
      [
        project.originalAudio.muted ? 1 : 0,
        project.originalAudio.solo ? 1 : 0,
        project.originalAudio.volume,
        project.originalAudio.vocalCut ? 1 : 0,
        project.music.id,
        project.music.muted ? 1 : 0,
        project.music.solo ? 1 : 0,
        project.music.volume,
        project.masterGain,
        project.characters.map((c) => `${c.id}:${c.muted ? 1 : 0}:${c.solo ? 1 : 0}:${c.volume}`).join(','),
      ].join('|'),
    [
      project.originalAudio.muted,
      project.originalAudio.solo,
      project.originalAudio.volume,
      project.originalAudio.vocalCut,
      project.music.id,
      project.music.muted,
      project.music.solo,
      project.music.volume,
      project.masterGain,
      project.characters,
    ]
  );
  const prevMixerSigRef = useRef(mixerSig);
  useEffect(() => {
    if (prevMixerSigRef.current === mixerSig) return;
    prevMixerSigRef.current = mixerSig;
    if (isPlaying) {
      if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = window.setTimeout(() => {
        scrubTimerRef.current = null;
        startPlaybackFrom(playheadRef.current);
      }, 90);
    }
  }, [mixerSig, isPlaying, startPlaybackFrom]);

  // Czyszczenie timerów / źródeł audio przy odmontowaniu komponentu
  useEffect(() => {
    return () => {
      stopPlayback();
      stopPreview();
    };
  }, [stopPlayback, stopPreview]);

  const togglePlay = useCallback(() => {
    if (isPlaying || isBuffering) {
      stopPlayback();
    } else {
      startPlaybackFrom(playheadRef.current);
    }
  }, [isPlaying, isBuffering, startPlaybackFrom, stopPlayback]);

  // Scrub — natychmiast przesuwa głowicę i klatkę wideo, a audio przeładowuje z lekkim debounce
  const handleScrub = useCallback(
    (timeSec: number) => {
      const t = clamp(timeSec, 0, totalDurationSec);
      setPlayheadSec(t);
      if (isPlaying) {
        if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
        const prev = playSourceRef.current;
        if (prev) {
          prev.onended = null;
          try {
            prev.stop();
          } catch {
            /* ignore */
          }
          playSourceRef.current = null;
        }
        scrubTimerRef.current = window.setTimeout(() => {
          scrubTimerRef.current = null;
          startPlaybackFrom(t);
        }, 45);
      }
    },
    [isPlaying, startPlaybackFrom, totalDurationSec]
  );

  // Cue Navigation
  const sortedCues = useMemo(() => [...project.cues].sort((a, b) => a.startSec - b.startSec), [project.cues]);

  const jumpCue = useCallback(
    (dir: -1 | 1) => {
      if (sortedCues.length === 0) return;
      const curIdx = sortedCues.findIndex((c) => c.id === selectedCueId);
      const nextIdx =
        curIdx === -1 ? 0 : clamp(curIdx + dir, 0, sortedCues.length - 1);
      const target = sortedCues[nextIdx];
      setSelectedCueId(target.id);
      setSelectedSfxId(null);
      handleScrub(target.startSec);
    },
    [sortedCues, selectedCueId, handleScrub]
  );

  const jumpNextUnrecorded = useCallback(
    (charId?: string) => {
      const pool = sortedCues.filter((c) => !c.locked && c.takes.length === 0 && (!charId || c.characterId === charId));
      if (pool.length === 0) {
        notify('Wszystkie kwestie mają już nagrany dubel!', 'ok');
        return;
      }
      setView('studio');
      setSelectedCueId(pool[0].id);
      handleScrub(pool[0].startSec);
      notify(`Skoczono do nienagranej kwestii: „${pool[0].text.slice(0, 42)}…”`, 'info');
    },
    [sortedCues, handleScrub, notify]
  );

  // Append Take helper
  const attachTakeToCue = useCallback(
    async (
      cueId: string,
      blob: Blob,
      source: 'mic' | 'upload' | 'continuous' | 'scratchpad',
      customLabel?: string,
      autoTrim = false
    ) => {
      const decoded = await decodeBlobToAudioBuffer(blob);
      const audioId = uid('take-aud');
      await saveMediaBlob(audioId, blob);

      let trimStart = 0;
      let trimEnd = 0;
      if (autoTrim) {
        const b = detectSpeechBounds(decoded);
        trimStart = b.trimStart;
        trimEnd = b.trimEnd;
      }

      const waveform = computeWaveformBars(decoded, 64);
      let peak = 0;
      const ch = decoded.getChannelData(0);
      for (let i = 0; i < ch.length; i += 4) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
      const peakDb = peak > 1e-5 ? 20 * Math.log10(peak) : -60;
      const resolvedLabel = customLabel || undefined;

      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const takeId = uid('take');
          const take = {
            id: takeId,
            label: resolvedLabel || `Dubel ${c.takes.length + 1}`,
            audioId,
            durationSec: Number(decoded.duration.toFixed(3)),
            waveform,
            createdAt: Date.now(),
            source,
            peakDb: Number(peakDb.toFixed(1)),
          };
          return {
            ...c,
            takes: [...c.takes, take],
            activeTakeId: takeId,
            trimStart,
            trimEnd,
          };
        }),
      }));
      clearVoiceCache();
      void uploadAndBroadcastAudio(audioId, blob, 'take', resolvedLabel || 'Nowy dubel', decoded.duration);
    },
    [commitProject, uploadAndBroadcastAudio]
  );

  // Record Toggle (with optional ADR 3-2-1 count-in beeps & pre-roll)
  const toggleRecordForCue = useCallback(
    async (cueId?: string) => {
      // Cancel pending count-in if user presses Record again while counting down
      if (isCountingDown()) {
        cancelCountIn();
        notify('Anulowano odliczanie ADR.', 'info');
        return;
      }

      if (isRecording) {
        const session = activeMicRef.current;
        const targetId = recCueIdRef.current;
        if (recTimerRef.current) window.clearInterval(recTimerRef.current);
        setIsRecording(false);
        setMicLevel(0);
        activeMicRef.current = null;
        recCueIdRef.current = null;
        if (!session || !targetId) return;
        try {
          const blob = await session.stop();
          const autoTrim = (() => {
            try {
              return localStorage.getItem(AUTO_TRIM_KEY) !== '0';
            } catch {
              return true;
            }
          })();
          await attachTakeToCue(targetId, blob, 'mic', undefined, autoTrim);
          notify('Zapisano nowy dubel i dopasowano ciszę!', 'ok');
        } catch (e) {
          notify(e instanceof Error ? e.message : 'Błąd zapisu nagrania.', 'warn');
        }
        return;
      }

      const id = cueId ?? selectedCueId ?? projectRef.current.cues[0]?.id;
      if (!id) {
        notify('Najpierw dodaj kwestię na oś czasu.', 'warn');
        return;
      }
      const cue = projectRef.current.cues.find((c) => c.id === id);
      if (!cue || cue.locked) {
        notify('Ta kwestia jest zablokowana.', 'warn');
        return;
      }

      stopPlayback();
      setSelectedCueId(id);
      setPlayheadSec(cue.startSec);

      const beginCapture = async () => {
        try {
          const session = await startMicSession((lv) => setMicLevel(lv));
          activeMicRef.current = session;
          recCueIdRef.current = id;
          setIsRecording(true);
          setRecSec(0);
          const t0 = performance.now();
          recTimerRef.current = window.setInterval(() => {
            setRecSec((performance.now() - t0) / 1000);
          }, 80);
        } catch (e) {
          notify(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.', 'warn');
        }
      };

      if (adrCountInEnabled) {
        // Optional subtle pre-roll of original audio before cue entry
        if (projectRef.current.originalAudio.audioId && cue.startSec > 0.3) {
          const preStart = Math.max(0, cue.startSec - 1.6);
          void handlePlayOriginalWindow(preStart, cue.startSec);
        }
        startCountIn(() => {
          void beginCapture();
        });
        return;
      }

      await beginCapture();
    },
    [
      isRecording,
      selectedCueId,
      adrCountInEnabled,
      isCountingDown,
      cancelCountIn,
      startCountIn,
      stopPlayback,
      attachTakeToCue,
      handlePlayOriginalWindow,
      notify,
    ]
  );

  // Cue CRUD (stamps updatedAt on modified entities for conflict-free collaborative merge)
  const updateCue = useCallback(
    (cueId: string, patch: Partial<DubCue>) => {
      const now = Date.now();
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, ...patch, updatedAt: now } : c)),
      }));
    },
    [commitProject]
  );

  const updateCueFx = useCallback(
    (cueId: string, patch: Partial<VoiceEffectSettings>) => {
      const now = Date.now();
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId ? { ...c, voiceEffects: { ...c.voiceEffects, ...patch }, updatedAt: now } : c
        ),
      }));
      clearVoiceCache();
    },
    [commitProject]
  );

  const addCueAt = useCallback(
    (atSec?: number, preferredCharId?: string) => {
      const start = Number((atSec ?? playheadSec).toFixed(2));
      const existingChar =
        (preferredCharId
          ? projectRef.current.characters.find((c) => c.id === preferredCharId)
          : undefined) ?? projectRef.current.characters[0];
      const char: DubCharacter = existingChar ?? {
        id: uid('char'),
        name: 'Narrator',
        role: 'Głos główny',
        color: CHAR_PALETTE[0],
        avatarEmoji: '🎙️',
        defaultVoicePreset: 'clean',
        demoPitchHz: 165,
        muted: false,
        solo: false,
        volume: 1,
        pan: 0,
        armed: true,
      };
      const newCue: DubCue = {
        id: uid('cue'),
        characterId: char.id,
        text: 'Nowa kwestia dubbingowa…',
        startSec: start,
        durationSec: 2.5,
        pauseAfterSec: 0.25,
        emotion: 'neutral',
        takes: [],
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0.03,
        fadeOutSec: 0.05,
        clipGain: 1,
        voiceEffects: cloneVoicePreset(char.defaultVoicePreset),
      };
      commitProject((prev) => ({
        ...prev,
        characters: existingChar ? prev.characters : [...prev.characters, char],
        cues: [...prev.cues, newCue],
      }));
      setSelectedCueId(newCue.id);
      setInspectorTab('cue');
    },
    [playheadSec, commitProject]
  );

  const duplicateCue = useCallback(
    (cueId: string) => {
      const orig = projectRef.current.cues.find((c) => c.id === cueId);
      if (!orig) return;
      const copy: DubCue = {
        ...orig,
        id: uid('cue'),
        startSec: Number((orig.startSec + getCueEffectiveDuration(orig) + 0.25).toFixed(2)),
        takes: [],
        activeTakeId: undefined,
        locked: false,
        voiceEffects: { ...orig.voiceEffects },
      };
      commitProject((prev) => ({ ...prev, cues: [...prev.cues, copy] }));
      setSelectedCueId(copy.id);
      notify('Zduplikowano kwestię.', 'ok');
    },
    [commitProject, notify]
  );

  const copyCue = useCallback(
    (cueId: string) => {
      const orig = projectRef.current.cues.find((c) => c.id === cueId);
      if (!orig) return;
      setClipboardCue(cloneCueForClipboard(orig));
      notify(`Skopiowano kwestię „${orig.text.slice(0, 28)}”. Wklej przez Ctrl+V.`, 'info');
    },
    [notify]
  );

  const pasteCueAt = useCallback(
    (atSec: number, preferredCharId?: string) => {
      if (!clipboardCue) return;
      const charIds = projectRef.current.characters.map((c) => c.id);
      const pasted = instantiatePastedCue(clipboardCue, {
        id: uid('cue'),
        targetSec: atSec,
        characterId: preferredCharId,
        availableCharacterIds: charIds,
      });
      commitProject((prev) => ({
        ...prev,
        cues: [...prev.cues, pasted],
        durationSec: Math.max(prev.durationSec, Math.ceil(pasted.startSec + pasted.durationSec + 2)),
      }));
      setSelectedCueId(pasted.id);
      notify(`Wklejono kwestię na ${pasted.startSec.toFixed(1)} s.`, 'ok');
    },
    [clipboardCue, commitProject, notify]
  );

  const deleteCue = useCallback(
    (cueId: string) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.filter((c) => c.id !== cueId),
        deletedCueIds: [...(prev.deletedCueIds ?? []), cueId].slice(-200),
      }));
      if (selectedCueId === cueId) setSelectedCueId(null);
      notify('Usunięto kwestię.', 'info');
    },
    [commitProject, selectedCueId, notify]
  );

  const rippleDeleteCueById = useCallback(
    (cueId: string) => {
      const res = rippleDeleteCue(projectRef.current.cues, cueId);
      if (!res.removed) return;
      commitProject((prev) => {
        const out = rippleDeleteCue(prev.cues, cueId);
        return {
          ...prev,
          cues: out.cues,
          deletedCueIds: [...(prev.deletedCueIds ?? []), cueId].slice(-200),
        };
      });
      if (selectedCueId === cueId) setSelectedCueId(null);
      notify(
        res.shiftedCount > 0
          ? `Usunięto kwestię i dosunięto ${res.shiftedCount} kolejnych (Ripple).`
          : 'Usunięto kwestię.',
        'info'
      );
    },
    [commitProject, selectedCueId, notify]
  );

  const splitCueAtPlayhead = useCallback(() => {
    const cue = findCueToSplit(projectRef.current.cues, selectedCueId, playheadSec, 0.2);
    if (!cue || cue.locked) {
      notify('Ustaw kursor wewnątrz odblokowanej kwestii, aby ją podzielić.', 'warn');
      return;
    }
    const splitRel = playheadSec - cue.startSec;
    const words = cue.text.trim().split(/\s+/);
    const ratio = splitRel / getCueEffectiveDuration(cue);
    const cutWord = clamp(Math.round(words.length * ratio), 1, Math.max(1, words.length - 1));
    const leftText = words.slice(0, cutWord).join(' ') || cue.text;
    const rightText = words.slice(cutWord).join(' ') || '…';

    const left: DubCue = { ...cue, text: leftText, durationSec: Number(splitRel.toFixed(2)), trimEnd: cue.takes.length ? cue.trimStart + splitRel : 0 };
    const right: DubCue = {
      ...cue,
      id: uid('cue'),
      text: rightText,
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: Number((getCueEffectiveDuration(cue) - splitRel).toFixed(2)),
      trimStart: cue.takes.length ? cue.trimStart + splitRel : 0,
      voiceEffects: { ...cue.voiceEffects },
    };

    commitProject((prev) => ({
      ...prev,
      cues: prev.cues.flatMap((c) => (c.id === cue.id ? [left, right] : [c])),
    }));
    setSelectedCueId(right.id);
    notify('Podzielono kwestię na kursorze (Split).', 'ok');
  }, [playheadSec, selectedCueId, commitProject, notify]);

  const splitCueAtTime = useCallback(
    (cueId: string, timeSec: number) => {
      const cue = projectRef.current.cues.find((c) => c.id === cueId);
      if (!cue || cue.locked) return;
      const dur = getCueEffectiveDuration(cue);
      if (timeSec <= cue.startSec + 0.2 || timeSec >= cue.startSec + dur - 0.2) {
        notify('Kliknij nieco dalej od krawędzi kwestii, aby ją przeciąć.', 'warn');
        return;
      }
      const splitRel = timeSec - cue.startSec;
      const words = cue.text.trim().split(/\s+/);
      const ratio = splitRel / dur;
      const cutWord = clamp(Math.round(words.length * ratio), 1, Math.max(1, words.length - 1));
      const leftText = words.slice(0, cutWord).join(' ') || cue.text;
      const rightText = words.slice(cutWord).join(' ') || '…';

      const left: DubCue = {
        ...cue,
        text: leftText,
        durationSec: Number(splitRel.toFixed(2)),
        trimEnd: cue.takes.length ? cue.trimStart + splitRel : 0,
      };
      const right: DubCue = {
        ...cue,
        id: uid('cue'),
        text: rightText,
        startSec: Number(timeSec.toFixed(2)),
        durationSec: Number((dur - splitRel).toFixed(2)),
        trimStart: cue.takes.length ? cue.trimStart + splitRel : 0,
        voiceEffects: { ...cue.voiceEffects },
      };

      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.flatMap((c) => (c.id === cue.id ? [left, right] : [c])),
      }));
      setSelectedCueId(right.id);
      notify(`Przecięto kwestię na ${timeSec.toFixed(1)} s.`, 'ok');
    },
    [commitProject, notify]
  );

  const setRangeIn = useCallback(
    (t: number) => {
      const clean = Number(Math.max(0, t).toFixed(2));
      commitProject((p) => ({
        ...p,
        rangeInSec: clean,
        rangeOutSec:
          typeof p.rangeOutSec === 'number' && p.rangeOutSec <= clean + 0.3
            ? undefined
            : p.rangeOutSec,
      }));
      notify(`Ustawiono początek zakresu (In): ${clean.toFixed(1)} s.`, 'info');
    },
    [commitProject, notify]
  );

  const setRangeOut = useCallback(
    (t: number) => {
      const clean = Number(Math.max(0.4, t).toFixed(2));
      commitProject((p) => ({
        ...p,
        rangeOutSec: clean,
        rangeInSec:
          typeof p.rangeInSec === 'number' && p.rangeInSec >= clean - 0.3
            ? 0
            : p.rangeInSec,
      }));
      notify(`Ustawiono koniec zakresu (Out): ${clean.toFixed(1)} s.`, 'info');
    },
    [commitProject, notify]
  );

  const trimCue = useCallback(
    (cueId: string, edge: 'left' | 'right', deltaSec: number) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId || c.locked) return c;
          if (edge === 'left') {
            const newStart = Math.max(0, Number((c.startSec + deltaSec).toFixed(2)));
            const realDelta = newStart - c.startSec;
            return {
              ...c,
              startSec: newStart,
              durationSec: Math.max(0.3, Number((c.durationSec - realDelta).toFixed(2))),
              trimStart: c.takes.length ? Math.max(0, Number((c.trimStart + realDelta).toFixed(2))) : c.trimStart,
            };
          }
          return {
            ...c,
            durationSec: Math.max(0.3, Number((c.durationSec + deltaSec).toFixed(2))),
          };
        }),
      }), false);
    },
    [commitProject]
  );

  // Preview single cue with DSP
  const previewCue = useCallback(
    async (cueId: string) => {
      const proj = projectRef.current;
      const cue = proj.cues.find((c) => c.id === cueId);
      if (!cue) return;
      const ch = proj.characters.find((x) => x.id === cue.characterId);
      stopPreview();
      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await resolveCueAudio(cue, ch, proj.demoAudioEnabled, ctx.sampleRate);
        if (!buf) {
          notify('Ta kwestia nie ma jeszcze nagrania (włącz podgląd demo lub nagraj mikrofonem).', 'info');
          return;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        previewSourceRef.current = src;
        src.start();
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Błąd odsłuchu kwestii.', 'warn');
      }
    },
    [stopPreview, notify]
  );

  // Auto-trim active take on cue
  const autoTrimCue = useCallback(
    async (cueId: string) => {
      const cue = projectRef.current.cues.find((c) => c.id === cueId);
      const take = cue?.takes.find((t) => t.id === cue.activeTakeId) ?? cue?.takes[cue.takes.length - 1];
      if (!cue || !take) return;
      const blob = await loadMediaBlob(take.audioId);
      if (!blob) return;
      const buf = await decodeBlobToAudioBuffer(blob);
      const bounds = detectSpeechBounds(buf);
      updateCue(cueId, {
        trimStart: bounds.trimStart,
        trimEnd: bounds.trimEnd,
      });
      notify(
        bounds.savedSec > 0
          ? `Przycięto ciszę (−${bounds.savedSec.toFixed(2)}s)`
          : 'Nagranie nie zawiera zbędnej ciszy na brzegach.',
        'ok'
      );
    },
    [updateCue, notify]
  );

  // Import Video or Audio file
  // Auto-load named Paws of Purity Pilot cast + SRT-synced Polish script once when user has the Pilot MP4 with bare "Postać 1",
  // OR safely upgrade an older approximate pre-SRT Pilot project (only when it has zero recorded takes).
  useEffect(() => {
    const shouldLoad = shouldAutoLoadPawsPilot(project);
    const shouldUpgrade = !shouldLoad && shouldAutoUpgradePawsPilotTiming(project);
    if (!shouldLoad && !shouldUpgrade) return;
    const key = shouldUpgrade ? `${project.id}:srt-593-v2` : project.id;
    if (autoLoadedPilotIdsRef.current.has(key)) return;
    autoLoadedPilotIdsRef.current.add(key);
    const nextProj = applyPawsOfPurityPilotScript(project);
    commitProject(() => nextProj);
    setSelectedCueId(nextProj.cues[0]?.id ?? null);
    setSelectedCueIds(nextProj.cues[0] ? [nextProj.cues[0].id] : []);
    notify(
      shouldUpgrade
        ? `Zsynchronizowano „Paws of Purity — Pilot” z oryginalnym SRT YouTube (${nextProj.cues.length} kwestii PL + oryginał EN, 8 rozdziałów)!`
        : `Automatycznie rozpoznano „Paws of Purity — Pilot” — załadowano ${nextProj.characters.length} nazwanych ról i ${nextProj.cues.length} kwestii PL (sync SRT + oryginał EN)!`,
      'ok'
    );
  }, [project, commitProject, notify]);

  const handleImportVideo = useCallback(
    async (file: File) => {
      try {
        const isAudioOnly =
          file.type.startsWith('audio/') ||
          (/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(file.name) && !file.type.startsWith('video/'));

        if (isAudioOnly) {
          notify(`Wczytuję plik audio: ${file.name}…`, 'info');
          const id = uid('aud-src');
          await saveMediaBlob(id, file);
          const decoded = await decodeBlobToAudioBuffer(file);
          const origWaveform = computeWaveformBars(decoded, 160);
          commitProject((prev) => ({
            ...prev,
            durationSec: Math.max(prev.durationSec, decoded.duration),
            video: {
              ...prev.video,
              fileName: file.name,
              durationSec: decoded.duration,
              hasAudioTrack: true,
            },
            originalAudio: {
              ...prev.originalAudio,
              audioId: id,
              waveform: origWaveform,
              durationSec: decoded.duration,
            },
          }));
          clearVoiceCache();
          setAutoDubFile(file);
          setAutoDubScan({
            container: 'unknown',
            tracks: [],
            selectedTrackId: null,
            cues: [],
            note: 'Wczytano plik audio — możesz wygenerować napisy z głosów postaci i przetłumaczyć je na polski.',
          });
          setAutoDubOpen(true);
          notify(`Załadowano audio ${file.name} (${decoded.duration.toFixed(1)}s).`, 'ok');
          return;
        }

        notify('Wczytuję plik wideo, generuję miniatury i sprawdzam napisy…', 'info');
        const id = uid('vid');
        await saveMediaBlob(id, file);
        const meta = await extractVideoMetadataAndThumbnails(file);

        const hadYoutube = Boolean(projectRef.current.video.youtubeId);
        let origWaveform: number[] | undefined;
        let hasAudio = false;
        let audioFallback = false;
        const isLargeVideo = file.size > 120 * 1024 * 1024;
        if (isLargeVideo) {
          // Duże pliki MP4 (np. 25-min odcinek) odtwarzamy płynnie z natywnym dźwiękiem <video> bez blokowania RAM.
          audioFallback = true;
        } else {
          try {
            const decoded = await decodeBlobToAudioBuffer(file);
            origWaveform = computeWaveformBars(decoded, 160);
            hasAudio = decoded.numberOfChannels > 0 && decoded.duration > 0.1;
          } catch {
            // Nietypowy kodek audio / duży plik: użyjemy natywnego dźwięku elementu <video> w StageMonitor
            audioFallback = true;
          }
        }

        stopPlayback();
        mixCacheRef.current = null;
        if (projectRef.current.video.videoId) evictDecodedMedia(projectRef.current.video.videoId);

        commitProject((prev) => ({
          ...prev,
          aspectRatio: meta.height > meta.width ? '9:16' : '16:9',
          durationSec: Math.max(prev.cues.reduce((m, c) => Math.max(m, c.startSec + getCueEffectiveDuration(c)), 0), meta.durationSec),
          video: {
            videoId: id,
            fileName: file.name,
            durationSec: meta.durationSec,
            width: meta.width,
            height: meta.height,
            thumbnails: meta.thumbnails,
            hasAudioTrack: hasAudio || audioFallback,
            fitMode: 'contain',
          },
          originalAudio: {
            ...prev.originalAudio,
            audioId: hasAudio ? id : undefined,
            waveform: hasAudio ? origWaveform : undefined,
            durationSec: meta.durationSec,
          },
        }));
        clearVoiceCache();
        setAutoDubFile(file);
        notify(
          hadYoutube
            ? `Podmieniono YouTube na ${file.name} (${meta.width}×${meta.height}, ${meta.durationSec.toFixed(1)}s).`
            : audioFallback
            ? `Załadowano ${file.name} (${meta.durationSec.toFixed(1)}s). Audio działa natywnie z MP4.`
            : `Załadowano ${file.name} (${meta.width}×${meta.height}, ${meta.durationSec.toFixed(1)}s).`,
          'ok'
        );

        // W tle skanujemy osadzone napisy — bez zasłaniania filmu modalem! (Kliknij „Napisy (+N)” gdy chcesz tłumaczyć.)
        if (!isLargeVideo || file.size <= 350 * 1024 * 1024) {
          detectEmbeddedSubtitles(file, file.name)
            .then((scanResult) => {
              setAutoDubScan(scanResult);
              if (scanResult && scanResult.cues.length > 0) {
                notify(`Wykryto ${scanResult.cues.length} napisów w MP4 — kliknij „Napisy (+${scanResult.cues.length})” na pasku wideo.`, 'info');
              }
            })
            .catch(() => {});
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się wczytać pliku wideo.', 'warn');
      }
    },
    [commitProject, notify, stopPlayback]
  );

  const handleRemoveVideo = useCallback(async () => {
    stopPlayback();
    mixCacheRef.current = null;
    const oldId = projectRef.current.video.videoId;
    const oldAudId = projectRef.current.originalAudio.audioId;
    commitProject((prev) => ({
      ...prev,
      video: {},
      originalAudio: { ...prev.originalAudio, audioId: undefined, waveform: undefined, durationSec: undefined },
    }));
    clearVoiceCache();
    if (oldId) {
      evictDecodedMedia(oldId);
      await deleteMediaBlob(oldId).catch(() => {});
    }
    if (oldAudId && oldAudId !== oldId) {
      evictDecodedMedia(oldAudId);
      await deleteMediaBlob(oldAudId).catch(() => {});
    }
    setAutoDubFile(null);
    setAutoDubScan(null);
    notify('Usunięto wideo z projektu.', 'info');
  }, [commitProject, notify, stopPlayback]);

  // Measure BS.1770 LUFS loudness
  const handleMeasureLoudness = useCallback(async () => {
    setMeasuringLoudness(true);
    try {
      const mix = await mixProjectAudio(projectRef.current, { kind: 'master' });
      setLoudnessReading({ lufs: mix.loudness.after, peakDb: mix.peakDb });
      notify(`Pomiar głośności: ${mix.loudness.after.toFixed(1)} LUFS (peak ${mix.peakDb.toFixed(1)} dBFS).`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Błąd pomiaru LUFS.', 'warn');
    } finally {
      setMeasuringLoudness(false);
    }
  }, [notify]);

  // Add built-in or custom SFX
  const handleAddBuiltinSfx = useCallback(
    (builtinId: BuiltinSfxId, label: string) => {
      const buf = synthesizeSfx(builtinId);
      const clip: SfxClip = {
        id: uid('sfx'),
        label,
        startSec: Number(playheadSec.toFixed(2)),
        durationSec: Number(buf.duration.toFixed(2)),
        volume: 0.9,
        sourceType: 'builtin',
        builtinId,
        waveform: computeWaveformBars(buf, 48),
      };
      commitProject((prev) => ({ ...prev, sfxClips: [...prev.sfxClips, clip] }));
      setSelectedSfxId(clip.id);
      notify(`Dodano SFX „${label}” w ${playheadSec.toFixed(1)}s.`, 'ok');
    },
    [playheadSec, commitProject, notify]
  );

  const handlePreviewSfx = useCallback((builtinId: BuiltinSfxId) => {
    try {
      const ctx = getAudioContext();
      const buf = synthesizeSfx(builtinId, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch {
      /* ignore */
    }
  }, []);

  const handleUploadSfx = useCallback(
    async (file: File) => {
      try {
        const audioId = uid('sfx-aud');
        await saveMediaBlob(audioId, file);
        const decoded = await decodeBlobToAudioBuffer(file);
        const label = file.name.replace(/\.[^.]+$/, '');
        const clip: SfxClip = {
          id: uid('sfx'),
          label,
          startSec: Number(playheadSec.toFixed(2)),
          durationSec: Number(decoded.duration.toFixed(2)),
          volume: 0.9,
          sourceType: 'custom',
          audioId,
          waveform: computeWaveformBars(decoded, 48),
        };
        commitProject((prev) => ({ ...prev, sfxClips: [...prev.sfxClips, clip] }));
        setSelectedSfxId(clip.id);
        notify(`Dodano własny SFX „${clip.label}”.`, 'ok');
        void uploadAndBroadcastAudio(audioId, file, 'sfx', label, decoded.duration);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się wczytać pliku SFX.', 'warn');
      }
    },
    [playheadSec, commitProject, notify, uploadAndBroadcastAudio]
  );

  const handleUploadMusic = useCallback(
    async (file: File) => {
      try {
        const audioId = uid('bgm');
        await saveMediaBlob(audioId, file);
        commitProject((prev) => ({
          ...prev,
          music: { ...prev.music, id: 'custom', customAudioId: audioId, customFileName: file.name, muted: false },
        }));
        clearVoiceCache();
        notify(`Załadowano podkład muzyczny: ${file.name}`, 'ok');
        void uploadAndBroadcastAudio(audioId, file, 'music', file.name);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Błąd ładowania muzyki.', 'warn');
      }
    },
    [commitProject, notify, uploadAndBroadcastAudio]
  );

  // Import transcript (SRT/VTT/TXT)
  const handleImportTranscript = useCallback(
    (imported: TranscriptCue[], mode: 'replace' | 'append') => {
      const charMapByName = new Map(projectRef.current.characters.map((c) => [c.name.toLowerCase(), c]));
      const chars = [...projectRef.current.characters];
      const baseTime =
        mode === 'append'
          ? Math.max(0, ...projectRef.current.cues.map((c) => c.startSec + getCueEffectiveDuration(c) + 0.35))
          : 0;

      const newCues: DubCue[] = imported.map((it) => {
        let ch: DubCharacter | undefined;
        if (it.speaker) {
          ch = charMapByName.get(it.speaker.toLowerCase());
          if (!ch) {
            ch = {
              id: uid('char'),
              name: it.speaker,
              role: 'Postać z importu',
              color: CHAR_PALETTE[chars.length % CHAR_PALETTE.length],
              avatarEmoji: '🎙️',
              defaultVoicePreset: 'clean',
              demoPitchHz: 140 + (chars.length % 5) * 35,
              muted: false,
              solo: false,
              volume: 1,
              pan: 0,
              armed: false,
            };
            chars.push(ch);
            charMapByName.set(ch.name.toLowerCase(), ch);
          }
        }
        if (!ch && chars.length === 0) {
          ch = {
            id: uid('char'),
            name: 'Narrator',
            role: 'Głos główny',
            color: CHAR_PALETTE[0],
            avatarEmoji: '🎙️',
            defaultVoicePreset: 'clean',
            demoPitchHz: 165,
            muted: false,
            solo: false,
            volume: 1,
            pan: 0,
            armed: true,
          };
          chars.push(ch);
          charMapByName.set(ch.name.toLowerCase(), ch);
        }
        ch = ch ?? chars[0];
        return {
          id: uid('cue'),
          characterId: ch.id,
          text: it.text,
          startSec: Number((it.start + baseTime).toFixed(2)),
          durationSec: Number(Math.max(0.5, it.end - it.start || estimatePolishDuration(it.text)).toFixed(2)),
          pauseAfterSec: 0.2,
          emotion: 'neutral',
          takes: [],
          trimStart: 0,
          trimEnd: 0,
          fadeInSec: 0.03,
          fadeOutSec: 0.05,
          clipGain: 1,
          voiceEffects: cloneVoicePreset(ch.defaultVoicePreset),
        };
      });

      commitProject((prev) => ({
        ...prev,
        characters: chars,
        cues: mode === 'replace' ? newCues : [...prev.cues, ...newCues],
      }));
      if (newCues[0]) setSelectedCueId(newCues[0].id);
      notify(`Zaimportowano ${newCues.length} kwestii (${mode === 'replace' ? 'zastąpiono' : 'dopisano'}).`, 'ok');
    },
    [commitProject, notify]
  );

  // Apply AI / Auto-Subtitle Dubbing cues
  const handleApplyAutoDub = useCallback(
    (payload: AutoDubApplyPayload) => {
      const existingChars = [...projectRef.current.characters];
      const baseTime =
        payload.mode === 'append'
          ? Math.max(0, ...projectRef.current.cues.map((c) => c.startSec + getCueEffectiveDuration(c) + 0.3))
          : 0;

      const spkToCharId = new Map<number, string>();
      const nextChars: DubCharacter[] = payload.mode === 'replace' ? [] : [...existingChars];

      for (const spk of payload.speakers) {
        const matched =
          payload.mode === 'append'
            ? nextChars.find((c) => c.name.toLowerCase() === spk.label.toLowerCase())
            : undefined;
        if (matched) {
          spkToCharId.set(spk.speakerIndex, matched.id);
        } else {
          const ch: DubCharacter = {
            id: uid('char'),
            name: spk.label,
            role: spk.avgPitchHz ? `Głos ~${spk.avgPitchHz} Hz` : 'Rola dubbingowa',
            color: spk.color,
            avatarEmoji: spk.avatarEmoji,
            defaultVoicePreset: spk.recommendedPreset,
            demoPitchHz: spk.avgPitchHz || 165,
            muted: false,
            solo: false,
            volume: 1,
            pan: 0,
            armed: spk.speakerIndex === 0,
          };
          nextChars.push(ch);
          spkToCharId.set(spk.speakerIndex, ch.id);
        }
      }

      if (nextChars.length === 0) {
        const fallback: DubCharacter = {
          id: uid('char'),
          name: 'Narrator',
          role: 'Głos główny',
          color: CHAR_PALETTE[0],
          avatarEmoji: '🎙️',
          defaultVoicePreset: 'clean',
          demoPitchHz: 165,
          muted: false,
          solo: false,
          volume: 1,
          pan: 0,
          armed: true,
        };
        nextChars.push(fallback);
      }

      const newCues: DubCue[] = payload.cues.map((item) => {
        const charId = spkToCharId.get(item.speakerIndex) ?? nextChars[0].id;
        const ch = nextChars.find((c) => c.id === charId) ?? nextChars[0];
        return {
          id: uid('cue'),
          characterId: ch.id,
          text: item.text,
          textAlt: item.textAlt,
          startSec: Number((item.start + baseTime).toFixed(2)),
          durationSec: Number(Math.max(0.45, item.end - item.start).toFixed(2)),
          pauseAfterSec: 0.12,
          emotion: 'neutral',
          voiceNote: item.shortened ? 'Auto-skrócono pod tempo dubbingu' : undefined,
          takes: [],
          trimStart: 0,
          trimEnd: 0,
          fadeInSec: 0.02,
          fadeOutSec: 0.04,
          clipGain: 1,
          voiceEffects: cloneVoicePreset(ch.defaultVoicePreset),
        };
      });

      const lastEnd = newCues.reduce((m, c) => Math.max(m, c.startSec + c.durationSec + 1), 0);
      commitProject((prev) => ({
        ...prev,
        altLanguageCode: payload.sourceLang !== 'pl' ? payload.sourceLang : prev.altLanguageCode,
        durationSec: Math.max(prev.durationSec, prev.video.durationSec ?? 0, lastEnd),
        characters: nextChars,
        cues: payload.mode === 'replace' ? newCues : [...prev.cues, ...newCues],
      }));
      if (newCues[0]) {
        setSelectedCueId(newCues[0].id);
        setPlayheadSec(newCues[0].startSec);
      }
      setView('studio');
      notify(`Dodano ${newCues.length} kwestii (${nextChars.length} ${nextChars.length === 1 ? 'rola' : 'role'}) gotowych pod dubbing!`, 'ok');
    },
    [commitProject, notify]
  );

  // Command Palette Dispatcher
  const handlePaletteCommand = useCallback(
    (cmdId: string) => {
      switch (cmdId) {
        case 'playback.toggle':
          togglePlay();
          break;
        case 'playback.loop':
          setLoopCue((v) => !v);
          break;
        case 'record.toggle':
          toggleRecordForCue();
          break;
        case 'record.teleprompter':
          setTeleprompterOpen(true);
          break;
        case 'record.scratchpad':
          setScratchpadOpen(true);
          break;
        case 'cue.nextUnrecorded':
          jumpNextUnrecorded();
          break;
        case 'cue.add':
          addCueAt();
          break;
        case 'cue.split':
          splitCueAtPlayhead();
          break;
        case 'cue.duplicate':
          if (selectedCueId) duplicateCue(selectedCueId);
          break;
        case 'cue.delete':
          if (selectedCueId) deleteCue(selectedCueId);
          break;
        case 'cue.lock':
          if (selectedCueId) {
            const c = projectRef.current.cues.find((x) => x.id === selectedCueId);
            if (c) updateCue(c.id, { locked: !c.locked });
          }
          break;
        case 'ai.autoDub':
          setAutoDubFile(null);
          setAutoDubScan(null);
          setAutoDubOpen(true);
          break;
        case 'marker.add':
          commitProject((p) => ({
            ...p,
            markers: [
              ...p.markers,
              { id: uid('m'), timeSec: Number(playheadSec.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#f4f4f5' },
            ],
          }));
          break;
        case 'edit.undo':
          handleUndo();
          break;
        case 'edit.redo':
          handleRedo();
          break;
        case 'view.studio':
          setView('studio');
          break;
        case 'view.booth':
          setView('booth');
          break;
        case 'view.script':
          setView('script');
          break;
        case 'view.cast':
          setView('cast');
          break;
        case 'view.casting':
          setView('casting');
          break;
        case 'view.series':
          setView('series');
          break;
        case 'audio.autoMaster':
          handleAutoMasterScene();
          break;
        case 'audio.lufs14':
          commitProject((p) => ({ ...p, targetLufs: -14 }));
          notify('Docelowa głośność ustawiona na -14 LUFS (YouTube).', 'ok');
          break;
        case 'audio.lufs16':
          commitProject((p) => ({ ...p, targetLufs: -16 }));
          notify('Docelowa głośność ustawiona na -16 LUFS (Shorts / TikTok).', 'ok');
          break;
        case 'stage.aspectToggle':
          commitProject((p) => ({ ...p, aspectRatio: p.aspectRatio === '16:9' ? '9:16' : '16:9' }));
          notify('Przełączono proporcje obrazu (16:9 ↔ 9:16).', 'info');
          break;
        case 'stage.safeZones':
          commitProject((p) => ({ ...p, showSafeZones: !p.showSafeZones }));
          break;
        case 'stage.adrStreamer':
          commitProject((p) => ({ ...p, showAdrStreamer: !p.showAdrStreamer }));
          break;
        case 'script.cleanTypography': {
          let cleanedCount = 0;
          commitProject((p) => ({
            ...p,
            cues: p.cues.map((c) => {
              if (c.locked) return c;
              const cleaned = normalizePolishDialogueTypography(c.text);
              if (cleaned && cleaned !== c.text) {
                cleanedCount += 1;
                return { ...c, text: cleaned, updatedAt: Date.now() };
              }
              return c;
            }),
          }));
          notify(
            cleanedCount > 0
              ? `Wyczyszczono spacje/interpunkcję w ${cleanedCount} kwestiach.`
              : 'Scenariusz ma już czystą typografię PL.',
            cleanedCount > 0 ? 'ok' : 'info'
          );
          break;
        }
        case 'script.copyDiscord': {
          const summary = buildProjectDiscordSummary(projectRef.current);
          void navigator.clipboard
            .writeText(summary)
            .then(() => notify('Skopiowano podsumowanie projektu na Discorda!', 'ok'))
            .catch(() => notify('Nie udało się skopiować do schowka.', 'warn'));
          break;
        }
        case 'project.openTrailer': {
          const existing = projects.find(
            (p) => p.id === PAWS_TRAILER_PROJECT_ID || (p.seriesId === 'paws-of-purity' && p.episodeCode === 'TRAILER')
          );
          if (existing) {
            setProject(existing);
            setSelectedCueId(existing.cues[0]?.id ?? null);
            setPlayheadSec(0);
            setView('studio');
            notify(`Otwarto „${existing.title}”.`, 'ok');
          } else {
            const trailerProj: DubbingProject = {
              ...createPawsTrailerProject(),
              id: PAWS_TRAILER_PROJECT_ID,
              updatedAt: Date.now(),
            };
            void saveProject(trailerProj).then(() => {
              setProjects((prev) => [trailerProj, ...prev]);
              setProject(trailerProj);
              setSelectedCueId(null);
              setPlayheadSec(0);
              setView('studio');
              notify(`Utworzono „${trailerProj.title}”.`, 'ok');
            });
          }
          break;
        }
        case 'project.snapshot': {
          const label = `Migawka ${new Date().toLocaleTimeString('pl-PL')}`;
          const snap: ProjectSnapshot = {
            id: uid('snap'),
            projectId: projectRef.current.id,
            label,
            createdAt: Date.now(),
            project: JSON.parse(JSON.stringify(projectRef.current)),
          };
          void saveSnapshot(snap).then(() => notify(`Zapisano migawkę „${label}”.`, 'ok'));
          break;
        }
        case 'collab.open':
          setCollabOpen(true);
          break;
        case 'collab.inbox':
          if (collabSession?.roomId === PRIMARY_ROOM_ID) setInboxOpen(true);
          else notify('Skrzynka zgłoszeń jest dostępna w głównym pokoju Haraka Studio.', 'info');
          break;
        case 'inspector.cue':
          setView('studio');
          setInspectorTab('cue');
          break;
        case 'inspector.fx':
          setView('studio');
          setInspectorTab('fx');
          break;
        case 'inspector.mixer':
          setView('studio');
          setInspectorTab('mixer');
          break;
        case 'inspector.sfx':
          setView('studio');
          setInspectorTab('sfx');
          break;
        case 'project.projects':
          setProjectsOpen(true);
          break;
        case 'project.export':
          setExportOpen(true);
          break;
        case 'project.qa':
          setHelpTab('qa');
          setHelpOpen(true);
          break;
        case 'help.guide':
          openGuide('tour');
          break;
        default:
          break;
      }
    },
    [
      togglePlay,
      toggleRecordForCue,
      jumpNextUnrecorded,
      addCueAt,
      splitCueAtPlayhead,
      selectedCueId,
      duplicateCue,
      deleteCue,
      updateCue,
      commitProject,
      playheadSec,
      handleUndo,
      handleRedo,
      projects,
      collabSession,
      notify,
    ]
  );

  const handleGuideAction = useCallback(
    (target: GuideActionTarget) => {
      if (target.kind === 'view') {
        setView(target.view);
        return;
      }
      if (target.modal === 'projects') setProjectsOpen(true);
      else if (target.modal === 'export') setExportOpen(true);
      else if (target.modal === 'qa') {
        setHelpTab('qa');
        setHelpOpen(true);
      } else if (target.modal === 'teleprompter') setTeleprompterOpen(true);
      else if (target.modal === 'palette') setPaletteOpen(true);
      else if (target.modal === 'trailer') {
        const existing = projects.find(
          (p) => p.id === PAWS_TRAILER_PROJECT_ID || (p.seriesId === 'paws-of-purity' && p.episodeCode === 'TRAILER')
        );
        if (existing) {
          setProject(existing);
          setSelectedCueId(existing.cues[0]?.id ?? null);
          setPlayheadSec(0);
          setView('studio');
          notify(`Otwarto „${existing.title}”.`, 'ok');
        } else {
          const trailerProj: DubbingProject = {
            ...createPawsTrailerProject(),
            id: PAWS_TRAILER_PROJECT_ID,
            updatedAt: Date.now(),
          };
          void saveProject(trailerProj).then(() => {
            setProjects((prev) => [trailerProj, ...prev]);
            setProject(trailerProj);
            setSelectedCueId(null);
            setPlayheadSec(0);
            setView('studio');
            notify(`Utworzono „${trailerProj.title}”.`, 'ok');
          });
        }
      }
    },
    [projects, notify]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setExportOpen(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const label = `Migawka ${new Date().toLocaleTimeString('pl-PL')}`;
        const snap: ProjectSnapshot = {
          id: uid('snap'),
          projectId: projectRef.current.id,
          label,
          createdAt: Date.now(),
          project: JSON.parse(JSON.stringify(projectRef.current)),
        };
        void saveSnapshot(snap).then(() => notify(`Zapisano migawkę „${label}”.`, 'ok'));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && !inInput) {
        e.preventDefault();
        const allIds = projectRef.current.cues.map((c) => c.id);
        setSelectedCueIds(allIds);
        if (allIds[0]) setSelectedCueId(allIds[0]);
        notify(`Zaznaczono wszystkie kwestie (${allIds.length}).`, 'info');
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b' && !inInput) {
        e.preventDefault();
        splitCueAtPlayhead();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && !inInput && selectedCueId && !window.getSelection()?.toString()) {
        e.preventDefault();
        copyCue(selectedCueId);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && !inInput && clipboardCue) {
        e.preventDefault();
        pasteCueAt(playheadSec);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && !inInput && selectedCueId) {
        e.preventDefault();
        duplicateCue(selectedCueId);
        return;
      }
      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        toggleRecordForCue();
      } else if (e.key === 't' || e.key === 'T') {
        setTeleprompterOpen(true);
      } else if (e.key === 'b' || e.key === 'B') {
        setScratchpadOpen(true);
      } else if (e.key === 'l' || e.key === 'L') {
        setLoopCue((v) => !v);
      } else if (e.key === 's' || e.key === 'S') {
        splitCueAtPlayhead();
      } else if (e.key === 'c' || e.key === 'C') {
        setRazorMode((v) => {
          const next = !v;
          notify(next ? 'Tryb Żyletki WŁ. — kliknij kwestię, aby ją przeciąć (C lub Esc wyłącza).' : 'Tryb Żyletki WYŁ.', 'info');
          return next;
        });
      } else if (e.key === 'Escape' && razorMode) {
        setRazorMode(false);
      } else if (e.key === '[') {
        setRangeIn(playheadSec);
      } else if (e.key === ']') {
        setRangeOut(playheadSec);
      } else if (e.key === 'n' && !e.shiftKey) {
        addCueAt();
      } else if (e.key === 'N' && e.shiftKey) {
        jumpNextUnrecorded();
      } else if ((e.key === 'd' || e.key === 'D') && selectedCueId) {
        duplicateCue(selectedCueId);
      } else if (e.key === 'm' || e.key === 'M') {
        commitProject((p) => ({
          ...p,
          markers: [...p.markers, { id: uid('m'), timeSec: Number(playheadSec.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#f4f4f5' }],
        }));
      } else if (e.key === 'ArrowLeft') {
        if (e.shiftKey) handleScrub(playheadSec - 1 / projectRef.current.fps);
        else jumpCue(-1);
      } else if (e.key === 'ArrowRight') {
        if (e.shiftKey) handleScrub(playheadSec + 1 / projectRef.current.fps);
        else jumpCue(1);
      } else if (e.key === 'Home') {
        handleScrub(0);
      } else if (e.key === 'End') {
        handleScrub(totalDurationSec);
      } else if (e.key === '?') {
        setHelpTab('shortcuts');
        setHelpOpen(true);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCueId) {
        e.preventDefault();
        if (e.shiftKey) rippleDeleteCueById(selectedCueId);
        else deleteCue(selectedCueId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    toggleRecordForCue,
    splitCueAtPlayhead,
    addCueAt,
    jumpNextUnrecorded,
    copyCue,
    pasteCueAt,
    clipboardCue,
    duplicateCue,
    deleteCue,
    rippleDeleteCueById,
    razorMode,
    setRangeIn,
    setRangeOut,
    notify,
    selectedCueId,
    playheadSec,
    totalDurationSec,
    handleScrub,
    jumpCue,
    handleUndo,
    handleRedo,
    commitProject,
  ]);

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#090406] text-sm text-[#d4d4d8]">
        Ładowanie Haraka Studio…
      </div>
    );
  }

  if (!collabSession) {
    return (
      <RoomAccessGate
        notice={gateNotice}
        onUnlock={(sess, remoteProj) => void handleCollabConnected(sess, remoteProj, false)}
      />
    );
  }

  if (gateState === 'checking') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#09090b] px-4 text-center text-[#f4f4f5]">
        <img
          src="./haraka-logo.jpg"
          alt="Haraka Studio"
          className="h-14 w-14 rounded-full border border-[#f4f4f5]/25 object-cover shadow-[0_0_24px_rgba(0,0,0,0.55)]"
        />
        <p className="text-sm font-medium text-[#d4d4d8]">Weryfikuję dostęp do Haraka Studio…</p>
      </div>
    );
  }

  if (gateState === 'error') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-[#09090b] px-4 text-center text-[#f4f4f5]">
        <img
          src="./haraka-logo.jpg"
          alt="Haraka Studio"
          className="h-14 w-14 rounded-full border border-[#f4f4f5]/25 object-cover"
        />
        <div className="max-w-sm space-y-1">
          <h1 className="font-display text-lg font-bold text-white">Nie udało się zweryfikować dostępu</h1>
          <p className="text-xs text-[#a1a1aa]">
            Sprawdź połączenie z internetem i spróbuj ponownie połączyć się z pokojem Haraka Studio.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setGateState('checking');
              setGateRetryNonce((n) => n + 1);
            }}
            className="rounded-xl bg-[#f4f4f5] px-4 py-2 text-xs font-bold text-[#09090b] hover:brightness-105"
          >
            Spróbuj ponownie
          </button>
          <button
            type="button"
            onClick={handleLeaveCollab}
            className="rounded-xl border border-[#32323b] bg-[#15090d] px-4 py-2 text-xs font-semibold text-[#d4d4d8] hover:text-white"
          >
            Wpisz kod ponownie
          </button>
        </div>
      </div>
    );
  }

  const shellProps = {
    project,
    view,
    onViewChange: setView,
    theme,
    onToggleTheme: toggleTheme,
    saveStatus,
    collabSession,
    collabStatus,
    collabPeers,
    followDirector,
    canUndo,
    canRedo,
    qaErrorCount,
    qaWarnCount,
    inspectorOpen,
    onToggleInspector: () => setInspectorOpen((v) => !v),
    canInstallPwa,
    onInstallPwa: handleInstallPwa,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onOpenCollab: () => setCollabOpen(true),
    onOpenProjects: () => setProjectsOpen(true),
    onCopyProjectDiscord: async () => {
      const text = buildProjectDiscordSummary(project);
      try {
        await navigator.clipboard.writeText(text);
        notify('Skopiowano status projektu dla Discorda!', 'ok');
      } catch {
        notify('Nie udało się skopiować do schowka.', 'warn');
      }
    },
    onOpenTeleprompter: () => setTeleprompterOpen(true),
    onOpenScratchpad: () => setScratchpadOpen(true),
    onOpenInbox: collabSession?.roomId === PRIMARY_ROOM_ID ? () => setInboxOpen(true) : undefined,
    inboxNewCount,
    onOpenPalette: () => setPaletteOpen(true),
    onOpenHelp: () => {
      setHelpTab('shortcuts');
      setHelpOpen(true);
    },
    onOpenQa: () => {
      setHelpTab('qa');
      setHelpOpen(true);
    },
    onOpenGuide: () => openGuide('tour'),
    onOpenExport: () => setExportOpen(true),
    onRenameProject: (title: string) => commitProject((p) => ({ ...p, title })),
  };

  return (
    <div className="haraka-canvas flex h-screen w-screen gap-2.5 overflow-hidden p-2.5 text-[var(--text-primary)]">
      {/* Floating Left Vertical App Rail (desktop) */}
      <StudioRail {...shellProps} />

      {/* Right Main Column: Floating Top Context Bar + Bento Workspace Islands */}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <StudioTopBar {...shellProps} />

      {/* MAIN WORKBENCH */}
      {view === 'studio' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <input
            ref={quickVideoInputRef}
            type="file"
            accept="video/*,audio/*,.mkv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportVideo(f);
              e.target.value = '';
            }}
          />
          {/* Upper Bento Islands: Floating Cinema Monitor + Floating Inspector */}
          <div
            className={`relative grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-hidden ${
              inspectorOpen ? 'lg:grid-cols-[minmax(0,1fr)_332px]' : 'lg:grid-cols-1'
            }`}
          >
            <div className="studio-island flex min-h-0 flex-col overflow-hidden">
            <StageMonitor
              project={project}
              videoUrl={videoUrl}
              playheadSec={playheadSec}
              totalDurationSec={totalDurationSec}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              isRecording={isRecording}
              recSec={recSec}
              micLevel={micLevel}
              loopCue={loopCue}
              playbackRate={playbackRate}
              selectedCue={selectedCue}
              inspectorOpen={inspectorOpen}
              onToggleInspector={() => setInspectorOpen((v) => !v)}
              adrCountInEnabled={adrCountInEnabled}
              onToggleAdrCountIn={() => setAdrCountInEnabled((v) => !v)}
              adrCountdown={adrCountdown}
              onTogglePlay={togglePlay}
              onStepFrame={(frames) => handleScrub(playheadSec + frames / project.fps)}
              onJumpCue={jumpCue}
              onToggleLoop={() => setLoopCue((v) => !v)}
              onPlaybackRateChange={setPlaybackRate}
              onToggleRecord={() => toggleRecordForCue()}
              onImportVideo={handleImportVideo}
              onRemoveVideo={handleRemoveVideo}
              pendingSubtitleCount={autoDubScan?.cues.length ?? 0}
              onAddCueHere={(at) => addCueAt(at)}
              onSplitCueAtPlayhead={splitCueAtPlayhead}
              onAddMarkerHere={(at) =>
                commitProject((p) => ({
                  ...p,
                  markers: [
                    ...p.markers,
                    { id: uid('m'), timeSec: Number(at.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#f4f4f5' },
                  ],
                }))
              }
              onOpenAutoDub={() => setAutoDubOpen(true)}
              onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
              abOriginalMode={abOriginalMode}
              onToggleAbOriginal={() => {
                setAbOriginalMode((prev) => {
                  const next = !prev;
                  notify(next ? 'A/B: Oryginał YT (dubbing wyciszony)' : 'A/B: Nasz dubbing (YT wyciszony)', 'info');
                  return next;
                });
              }}
              syncedAvatars={syncedCharacterAvatars}
              onAddTappedCue={(cue) => {
                commitProject((p) => ({
                  ...p,
                  cues: [...p.cues, cue].sort((a, b) => a.startSec - b.startSec),
                  durationSec: Math.max(p.durationSec, Math.ceil(cue.startSec + cue.durationSec + 2)),
                }));
                setSelectedCueId(cue.id);
                notify(`Dodano kwestię od ${cue.startSec.toFixed(1)} s — wpisz tekst w Scenariuszu lub Inspektorze.`, 'ok');
              }}
              onToggleOrigMute={() =>
                commitProject((p) => ({
                  ...p,
                  originalAudio: { ...p.originalAudio, muted: !p.originalAudio.muted },
                }))
              }
              isNativePlayback={!hasWebAudioContent(project)}
              onPreviewQualityChange={handlePreviewQualityChange}
              onNativeVideoTime={handleNativeVideoTime}
            />
            </div>

            <button
              type="button"
              onClick={() => setMobileInspectorOpen((v) => !v)}
              className="surface-glass absolute right-3 bottom-3 z-30 rounded-full px-3 py-1.5 text-xs font-semibold text-[#f4f4f5] shadow-lg lg:hidden"
            >
              {mobileInspectorOpen ? 'Ukryj panel' : 'Inspektor / DSP'}
            </button>

            <div
              className={`studio-island haraka-invert-on-light min-h-0 overflow-hidden ${
                inspectorOpen ? 'lg:block' : 'lg:hidden'
              } ${
                mobileInspectorOpen ? 'fixed inset-2 z-40 flex flex-col' : 'hidden'
              }`}
            >
              {mobileInspectorOpen && (
                <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#0c0c0f] px-3 py-2 lg:hidden">
                  <span className="text-xs font-bold text-[#f4f4f5]">Inspektor / DSP</span>
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Zamknij
                  </button>
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-hidden">
              <InspectorPanel
                project={project}
                selectedCue={selectedCue}
                tab={inspectorTab}
                onTabChange={setInspectorTab}
                isRecording={isRecording}
                loudnessReading={loudnessReading}
                measuringLoudness={measuringLoudness}
                onMeasureLoudness={handleMeasureLoudness}
                onUpdateCue={updateCue}
                onUpdateCueFx={updateCueFx}
                onApplyFxToCharacter={(charId, fx) => {
                  commitProject((prev) => ({
                    ...prev,
                    cues: prev.cues.map((c) => (c.characterId === charId ? { ...c, voiceEffects: { ...fx } } : c)),
                  }));
                  clearVoiceCache();
                  notify('Zastosowano preset DSP do wszystkich kwestii tej postaci.', 'ok');
                }}
                onRecordCue={(cueId) => toggleRecordForCue(cueId)}
                onUploadCueAudio={async (cueId, file) => {
                  try {
                    await attachTakeToCue(cueId, file, 'upload', file.name.replace(/\.[^.]+$/, ''), false);
                    notify(`Wgrano audio do kwestii: ${file.name}`, 'ok');
                  } catch (e) {
                    notify(e instanceof Error ? e.message : 'Błąd wgrywania audio.', 'warn');
                  }
                }}
                onAutoTrimCue={autoTrimCue}
                onAutoFitSpeed={handleAutoFitCueSpeed}
                onAutoMasterScene={handleAutoMasterScene}
                onSelectTake={(cueId, takeId) => {
                  updateCue(cueId, { activeTakeId: takeId, trimStart: 0, trimEnd: 0 });
                  clearVoiceCache();
                }}
                onDeleteTake={async (cueId, takeId) => {
                  const cue = projectRef.current.cues.find((c) => c.id === cueId);
                  const take = cue?.takes.find((t) => t.id === takeId);
                  commitProject((prev) => ({
                    ...prev,
                    cues: prev.cues.map((c) => {
                      if (c.id !== cueId) return c;
                      const rest = c.takes.filter((t) => t.id !== takeId);
                      return {
                        ...c,
                        takes: rest,
                        activeTakeId: c.activeTakeId === takeId ? rest[rest.length - 1]?.id : c.activeTakeId,
                      };
                    }),
                  }));
                  if (take) await deleteMediaBlob(take.audioId).catch(() => {});
                  clearVoiceCache();
                }}
                onPreviewCue={previewCue}
                onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
                onUpdateMusic={(patch) => {
                  commitProject((p) => ({ ...p, music: { ...p.music, ...patch } }));
                  clearVoiceCache();
                }}
                onUpdateOrig={(patch) => commitProject((p) => ({ ...p, originalAudio: { ...p.originalAudio, ...patch } }))}
                onUploadMusic={handleUploadMusic}
                onAddBuiltinSfx={handleAddBuiltinSfx}
                onPreviewSfx={handlePreviewSfx}
                onUploadSfx={handleUploadSfx}
                commentAuthor={collabSession?.nickname || loadSavedNickname() || 'Reżyser'}
              />
              </div>
            </div>
          </div>

          {/* Minimalist Gap Resize Handle between Bento Islands */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Zmień wysokość osi czasu"
            title="Przeciągnij, aby zmienić wysokość osi czasu · podwójne kliknięcie = reset"
            onPointerDown={startTimelineResize}
            onDoubleClick={() => setTimelineHeight(224)}
            className="group relative flex h-2.5 shrink-0 cursor-ns-resize items-center justify-center"
          >
            <div className="h-1 w-12 rounded-full bg-white/[0.12] transition group-hover:w-20 group-hover:bg-[#6366f1]" />
          </div>

          {/* Bottom Bento Island: Multi-Track Timeline */}
          <div className="studio-island haraka-invert-on-light shrink-0 overflow-hidden" style={{ height: timelineHeight }}>
            <MultiTrackTimeline
              project={project}
              totalDurationSec={totalDurationSec}
              playheadSec={playheadSec}
              selectedCueId={selectedCueId}
              selectedCueIds={selectedCueIds}
              selectedSfxId={selectedSfxId}
              razorMode={razorMode}
              onToggleRazorMode={() => setRazorMode((v) => !v)}
              onToggleSelectCue={(id, additive) => {
                if (!additive) {
                  setSelectedCueId(id);
                  setSelectedCueIds([id]);
                  return;
                }
                setSelectedCueIds((prev) => {
                  const base = prev.length > 0 ? prev : selectedCueId ? [selectedCueId] : [];
                  return base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
                });
                setSelectedCueId(id);
              }}
              onClearSelection={() => setSelectedCueIds([])}
              onBatchDeleteCues={(ids) => {
                const del = new Set(ids);
                commitProject((p) => ({
                  ...p,
                  cues: p.cues.filter((c) => !del.has(c.id)),
                  deletedCueIds: [...(p.deletedCueIds ?? []), ...ids].slice(-200),
                }));
                setSelectedCueIds([]);
                setSelectedCueId(null);
                notify(`Usunięto ${ids.length} zaznaczonych kwestii.`, 'info');
              }}
              onBatchSetStatus={(ids, status) => {
                const set = new Set(ids);
                commitProject((p) => ({
                  ...p,
                  cues: p.cues.map((c) => (set.has(c.id) ? { ...c, reviewStatus: status } : c)),
                }));
                notify(`Zmieniono status dla ${ids.length} kwestii.`, 'ok');
              }}
              onMoveCueToCharacter={(cueId, characterId, newStartSec) =>
                commitProject((p) => ({
                  ...p,
                  cues: p.cues.map((c) =>
                    c.id === cueId ? { ...c, characterId, startSec: Number(Math.max(0, newStartSec).toFixed(2)) } : c
                  ),
                }))
              }
              onMoveCuesBatch={(ids, deltaSec) =>
                commitProject((p) => ({
                  ...p,
                  cues: moveCuesByDelta(p.cues, ids, deltaSec),
                }))
              }
              onSplitCueAtTime={splitCueAtTime}
              onCompactTrack={(charId) => {
                const res = compactTrackCues(projectRef.current.cues, charId, 0.15);
                if (res.movedCount === 0) {
                  notify('Brak luk do zamknięcia na tej ścieżce.', 'info');
                  return;
                }
                commitProject((p) => ({
                  ...p,
                  cues: compactTrackCues(p.cues, charId, 0.15).cues,
                }));
                notify(`Zamknięto luki — dosunięto ${res.movedCount} kwestii.`, 'ok');
              }}
              onSetRangeIn={setRangeIn}
              onSetRangeOut={setRangeOut}
              onClearRange={() => {
                commitProject((p) => ({ ...p, rangeInSec: undefined, rangeOutSec: undefined }));
                setLoopRange(false);
                notify('Wyczyszczono zakres In–Out.', 'info');
              }}
              loopRange={loopRange}
              onToggleLoopRange={() =>
                setLoopRange((v) => {
                  const next = !v;
                  notify(next ? 'Pętla zakresu In–Out WŁ.' : 'Pętla zakresu In–Out WYŁ.', 'info');
                  return next;
                })
              }
              onBatchMoveToCharacter={(ids, characterId) => {
                const target = projectRef.current.characters.find((c) => c.id === characterId);
                commitProject((p) => ({
                  ...p,
                  cues: moveCuesToCharacter(p.cues, ids, characterId),
                }));
                notify(`Przeniesiono ${ids.length} kwestii na postać „${target?.name ?? '?'}”.`, 'ok');
              }}
              onBatchApplyPreset={(ids, presetId) => {
                const set = new Set(ids);
                const nextFx = cloneVoicePreset(presetId);
                commitProject((p) => ({
                  ...p,
                  cues: p.cues.map((c) =>
                    set.has(c.id) && !c.locked ? { ...c, voiceEffects: { ...nextFx } } : c
                  ),
                }));
                notify(`Zastosowano preset głosu do ${ids.length} kwestii.`, 'ok');
              }}
              onBatchSelectCues={(ids) => {
                setSelectedCueIds(ids);
                if (ids.length > 0) setSelectedCueId(ids[0]);
              }}
              onResolveOverlaps={(charId) => {
                const res = resolveTrackOverlaps(projectRef.current.cues, charId, 0.1);
                if (res.movedCount === 0) {
                  notify('Brak nakładających się kwestii do rozsunięcia.', 'info');
                  return;
                }
                commitProject((p) => ({
                  ...p,
                  cues: resolveTrackOverlaps(p.cues, charId, 0.1).cues,
                }));
                notify(`Rozsunięto ${res.movedCount} kolidujących kwestii.`, 'ok');
              }}
              onScrub={handleScrub}
              onSelectCue={(id) => {
                setSelectedCueId(id);
                setSelectedCueIds([id]);
                setSelectedSfxId(null);
              }}
              onSelectSfx={(id) => setSelectedSfxId(id)}
              onUpdateCue={updateCue}
              onMoveCueCommit={(cueId, newStartSec) => updateCue(cueId, { startSec: Number(Math.max(0, newStartSec).toFixed(2)) })}
              onTrimCue={trimCue}
              onSplitCueAtPlayhead={splitCueAtPlayhead}
              canUndo={canUndo}
              canRedo={canRedo}
              hasClipboardCue={Boolean(clipboardCue)}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onAddCueAtPlayhead={(at, charId) => addCueAt(at ?? playheadSec, charId)}
              onCopyCue={copyCue}
              onPasteCueAt={pasteCueAt}
              onDuplicateCue={duplicateCue}
              onDeleteCue={deleteCue}
              onRippleDeleteCue={rippleDeleteCueById}
              onToggleLockCue={(cueId) => {
                const c = projectRef.current.cues.find((x) => x.id === cueId);
                if (c) updateCue(cueId, { locked: !c.locked });
              }}
              onAddMarkerAtPlayhead={(at) =>
                commitProject((p) => ({
                  ...p,
                  markers: [
                    ...p.markers,
                    { id: uid('m'), timeSec: Number((at ?? playheadSec).toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#f4f4f5' },
                  ],
                }))
              }
              onRenameMarker={(id, label) =>
                commitProject((p) => ({
                  ...p,
                  markers: p.markers.map((m) => (m.id === id ? { ...m, label } : m)),
                }))
              }
              onDeleteMarker={(id) => commitProject((p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) }))}
              onUpdateCharacter={(charId, patch) =>
                commitProject((p) => ({
                  ...p,
                  characters: p.characters.map((ch) => (ch.id === charId ? { ...ch, ...patch } : ch)),
                }))
              }
              onMoveSfx={(sfxId, newStartSec) =>
                commitProject((p) => ({
                  ...p,
                  sfxClips: p.sfxClips.map((s) => (s.id === sfxId ? { ...s, startSec: Number(Math.max(0, newStartSec).toFixed(2)) } : s)),
                }))
              }
              onDuplicateSfx={(sfxId) =>
                commitProject((p) => {
                  const s = p.sfxClips.find((x) => x.id === sfxId);
                  if (!s) return p;
                  return {
                    ...p,
                    sfxClips: [...p.sfxClips, { ...s, id: uid('sfx'), startSec: Number((s.startSec + s.durationSec + 0.2).toFixed(2)) }],
                  };
                })
              }
              onDeleteSfx={(sfxId) =>
                commitProject((p) => ({ ...p, sfxClips: p.sfxClips.filter((s) => s.id !== sfxId) }))
              }
              onUpdateOrig={(patch) => commitProject((p) => ({ ...p, originalAudio: { ...p.originalAudio, ...patch } }))}
              onUpdateMusic={(patch) => commitProject((p) => ({ ...p, music: { ...p.music, ...patch } }))}
              onPlayCue={(cueId) => previewCue(cueId)}
              onTriggerImportVideo={() => quickVideoInputRef.current?.click()}
              onRemoveVideo={handleRemoveVideo}
              onOpenAutoDub={() => setAutoDubOpen(true)}
              onLoadPilotScript={() => {
                const hasExisting = projectRef.current.cues.length > 0;
                if (
                  hasExisting &&
                  !window.confirm(
                    'Zastąpić obecne kwestie pełną polską transkrypcją pilota „Paws of Purity” (Rozdziały 1–8)? Wgrane wideo MP4 zostanie zachowane.'
                  )
                ) {
                  return;
                }
                const nextProj = applyPawsOfPurityPilotScript(projectRef.current);
                commitProject(() => nextProj);
                setSelectedCueId(nextProj.cues[0]?.id ?? null);
                setSelectedCueIds(nextProj.cues[0] ? [nextProj.cues[0].id] : []);
                handleScrub(16.97);
                notify(
                  `Wczytano zsynchronizowany z SRT skrypt PL „Paws of Purity — Pilot” (${nextProj.cues.length} kwestii + oryginał EN, 8 rozdziałów, ${nextProj.characters.length} ról). Wideo MP4 zachowane!`,
                  'ok'
                );
              }}
              onRecordCue={(cueId) => toggleRecordForCue(cueId)}
            recordingCueByPeer={Object.fromEntries(
              collabPeers
                .filter((p) => p.recordingCueId)
                .map((p) => [p.recordingCueId as string, p.nickname])
            )}
          />
          </div>
        </div>
      )}

      {view === 'script' && (
        <div className="studio-island haraka-invert-on-light min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <ScriptView
            project={project}
            selectedCueId={selectedCueId}
            onSelectAndJump={(cueId) => {
              const c = project.cues.find((x) => x.id === cueId);
              setSelectedCueId(cueId);
              setView('studio');
              if (c) handleScrub(c.startSec);
            }}
            onRecordCue={(cueId) => {
              setSelectedCueId(cueId);
              setView('studio');
              toggleRecordForCue(cueId);
            }}
            onUpdateCue={updateCue}
            onDeleteCue={deleteCue}
            onAddCue={() => addCueAt()}
            onImportTranscript={handleImportTranscript}
            onOpenAutoDub={() => {
              setAutoDubFile(null);
              setAutoDubScan(null);
              setAutoDubOpen(true);
            }}
            onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
          />
          </Suspense>
        </div>
      )}

      {view === 'cast' && (
        <div className="studio-island haraka-invert-on-light min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <CastView
            project={project}
            syncedAvatars={syncedCharacterAvatars}
            onSyncCharacterAvatar={(seriesId, charNameOrKey, avatarUrl) => {
              const key = inferCharacterKey(charNameOrKey);
              if (!key) return;
              updateCatalogState((prev) => {
                const sMap = { ...(prev.castBindings[seriesId] ?? {}) };
                const prevBinding = sMap[key] ?? { actorName: '' };
                sMap[key] = { ...prevBinding, avatarUrl };
                return { ...prev, castBindings: { ...prev.castBindings, [seriesId]: sMap } };
              });
            }}
            onAddCharacter={() => {
              const idx = project.characters.length;
              const newChar: DubCharacter = {
                id: uid('char'),
                name: `Postać ${idx + 1}`,
                role: 'Rola epizodyczna',
                color: CHAR_PALETTE[idx % CHAR_PALETTE.length],
                avatarEmoji: '🎭',
                defaultVoicePreset: 'clean',
                demoPitchHz: 130 + (idx % 5) * 40,
                muted: false,
                solo: false,
                volume: 1,
                pan: 0,
                armed: false,
              };
              commitProject((p) => ({ ...p, characters: [...p.characters, newChar] }));
            }}
            onUpdateCharacter={(charId, patch) =>
              commitProject((p) => ({
                ...p,
                characters: p.characters.map((ch) => (ch.id === charId ? { ...ch, ...patch } : ch)),
              }))
            }
            onDeleteCharacter={(charId) => {
              const fallback = project.characters.find((c) => c.id !== charId);
              if (!fallback) return;
              commitProject((p) => ({
                ...p,
                characters: p.characters.filter((c) => c.id !== charId),
                cues: p.cues.map((q) => (q.characterId === charId ? { ...q, characterId: fallback.id } : q)),
              }));
              notify('Usunięto postać i przeniesiono jej kwestie.', 'info');
            }}
            onApplyPresetToCharCues={(charId: string, presetId: VoicePresetId) => {
              commitProject((p) => ({
                ...p,
                cues: p.cues.map((q) => (q.characterId === charId ? { ...q, voiceEffects: cloneVoicePreset(presetId) } : q)),
              }));
              clearVoiceCache();
              notify('Zastosowano preset do wszystkich kwestii postaci.', 'ok');
            }}
            onJumpToNextUnrecorded={(charId) => jumpNextUnrecorded(charId)}
            onOpenCasting={() => setView('casting')}
          />
          </Suspense>
        </div>
      )}

      {view === 'booth' && (
        <div className="studio-island haraka-invert-on-light min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-[#090406] text-xs text-[#a1a1aa]">
                Ładowanie Kabiny Aktora…
              </div>
            }
          >
            <BoothView
              project={project}
              videoUrl={videoUrl}
              selectedCueId={selectedCueId}
              isRecording={isRecording}
              recSec={recSec}
              micLevel={micLevel}
              peers={collabPeers}
              commentAuthor={collabSession?.nickname || loadSavedNickname() || 'Aktor'}
              adrCountInEnabled={adrCountInEnabled}
              onToggleAdrCountIn={() => setAdrCountInEnabled((v) => !v)}
              adrCountdown={adrCountdown}
              onSelectCue={setSelectedCueId}
              onToggleRecord={(cueId) => toggleRecordForCue(cueId)}
              onPreviewCue={previewCue}
              onPlayOriginalWindow={handlePlayOriginalWindow}
              onUpdateCue={updateCue}
              onAutoFitSpeed={handleAutoFitCueSpeed}
              onSelectTake={(cueId, takeId) => {
                updateCue(cueId, { activeTakeId: takeId, trimStart: 0, trimEnd: 0 });
                clearVoiceCache();
              }}
              onDeleteTake={async (cueId, takeId) => {
                const cue = projectRef.current.cues.find((c) => c.id === cueId);
                const take = cue?.takes.find((t) => t.id === takeId);
                commitProject((prev) => ({
                  ...prev,
                  cues: prev.cues.map((c) => {
                    if (c.id !== cueId) return c;
                    const rest = c.takes.filter((t) => t.id !== takeId);
                    return {
                      ...c,
                      takes: rest,
                      activeTakeId: c.activeTakeId === takeId ? rest[rest.length - 1]?.id : c.activeTakeId,
                      updatedAt: Date.now(),
                    };
                  }),
                }));
                if (take) await deleteMediaBlob(take.audioId).catch(() => {});
                clearVoiceCache();
              }}
              onImportVideo={handleImportVideo}
            />
          </Suspense>
        </div>
      )}

      {view === 'casting' && (
        <div className="studio-island haraka-invert-on-light min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-[#090406] text-xs text-[#a1a1aa]">
                Ładowanie Castingu…
              </div>
            }
          >
            <CastingView
              project={project}
              samples={voiceSamples}
              collabSession={collabSession}
              defaultNickname={collabSession?.nickname || loadSavedNickname()}
              onSaveSample={handleSaveVoiceSample}
              onDeleteSample={handleDeleteVoiceSample}
              onApplyCastingToProject={handleApplyCastingToProject}
              syncedAvatars={syncedCharacterAvatars}
              onSyncCharacterAvatar={(seriesId, charKey, avatarUrl) => {
                const key = inferCharacterKey(charKey);
                if (!key) return;
                updateCatalogState((prev) => {
                  const sMap = { ...(prev.castBindings[seriesId] ?? {}) };
                  const prevBinding = sMap[key] ?? { actorName: '' };
                  sMap[key] = { ...prevBinding, avatarUrl };
                  return { ...prev, castBindings: { ...prev.castBindings, [seriesId]: sMap } };
                });
              }}
              onSaveCastBindingsToSeries={(seriesId, bindings) => {
                updateCatalogState((prev) => {
                  const nextSeriesMap = { ...(prev.castBindings[seriesId] ?? {}) };
                  for (const [k, v] of Object.entries(bindings)) {
                    nextSeriesMap[k] = { ...nextSeriesMap[k], ...v };
                  }
                  return {
                    ...prev,
                    castBindings: {
                      ...prev.castBindings,
                      [seriesId]: nextSeriesMap,
                    },
                  };
                });
                notify(`Zapisano ${Object.keys(bindings).length} ról w Stałej obsadzie serialu.`, 'ok');
              }}
              onApplySuggestedFx={handleApplySuggestedFx}
              onNotify={notify}
            />
          </Suspense>
        </div>
      )}

      {view === 'series' && (
        <div className="studio-island haraka-invert-on-light flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-[#090406] text-xs text-[#a1a1aa]">
                Ładowanie katalogu seriali i sezonów…
              </div>
            }
          >
            <SeriesCatalogView
              catalog={mergedCatalog}
              catalogState={catalogState}
              localProjects={projects}
              cloudProjects={cloudProjects}
              collabSession={collabSession}
              cloudSyncing={cloudCatalogSyncing}
              onRefreshCloud={() => void refreshCloudCatalogAndProjects()}
              onUpdateCatalogState={updateCatalogState}
              onOpenLocalProject={(projectId) => {
                const found = projects.find((p) => p.id === projectId);
                if (!found) return;
                stopPlayback();
                setProject(found);
                setSelectedCueId(found.cues[0]?.id ?? null);
                clearHistory();
                setPlayheadSec(0);
                setView('studio');
                notify(`Otwarto projekt „${found.title}”.`, 'ok');
              }}
              onOpenCloudProject={async (projectId) => {
                if (!collabSession) return;
                const got = await fetchRoomProject(collabSession, projectId);
                if (!got.ok || !got.project) {
                  notify(got.error ?? 'Nie udało się pobrać odcinka z chmury.', 'warn');
                  return;
                }
                stopPlayback();
                const existingLocal = projects.find((p) => p.id === got.project!.id);
                const merged = existingLocal ? mergeIncomingCloudProject(existingLocal, got.project) : got.project;
                await saveProject(merged);
                setProjects((prev) => [merged, ...prev.filter((p) => p.id !== merged.id)]);
                setProject(merged);
                setSelectedCueId(merged.cues[0]?.id ?? null);
                clearHistory();
                setPlayheadSec(0);
                setView('studio');
                void syncRoomMediaNow(collabSession, merged);
                notify(`Pobrano i otwarto „${merged.title}” z chmury.`, 'ok');
              }}
              onOpenStartEpisode={(series, season, episode) => {
                setStartEpTarget({ series, season, episode });
              }}
              onCreateBlankSeasonTemplate={async (series, season, castBindings) => {
                const tpl = createBlankSeriesTemplateProject(series, `${season.label} — pusty szablon`, {
                  includeCast: true,
                  castBindings,
                });
                const clean: DubbingProject = { ...tpl, id: uid('proj'), updatedAt: Date.now() };
                await saveProject(clean);
                setProjects((prev) => [clean, ...prev]);
                setProject(clean);
                setSelectedCueId(null);
                clearHistory();
                setPlayheadSec(0);
                setView('studio');
                notify(`Utworzono pusty szablon „${clean.title}”.`, 'ok');
              }}
              onOpenProjectsModal={() => setProjectsOpen(true)}
              onNotify={notify}
            />
          </Suspense>
        </div>
      )}

      {/* Mobile Bottom Dock (< md) */}
      <StudioMobileNav view={view} onViewChange={setView} />
      </div>

      {startEpTarget && (
        <Suspense fallback={null}>
          <StartEpisodeModal
            open={Boolean(startEpTarget)}
            series={startEpTarget.series}
            season={startEpTarget.season}
            episode={startEpTarget.episode}
            castBindings={catalogState.castBindings[startEpTarget.series.id] ?? {}}
            hasCloudRoom={Boolean(collabSession)}
            myNickname={collabSession?.nickname || loadSavedNickname()}
            onClose={() => setStartEpTarget(null)}
            onConfirm={async ({ customTitle, includeCast, videoFile, launchAutoDub, saveToCloud, reserveForMe }) => {
              const target = startEpTarget;
              setStartEpTarget(null);
              const tpl = createEpisodeTemplateProject(target.series, target.season, target.episode, {
                includeCast,
                castBindings: catalogState.castBindings[target.series.id] ?? {},
              });
              const clean: DubbingProject = {
                ...tpl,
                id: uid('proj'),
                title: customTitle,
                updatedAt: Date.now(),
              };
              stopPlayback();
              await saveProject(clean);
              setProjects((prev) => [clean, ...prev]);
              setProject(clean);
              setSelectedCueId(null);
              clearHistory();
              setPlayheadSec(0);
              setView('studio');

              if (reserveForMe) {
                const myNick = collabSession?.nickname || loadSavedNickname();
                const metaKey = makeEpisodeMetaKey(target.series.id, target.episode.code);
                updateCatalogState((prev) => ({
                  ...prev,
                  episodeMeta: {
                    ...prev.episodeMeta,
                    [metaKey]: {
                      ...(prev.episodeMeta[metaKey] ?? { stage: 'empty' }),
                      stage: launchAutoDub ? 'translate' : 'empty',
                      assignee: myNick || prev.episodeMeta[metaKey]?.assignee,
                      updatedBy: myNick,
                      updatedAt: Date.now(),
                    },
                  },
                }));
              }

              if (saveToCloud && collabSession) {
                void saveRoomProjectToLibrary(collabSession, clean, null).then(() => {
                  void refreshCloudCatalogAndProjects(collabSession);
                });
              }

              if (videoFile) {
                await handleImportVideo(videoFile);
                if (launchAutoDub) {
                  setAutoDubFile(videoFile);
                  setAutoDubScan(null);
                  setAutoDubOpen(true);
                }
              } else {
                notify(`Utworzono pusty szablon „${clean.title}”.`, 'ok');
              }
            }}
          />
        </Suspense>
      )}

      {/* MODALS */}
      {collabOpen && (
        <Suspense fallback={null}>
          <CollabModal
            open={collabOpen}
            initialRoomCode={pendingRoomCode}
            project={project}
            session={collabSession}
            status={collabStatus}
            peers={collabPeers}
            followDirector={followDirector}
            syncingMedia={syncingMedia}
            onClose={() => setCollabOpen(false)}
            onConnected={handleCollabConnected}
            onLeave={handleLeaveCollab}
            onToggleDirector={(val) => {
              setCollabSession((prev) => {
                if (!prev) return prev;
                const next = { ...prev, isDirector: val };
                saveCollabSession(next);
                return next;
              });
              notify(
                val
                  ? 'Nadajesz teraz wspólny ekran (widok, kwestia i kursor) do całej ekipy.'
                  : 'Wyłączono nadawanie wspólnego ekranu.',
                'info'
              );
            }}
            onToggleFollowDirector={(val) => setFollowDirector(val)}
            onSyncMediaNow={() => void syncRoomMediaNow()}
            onNotify={notify}
          />
        </Suspense>
      )}

      {projectsOpen && (
        <Suspense fallback={null}>
          <ProjectsModal
        open={projectsOpen}
        projects={projects}
        currentProject={project}
        collabSession={collabSession}
        onClose={() => setProjectsOpen(false)}
        onNotify={notify}
        onOpenCloudProject={async (cloudProj) => {
          stopPlayback();
          const existingLocal = projects.find((p) => p.id === cloudProj.id);
          const merged = existingLocal ? mergeIncomingCloudProject(existingLocal, cloudProj) : cloudProj;
          await saveProject(merged);
          setProjects((prev) => [merged, ...prev.filter((p) => p.id !== merged.id)]);
          setProject(merged);
          setSelectedCueId(merged.cues[0]?.id ?? null);
          clearHistory();
          setPlayheadSec(0);
          setProjectsOpen(false);
          if (collabSession) {
            void syncRoomMediaNow(collabSession, merged);
          }
          notify(`Otwarto wspólny odcinek z chmury: „${merged.title}”.`, 'ok');
        }}
        onSelectProject={(id) => {
          const found = projects.find((p) => p.id === id);
          if (found) {
            stopPlayback();
            setProject(found);
            setSelectedCueId(found.cues[0]?.id ?? null);
            clearHistory();
            setPlayheadSec(0);
          }
        }}
        onCreateProject={async (title) => {
          const p = createBlankProject(title);
          await saveProject(p);
          setProjects((prev) => [p, ...prev]);
          setProject(p);
          setSelectedCueId(p.cues[0]?.id ?? null);
          clearHistory();
          setPlayheadSec(0);
          setProjectsOpen(false);
          notify(`Utworzono nowy projekt „${title}”.`, 'ok');
        }}
        onDuplicateProject={async (p) => {
          const copy: DubbingProject = {
            ...JSON.parse(JSON.stringify(p)),
            id: uid('proj'),
            title: `${p.title} (kopia)`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await saveProject(copy);
          setProjects((prev) => [copy, ...prev]);
          notify('Zduplikowano projekt.', 'ok');
        }}
        onDeleteProject={async (id) => {
          await deleteProjectById(id);
          setProjects((prev) => {
            const rest = prev.filter((p) => p.id !== id);
            if (project.id === id && rest[0]) {
              setProject(rest[0]);
              setSelectedCueId(rest[0].cues[0]?.id ?? null);
            }
            return rest;
          });
          notify('Usunięto projekt.', 'info');
        }}
        onCreateSnapshot={async (label) => {
          const snap: ProjectSnapshot = {
            id: uid('snap'),
            projectId: project.id,
            label,
            createdAt: Date.now(),
            project: JSON.parse(JSON.stringify(project)),
          };
          await saveSnapshot(snap);
          notify(`Zapisano migawkę „${label}”.`, 'ok');
        }}
        onRestoreSnapshot={(snap) => {
          pushSnapshotBeforeReplace(project);
          setProject({ ...snap.project, updatedAt: Date.now() });
          notify(`Przywrócono migawkę „${snap.label}”.`, 'ok');
        }}
        onImportProjectJson={async (imported) => {
          const clean: DubbingProject = { ...imported, id: uid('proj'), updatedAt: Date.now() };
          await saveProject(clean);
          setProjects((prev) => [clean, ...prev]);
          setProject(clean);
          setSelectedCueId(clean.cues[0]?.id ?? null);
          setProjectsOpen(false);
          notify(`Zaimportowano projekt „${clean.title}”.`, 'ok');
        }}
        onCreateFromTemplate={async (template) => {
          const clean: DubbingProject = { ...template, id: uid('proj'), updatedAt: Date.now() };
          await saveProject(clean);
          setProjects((prev) => [clean, ...prev]);
          setProject(clean);
          setSelectedCueId(null);
          clearHistory();
          setPlayheadSec(0);
          setProjectsOpen(false);
          notify(`Utworzono pusty szablon „${clean.title}”. Wgraj klip i uruchom Auto-napisy!`, 'ok');
        }}
      />
        </Suspense>
      )}

      {teleprompterOpen && (
        <Suspense fallback={null}>
          <TeleprompterModal
            open={teleprompterOpen}
            project={project}
            onClose={() => setTeleprompterOpen(false)}
            onApplySegments={async (segments) => {
              for (const seg of segments) {
                await attachTakeToCue(seg.cueId, seg.blob, 'continuous', seg.name, false);
              }
              notify(`Przypisano ${segments.length} dubli z nagrania ciągłego!`, 'ok');
            }}
          />
        </Suspense>
      )}

      {scratchpadOpen && (
        <Suspense fallback={null}>
          <ScratchpadModal
            open={scratchpadOpen}
            onClose={() => setScratchpadOpen(false)}
            onAssignToSelectedCue={async (blob, _dur, label) => {
              const targetId = selectedCueId ?? project.cues[0]?.id;
              if (!targetId) {
                notify('Najpierw wybierz kwestię na osi czasu.', 'warn');
                return;
              }
              await attachTakeToCue(targetId, blob, 'scratchpad', label, false);
              notify(`Przypisano nagranie „${label}” do kwestii.`, 'ok');
            }}
          />
        </Suspense>
      )}

      {inboxOpen && (
        <Suspense fallback={null}>
          <InboxModal
            open={inboxOpen}
            session={collabSession}
            onClose={() => setInboxOpen(false)}
            onNewCountChange={setInboxNewCount}
          />
        </Suspense>
      )}

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportModal
            open={exportOpen}
            project={project}
            onClose={() => setExportOpen(false)}
            onNotify={notify}
            onJumpToCue={(cueId) => {
              const target = projectRef.current.cues.find((c) => c.id === cueId);
              if (!target) return;
              setSelectedCueId(target.id);
              setSelectedCueIds([target.id]);
              handleScrub(target.startSec);
              setView('studio');
            }}
          />
        </Suspense>
      )}

      {autoDubOpen && (
        <Suspense fallback={null}>
          <AutoDubModal
            open={autoDubOpen}
            project={project}
            collabSession={collabSession}
            initialFile={autoDubFile}
            initialScan={autoDubScan}
            onClose={() => setAutoDubOpen(false)}
            onApply={handleApplyAutoDub}
            onNotify={notify}
          />
        </Suspense>
      )}

      <CommandPaletteModal
        open={paletteOpen}
        commands={STUDIO_COMMANDS}
        onExecute={handlePaletteCommand}
        onClose={() => setPaletteOpen(false)}
      />

      {guideOpen && (
        <Suspense fallback={null}>
          <StudioGuideModal
            open={guideOpen}
            initialTab={guideInitialTab}
            onClose={closeGuide}
            onAction={handleGuideAction}
          />
        </Suspense>
      )}

      {helpOpen && (
        <Suspense fallback={null}>
          <HelpQaModal
            open={helpOpen}
            initialTab={helpTab}
            project={project}
            onClose={() => setHelpOpen(false)}
            onJumpToCue={(cueId) => {
              const c = project.cues.find((x) => x.id === cueId);
              setView('studio');
              setSelectedCueId(cueId);
              if (c) handleScrub(c.startSec);
            }}
            onFixIssue={(issue: QaIssue) => {
              const cueId = issue.cueId;
              if (!cueId) return;
              if (issue.code === 'LIPSYNC_DRIFT') {
                handleAutoFitCueSpeed(cueId);
              } else if (issue.code === 'CLIPPING') {
                updateCueFx(cueId, { normalize: true, compressor: true });
                notify('Włączono normalizację i kompresor dla kwestii.', 'ok');
              } else if (issue.code === 'TOO_LONG_LINE' || issue.code === 'WHITESPACE_ISSUE') {
                let applied = 0;
                commitProject((prev) => {
                  const res = applySafeQaFixes(prev, [issue]);
                  applied = res.fixedCount;
                  return res.project;
                });
                if (applied > 0) {
                  notify(
                    issue.code === 'TOO_LONG_LINE'
                      ? 'Podzielono długą kwestię na dwie linie napisów.'
                      : 'Wyczyszczono spacje i interpunkcję w kwestii.',
                    'ok'
                  );
                }
              } else if (issue.code === 'OVERLAP_SPEAKER') {
                commitProject((prev) => {
                  const target = prev.cues.find((c) => c.id === cueId);
                  if (!target) return prev;
                  const earlier = prev.cues
                    .filter((c) => c.id !== cueId && c.characterId === target.characterId && c.startSec <= target.startSec)
                    .sort((a, b) => a.startSec - b.startSec);
                  const blocker = earlier[earlier.length - 1];
                  if (!blocker) return prev;
                  const blockerEnd = blocker.startSec + Math.max(0.3, blocker.durationSec);
                  const nextStart = Number(Math.max(target.startSec, blockerEnd + 0.1).toFixed(2));
                  return {
                    ...prev,
                    cues: prev.cues.map((c) => (c.id === cueId ? { ...c, startSec: nextStart, updatedAt: Date.now() } : c)),
                  };
                });
                notify('Rozsunięto nakładającą się kwestię.', 'ok');
              } else if (issue.code === 'RETAKE_NEEDED') {
                setSelectedCueId(cueId);
                setView('booth');
              } else if (issue.code === 'OPEN_COMMENTS') {
                setSelectedCueId(cueId);
                setInspectorTab('cue');
                setInspectorOpen(true);
                setView('studio');
              }
            }}
            onFixAllSafe={(safeIssues: QaIssue[]) => {
              let applied = 0;
              commitProject((prev) => {
                const res = applySafeQaFixes(prev, safeIssues);
                applied = res.fixedCount;
                return res.project;
              });
              clearVoiceCache();
              if (applied > 0) {
                notify(`Naprawiono automatycznie ${applied} problemów QA (możesz cofnąć jednym Ctrl+Z).`, 'ok');
              } else {
                notify('Wszystkie wybrane problemy były już naprawione.', 'info');
              }
            }}
          />
        </Suspense>
      )}

      {updateAvailable && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-2xl border border-[#34d399]/45 bg-[#0e1f1a]/95 px-4 py-2.5 text-xs text-[#d6fff0] shadow-2xl backdrop-blur">
          <span>Dostępna nowa wersja <strong>Haraka Studio</strong></span>
          <button
            type="button"
            onClick={applyUpdate}
            className="rounded-lg bg-[#34d399] px-2.5 py-1 font-bold text-[#081611] hover:brightness-105"
          >
            Odśwież
          </button>
          <button
            type="button"
            onClick={dismissUpdate}
            className="text-[#8abfa9] hover:text-white"
            aria-label="Zamknij"
          >
            ×
          </button>
        </div>
      )}

      <ToastBar toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

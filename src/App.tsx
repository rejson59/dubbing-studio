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
  VoiceSampleRecord,
} from './types/dubbing';
import { useAdrCountIn } from './hooks/useAdrCountIn';
import { isUntouchedProject, stampProjectChanges } from './lib/projectChanges';
import { useRoomProjectSync } from './hooks/useRoomProjectSync';
import { useProjectHistory } from './hooks/useProjectHistory';
import { usePwaInstall } from './hooks/usePwaInstall';
import { usePlayback } from './hooks/usePlayback';
import { useBackgroundTrack } from './hooks/useBackgroundTrack';
import { useRecording } from './hooks/useRecording';
import { useToasts } from './hooks/useToasts';

import { buildCloudAvatarMap, inferCharacterKey } from './lib/avatarStore';
import { buildProjectDiscordSummary } from './lib/discordSummary';
import { hasDraftTimes, heardFromCaptions, isTrailerScript, timeTrailer } from './lib/trailerScript';
import { createPawsTrailerProject, matchPawsFilm, pawsProjectIdOfYouTube, withKnownBroadcast, PAWS_TRAILER_PROJECT_ID } from './lib/pawsOfPurityTrailerProject';
import { normalizePolishDialogueTypography } from './lib/scriptStats';
import type { GuideActionTarget } from './lib/studioGuide';
import { useStudioGuide } from './hooks/useStudioGuide';
import {
  cloneCueForClipboard,
  compactTrackCues,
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
  keepMediaInMemory,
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
  deleteRoomProject,
  deleteRoomVoiceSample,
  downloadOrder,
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
  saveRoomCatalogState,
  saveCollabSession,
  setRoomCodeInUrl,
  uploadRoomAudio,
  upsertRoomVoiceSample,
  type RoomChannelHandle,
  type RoomMediaMeta,
  type RoomProjectSummary,
  PRIMARY_ROOM_ID,
} from './lib/collabClient';
import {
  loadLocalCatalogState,
  saveLocalCatalogState,
  type CatalogTeamState,
  type SeriesCatalogEntry,
} from './lib/seriesCatalog';
import {
  clearVoiceCache,
  computeWaveformBars,
  decodeBlobToAudioBuffer,
  detectSpeechBounds,
  triggerBlobDownload,
  evictDecodedMedia,
  getAudioContext,
  mixProjectAudio,
  synthesizeSfx,
} from './lib/audioEngine';
import type { ActiveMicSession } from './lib/micRecorder';
import { buildRestoredProject } from './lib/projectDiff';
import type { ProjectAction } from './components/ProjectsView';
import { createAuditionProject, auditionProjectId, hydrateMainFromAttempts, parseAuditionId, rootAuditionId, shortAuditionLabel } from './lib/auditionProjects';
import { matchCavFilm, CAV_SERIES_ID } from './lib/callingAllVillains';
import { matchGameoverseFilm, GAMEOVERSE_SERIES_ID } from './lib/gameoverse';
import { PROJECT_FOLDERS, type FolderSlot, type VideoDropDest } from './lib/projectFolders';
import { createMeetProject, isVideoFile, matchMeetClip, meetClipOfProject, type MeetClip, titleFromFileName } from './lib/meetClips';
import { PAWS_ROSTER } from './lib/castRoster';
import { exportProjectArchive, importProjectArchive } from './lib/projectArchive';
import type { ProjectRow } from './lib/projectList';
import { projectPictures } from './lib/projectPicture';
import { useFilmFrames } from './hooks/useFilmFrames';
import { importBatchPercent, importVideoFile, withVideo, type VideoUploadJob } from './lib/videoImport';
import { MediaImportBanner } from './components/MediaImportBanner';
import { asFilm, eachLimited, isWrongCopy, localOnlyFilmNotice, MAX_ROOM_FILE_BYTES, PART_BYTES } from './lib/roomFiles';
import { missingInRoom, rememberRoomProjects } from './lib/sharedProjects';
import { useYouTubeImport } from './hooks/useYouTubeImport';
import type { YouTubeDownload } from './lib/youtubeHelper';
import { extractYouTubeVideoId } from './lib/youtube';
import {
  applyPawsOfPurityPilotScript,
  shouldAutoLoadPawsPilot,
  fixPilotSpeakers,
  shouldAutoUpgradePawsPilotTiming,
} from './lib/pawsOfPurityPilotScript';
import { withMeetScript } from './lib/meetScripts';
import { clearCharacterTakes, withMainTakesOnProject } from './lib/takes';
import {
  ACCESS_DENIED,
  canClearCharacterTakes,
  canDeleteCue,
  canDeleteSample,
  canDeleteTake,
  canManageProject,
} from './lib/studioAccess';
import { backgroundIdOf } from './lib/backgroundTrack';
import { applySafeQaFixes, runProjectQa } from './lib/qa';
import { clamp, estimatePolishDuration, getCueEffectiveDuration, uid, withTake } from './lib/timecode';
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
const ProjectsView = lazy(() => import('./components/ProjectsView').then((m) => ({ default: m.ProjectsView })));
const HelpQaModal = lazy(() => import('./components/HelpQaModal').then((m) => ({ default: m.HelpQaModal })));
const BoothView = lazy(() => import('./components/BoothView').then((m) => ({ default: m.BoothView })));
const TasksView = lazy(() => import('./components/TasksView').then((m) => ({ default: m.TasksView })));
const HistoryModal = lazy(() => import('./components/HistoryModal').then((m) => ({ default: m.HistoryModal })));
const CastingView = lazy(() => import('./components/CastingView').then((m) => ({ default: m.CastingView })));
const DiscordView = lazy(() => import('./components/DiscordView').then((m) => ({ default: m.DiscordView })));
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

/** v2: earlier anyone could choose to work alone; now it is only for times when the room does not answer. */
const LOCAL_MODE_KEY = 'haraka_local_mode_v2';

const RESEND_HINT = 'Plik jest na tym urządzeniu. Wyślesz go ponownie w oknie pokoju: „Synchronizuj nagrania teraz”.';

export default function App() {
  const [projects, setProjects] = useState<DubbingProject[]>([]);
  const [project, setProjectState] = useState<DubbingProject>(() => createBlankProject('Nowy projekt'));
  const [hydrated, setHydrated] = useState(false);

  const [view, setView] = useState<StudioView>('studio');
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cue');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');

  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);

  // The open microphone session and the cue it records.
  const activeMicRef = useRef<ActiveMicSession | null>(null);
  const recCueIdRef = useRef<string | null>(null);

  // `projectRef` always holds the newest project, also before React re-renders.
  const projectRef = useRef(project);
  const setProject = useCallback((next: DubbingProject) => {
    projectRef.current = next;
    setProjectState(next);
  }, []);
  const { toasts, notify, dismissToast, dismissAll } = useToasts();
  const {
    canUndo,
    canRedo,
    commitProject,
    handleUndo,
    handleRedo,
    clearHistory,
  } = useProjectHistory(setProject, projectRef, notify, 45);

  const autoLoadedPilotIdsRef = useRef<Set<string>>(new Set());

  const {
    playheadSec,
    setPlayheadSec,
    isPlaying,
    isBuffering,
    loopCue,
    setLoopCue,
    loopRange,
    setLoopRange,
    playbackRate,
    setPlaybackRate,
    abOriginalMode,
    setAbOriginalMode,
    totalDurationSec,
    playheadRef,
    mixCacheRef,
    mixFilesChanged,
    handlePreviewQualityChange,
    handleNativeVideoTime,
    stopPlayback,
    togglePlay,
    handleScrub,
    previewCue,
    prepareCuePreview,
    stopPreview,
    handlePlayOriginalWindow,
    prepareOriginalWindow,
    isRolling,
    rollPicture,
    stopRolling,
  } = usePlayback({ project, projectRef, selectedCueId, notify });

  // Video object URL
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  /** Which file the player holds, so other files coming from the room do not reload it. */
  const heldFilmRef = useRef({ id: '', size: 0 });

  // Loudness meter
  const [loudnessReading, setLoudnessReading] = useState<{ lufs: number; peakDb: number } | null>(null);
  const [measuringLoudness, setMeasuringLoudness] = useState(false);

  // Modals
  const [videoUpload, setVideoUpload] = useState<VideoUploadJob | null>(null);
  /** Grows when files arrive from the room, so the player looks for the video again. */
  const [mediaRevision, setMediaRevision] = useState(0);
  const [catalogState, setCatalogState] = useState<CatalogTeamState>(() => loadLocalCatalogState());
  const [roomProjects, setRoomProjects] = useState<RoomProjectSummary[]>([]);
  const [roomListLoading, setRoomListLoading] = useState(false);
  const saveCatalogTimerRef = useRef<number | null>(null);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxNewCount, setInboxNewCount] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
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
  const [autoDubAuto, setAutoDubAuto] = useState(false);
  const [autoDubFile, setAutoDubFile] = useState<File | null>(null);
  const [autoDubScan, setAutoDubScan] = useState<EmbeddedSubtitleResult | null>(null);
  const [clipboardCue, setClipboardCue] = useState<CueClipboardPayload | null>(null);
  const [selectedCueIds, setSelectedCueIds] = useState<string[]>([]);
  const [razorMode, setRazorMode] = useState(false);
  const videoUploadBusyRef = useRef(false);
  const quickVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Collaboration (Haraka Studio live rooms + PIN) & casting samples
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
  const [localMode, setLocalModeState] = useState(() => {
    try {
      return localStorage.getItem(LOCAL_MODE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setLocalMode = useCallback((on: boolean) => {
    setLocalModeState(on);
    try {
      if (on) localStorage.setItem(LOCAL_MODE_KEY, '1');
      else localStorage.removeItem(LOCAL_MODE_KEY);
    } catch {
      /* storage blocked: the choice lasts until the tab is closed */
    }
  }, []);
  const { guideOpen, guideInitialTab, openGuide, closeGuide } = useStudioGuide(!collabSession && localMode ? 'verified' : gateState);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [gateRetryNonce, setGateRetryNonce] = useState(0);
  const [collabStatus, setCollabStatus] = useState<'offline' | 'connecting' | 'connected' | 'error'>('offline');
  const [collabPeers, setCollabPeers] = useState<CollabPeer[]>([]);
  const [followDirector, setFollowDirector] = useState(true);
  const [syncingMedia, setSyncingMedia] = useState(false);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => readRoomCodeFromUrl());
  const [voiceSamples, setVoiceSamples] = useState<VoiceSampleRecord[]>([]);
  const voiceSamplesRef = useRef(voiceSamples);
  useEffect(() => {
    voiceSamplesRef.current = voiceSamples;
  }, [voiceSamples]);

  const collabSessionRef = useRef<CollabSession | null>(collabSession);
  collabSessionRef.current = collabSession;
  const collabChannelRef = useRef<RoomChannelHandle | null>(null);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const followDirectorRef = useRef(followDirector);
  followDirectorRef.current = followDirector;
  const directorTimerRef = useRef<number | null>(null);
  const uploadedMediaIdsRef = useRef<Set<string>>(new Set());

  const fetchMissingTakesRef = useRef(() => {});
  const { syncStatus, syncError, receiveRemote, setRoomHead, syncNow, forgetProject } = useRoomProjectSync({
    session: collabSession,
    ready: hydrated && gateState === 'verified',
    project,
    projectRef,
    sessionRef: collabSessionRef,
    channelRef: collabChannelRef,
    setProject,
    onRemoteMerged: () => fetchMissingTakesRef.current(),
  });

  /**
   * The only way to switch projects: stops playback, saves the project being left
   * (the autosave may still be waiting) and drops an undo history that does not fit the new one.
   */
  const openProject = useCallback(
    (next: DubbingProject, options: { view?: StudioView; discardCurrent?: boolean } = {}): boolean => {
      if (activeMicRef.current) {
        notify('Najpierw zakończ nagrywanie — potem zmienisz projekt.', 'warn');
        return false;
      }
      stopPlayback();
      const leaving = projectRef.current;
      const keepLeaving = !options.discardCurrent && leaving.id !== next.id;
      if (keepLeaving) {
        void saveProject(leaving).catch(() => notify(`Nie udało się zapisać „${leaving.title}”.`, 'warn'));
      }
      setProjects((prev) => {
        const list = keepLeaving ? prev.map((p) => (p.id === leaving.id ? leaving : p)) : prev;
        return list.some((p) => p.id === next.id) ? list.map((p) => (p.id === next.id ? next : p)) : [next, ...list];
      });
      setProject(next);
      setSelectedCueId(next.cues[0]?.id ?? null);
      setSelectedCueIds([]);
      setSelectedSfxId(null);
      clearHistory();
      setPlayheadSec(0);
      if (options.view) setView(options.view);
      return true;
    },
    [notify, setProject, clearHistory, setPlayheadSec, stopPlayback]
  );

  /** The open project is newer in memory than in the `projects` list. */
  const findLocalProject = useCallback(
    (id: string): DubbingProject | undefined =>
      projectRef.current.id === id ? projectRef.current : projects.find((p) => p.id === id),
    [projects]
  );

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
  }, [setProject]);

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
        if (blob && videoUrlRef.current && heldFilmRef.current.id === vidId && heldFilmRef.current.size === blob.size) return;
        if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = blob ? URL.createObjectURL(asFilm(blob)) : null;
        heldFilmRef.current = { id: vidId, size: blob?.size ?? 0 };
        setVideoUrl(videoUrlRef.current);
      })
      .catch(() => {
        if (!cancelled) setVideoUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project.video.videoId, mediaRevision]);

  useFilmFrames(project, mediaRevision, (videoId, thumbnails) => {
    const current = projectRef.current;
    // Not an edit: nothing to send to the room or to undo.
    if (current.video.videoId === videoId) setProject({ ...current, video: { ...current.video, thumbnails } });
  });

  /** Phones sometimes cannot read a film kept in browser storage: give the player a copy from memory once. */
  const filmRetriedRef = useRef('');
  const handleVideoError = useCallback(async () => {
    const id = projectRef.current.video.videoId;
    const failedUrl = videoUrlRef.current;
    if (!id || !failedUrl) return;
    const blob = filmRetriedRef.current === id ? null : await loadMediaBlob(id).catch(() => null);
    filmRetriedRef.current = id;
    const bytes = await blob?.arrayBuffer().catch(() => null);
    if (videoUrlRef.current !== failedUrl) return;
    if (!bytes) {
      notify('To urządzenie nie umie odtworzyć tego filmu. Odśwież stronę albo otwórz ją w innej przeglądarce.', 'warn');
      return;
    }
    URL.revokeObjectURL(failedUrl);
    videoUrlRef.current = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
    setVideoUrl(videoUrlRef.current);
  }, [notify]);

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

  // Closing or hiding the tab must not lose the edits waiting for the autosave above.
  useEffect(() => {
    if (!hydrated) return;
    const saveNow = () => {
      if (document.visibilityState === 'hidden') void saveProject(projectRef.current).catch(() => setSaveStatus('error'));
    };
    const savePagehide = () => void saveProject(projectRef.current).catch(() => {});
    const warnUnsaved = (e: BeforeUnloadEvent) => {
      if (activeMicRef.current) e.preventDefault();
    };
    document.addEventListener('visibilitychange', saveNow);
    window.addEventListener('pagehide', savePagehide);
    window.addEventListener('beforeunload', warnUnsaved);
    return () => {
      document.removeEventListener('visibilitychange', saveNow);
      window.removeEventListener('pagehide', savePagehide);
      window.removeEventListener('beforeunload', warnUnsaved);
    };
  }, [hydrated]);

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

  const fetchRoomFile = useCallback(
    async (session: CollabSession, audioId: string, inRoom: readonly RoomMediaMeta[]) => {
      try {
        const existing = await loadMediaBlob(audioId).catch(() => null);
        if (existing && !isWrongCopy(existing.size, audioId, inRoom)) return false;
        const blob = await downloadRoomAudio(session, audioId);
        // A wrong copy gives way only to the right file.
        if (!blob || (existing && blob.size !== inRoom.find((m) => m.id === audioId)?.size_bytes)) return false;
        const file = audioId.startsWith('vid-') ? asFilm(blob) : blob;
        // A full or private phone still gets to watch, only without keeping the file.
        await saveMediaBlob(audioId, file).catch(() => keepMediaInMemory(audioId, file));
        uploadedMediaIdsRef.current.add(audioId);
        evictDecodedMedia(audioId);
        setMediaRevision((n) => n + 1);
        if (collectProjectAudioIds(projectRef.current).some((item) => item.id === audioId)) mixFilesChanged();
        return true;
      } catch {
        return false;
      }
    },
    [mixFilesChanged]
  );
  /** Two places may ask for the same file at once; it is downloaded once. */
  const downloadsRef = useRef(new Map<string, Promise<boolean>>());
  const downloadSingleRoomAudio = useCallback(
    (session: CollabSession, audioId: string, inRoom: readonly RoomMediaMeta[] = []): Promise<boolean> => {
      const running = downloadsRef.current.get(audioId);
      if (running) return running;
      const started = fetchRoomFile(session, audioId, inRoom).finally(() => downloadsRef.current.delete(audioId));
      downloadsRef.current.set(audioId, started);
      return started;
    },
    [fetchRoomFile]
  );

  // A new take is in the project before its file is in the room, and the news about the file can get lost.
  const missingTimerRef = useRef<number | undefined>(undefined);
  fetchMissingTakesRef.current = () => {
    window.clearTimeout(missingTimerRef.current);
    const attempt = async (delays: number[]) => {
      const session = collabSessionRef.current;
      if (!session) return;
      const missing: string[] = [];
      for (const cue of projectRef.current.cues) {
        const id = cue.takes.find((t) => t.id === cue.activeTakeId)?.audioId;
        if (!id || uploadedMediaIdsRef.current.has(id)) continue;
        if (!(await loadMediaBlob(id).catch(() => null))) missing.push(id);
      }
      await eachLimited(missing, 4, (id) => downloadSingleRoomAudio(session, id));
      if (missing.length > 0 && delays.length > 0) missingTimerRef.current = window.setTimeout(() => void attempt(delays.slice(1)), delays[0]);
    };
    missingTimerRef.current = window.setTimeout(() => void attempt([4000, 15_000]), 1200);
  };
  useEffect(() => () => window.clearTimeout(missingTimerRef.current), []);

  const syncRoomMediaNow = useCallback(
    async (sessionOverride?: CollabSession, projectOverride?: DubbingProject) => {
      const sess = sessionOverride ?? collabSessionRef.current;
      if (!sess) return;
      const proj = projectOverride ?? projectRef.current;
      setSyncingMedia(true);
      try {
        const remoteMeta = await listRoomMedia(sess.roomId, sess.token);
        if (!remoteMeta) {
          notify('Nie udało się sprawdzić plików w pokoju. Nagrania są bezpieczne na tym urządzeniu.', 'warn');
          return;
        }
        const remoteIds = new Set(remoteMeta.map((m) => m.id));
        let downloaded = 0;
        let uploaded = 0;

        // Only files this project and the casting tab need, not every episode of the room
        await eachLimited(downloadOrder(proj, remoteMeta), 4, async (id) => {
          if (await downloadSingleRoomAudio(sess, id, remoteMeta)) downloaded += 1;
        });
        const filmId = proj.video.videoId;
        if (filmId && remoteIds.has(filmId) && !(await loadMediaBlob(filmId).catch(() => null))) {
          // Phones lose the connection easily, and without the film there is nothing to watch.
          if (await downloadSingleRoomAudio(sess, filmId, remoteMeta)) downloaded += 1;
          else notify('Nie udało się pobrać filmu z pokoju. Sprawdź połączenie i odśwież stronę.', 'warn');
        }

        // Push any local audio of this project and of the casting tab that isn't in the room yet
        const casting = (await listRoomVoiceSamples(sess)).flatMap((s) =>
          s.audioId
            ? [{ id: s.audioId, kind: s.kind === 'character_ref' ? ('ref_sample' as const) : ('voice_sample' as const), label: s.subjectName }]
            : []
        );
        const failed: string[] = [];
        let reason = '';
        for (const item of [...collectProjectAudioIds(proj), ...casting]) {
          if (remoteIds.has(item.id) || uploadedMediaIdsRef.current.has(item.id)) continue;
          const blob = await loadMediaBlob(item.id).catch(() => null);
          if (!blob || blob.size > MAX_ROOM_FILE_BYTES) continue;
          const res = await uploadRoomAudio(sess, item.id, blob, { kind: item.kind, label: item.label });
          if (res.ok) {
            uploadedMediaIdsRef.current.add(item.id);
            collabChannelRef.current?.broadcastMediaUploaded(item.id, item.kind, item.label, sess.nickname);
            uploaded += 1;
          } else {
            failed.push(item.label || 'nagranie');
            reason = res.message ?? '';
            // One failed file after several attempts means the rest would only wait in vain.
            if (failed.length >= 2) break;
          }
        }
        if (failed.length > 0) {
          notify(`Nie wszystkie pliki trafiły do pokoju (m.in. „${failed[0]}”). ${reason} ${RESEND_HINT}`, 'warn');
        }

        if (downloaded > 0 || uploaded > 0) {
          notify(`Zsynchronizowano pliki (pobrano: ${downloaded}, wysłano: ${uploaded}).`, 'ok');
          // Refresh the players; this is not an edit, so nothing is sent to the room
          setProject({ ...projectRef.current });
        }
      } finally {
        setSyncingMedia(false);
      }
    },
    [downloadSingleRoomAudio, notify, setProject]
  );

  const uploadAndBroadcastAudio = useCallback(
    async (audioId: string, blob: Blob, kind: RoomMediaMeta['kind'], label: string, durationSec = 0) => {
      const sess = collabSessionRef.current;
      if (!sess || blob.size > MAX_ROOM_FILE_BYTES) return;
      const res = await uploadRoomAudio(sess, audioId, blob, { kind, label, durationSec });
      if (res.ok) {
        uploadedMediaIdsRef.current.add(audioId);
        collabChannelRef.current?.broadcastMediaUploaded(audioId, kind, label, sess.nickname);
      } else {
        notify(`Nie wysłano „${label || 'nagranie'}” do pokoju. ${res.message ?? ''} ${RESEND_HINT}`, 'warn');
      }
    },
    [notify]
  );

  const { isRecording, recSec, micLevel, attachTakeToCue, toggleRecordForCue } = useRecording({
    activeMicRef,
    recCueIdRef,
    projectRef,
    commitProject,
    setProjects,
    selectedCueId,
    setSelectedCueId,
    setPlayheadSec,
    rollPicture,
    stopRolling,
    onTakeSaved: uploadAndBroadcastAudio,
    recordedBy: collabSession?.nickname || loadSavedNickname() || undefined,
    countIn: { adrCountInEnabled, isCountingDown, cancelCountIn, startCountIn },
    notify,
  });

  const getFromRoom = useCallback(
    async (id: string): Promise<'absent' | 'got' | 'failed'> => {
      const sess = collabSessionRef.current;
      const stored = sess && (await listRoomMedia(sess.roomId, sess.token));
      if (!sess || !stored?.some((m) => m.id === id)) return 'absent';
      return (await downloadSingleRoomAudio(sess, id, stored)) || (await loadMediaBlob(id)) ? 'got' : 'failed';
    },
    [downloadSingleRoomAudio]
  );
  const handleBackgroundReady = useCallback(
    (id: string, blob: Blob, label: string, durationSec: number) => {
      evictDecodedMedia(id);
      mixFilesChanged();
      setMediaRevision((n) => n + 1);
      void uploadAndBroadcastAudio(id, blob, 'original', label, durationSec);
    },
    [mixFilesChanged, uploadAndBroadcastAudio]
  );
  const { background, makeBackgroundNow } = useBackgroundTrack({
    audioId: hydrated && (localMode || gateState === 'verified') ? project.originalAudio.audioId : undefined,
    durationSec: project.originalAudio.durationSec ?? project.video.durationSec ?? 0,
    label: project.video.fileName || project.title,
    mediaRevision,
    getFromRoom,
    onReady: handleBackgroundReady,
    notify,
  });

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
        projectId: projectRef.current.id,
      },
      {
        onStatusChange: (st) => {
          if (alive) setCollabStatus(st);
        },
        onPeersChange: (peers) => {
          if (alive) setCollabPeers(peers);
        },
        onProjectBroadcast: ({ project: remoteProj }) => {
          if (!alive) return;
          receiveRemote(remoteProj);
        },
        onMediaUploaded: async ({ audioId, label, by }) => {
          if (!alive) return;
          // Videos are big: fetch only the one that belongs to the open project.
          if (audioId.startsWith('vid-') && projectRef.current.video.videoId !== audioId) return;
          if (audioId.startsWith('bg-') && backgroundIdOf(projectRef.current.originalAudio.audioId ?? '') !== audioId) return;
          const got = await downloadSingleRoomAudio(collabSession, audioId);
          if (got && alive) {
            setProject({ ...projectRef.current });
            notify(`${by} dodał(a) nagranie „${label || 'audio'}” — gotowe do odsłuchu!`, 'info');
          }
        },
        onCastingUpdated: async () => {
          if (!alive) return;
          await syncVoiceSamplesFromRoom(collabSession);
        },
        onDirectorState: (state) => {
          if (!alive || collabSessionRef.current?.isDirector || !followDirectorRef.current) return;
          // Tasks are personal, and so is browsing projects: it does not pull everyone there.
          if (state.view && !['tasks', 'projects', 'series'].includes(state.view)) setView(state.view);
          // The director may have another episode open: follow the view, but not the cue or cursor.
          if (state.projectId && state.projectId !== projectRef.current.id) return;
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
            setGateNotice('Sesja wygasła — wejdź ponownie nickiem.');
            setGateState('checking');
          } else {
            setGateState('error');
          }
          return;
        }
        setGateState('verified');
        setGateNotice(null);
        const head = snap.project_json && Array.isArray(snap.project_json.cues) ? snap.project_json : null;
        setRoomHead(head);
        setCollabSession((prev) => {
          if (!prev) return prev;
          const next = { ...prev, version: Number(snap.version) || prev.version, roomName: snap.name || prev.roomName };
          saveCollabSession(next);
          return next;
        });
        if (head && !receiveRemote(head) && head.cues.length > 0) {
          // Another episode is open here. Never mix the two: open the room's one only on an empty start.
          if (isUntouchedProject(projectRef.current)) openProject(head);
          else notify(`Ekipa pracuje nad „${head.title}”. Znajdziesz ten odcinek w Projektach.`, 'info');
        }
        await syncVoiceSamplesFromRoom(collabSession);
        await syncRoomMediaNow(collabSession);
        void refreshRoomLists(collabSession);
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

  /** Projects made on this device go to the crew by themselves. */
  const sharingRef = useRef(false);
  const shareLocalProjectsRef = useRef(async (_session: CollabSession, _roomIds: string[]) => {});
  shareLocalProjectsRef.current = async (session, roomIds) => {
    if (sharingRef.current) return;
    sharingRef.current = true;
    try {
      const stored = (await loadAllProjects()).map((p) => (p.id === projectRef.current.id ? projectRef.current : p));
      for (const item of missingInRoom(session.roomId, stored, roomIds)) {
        if (!(await syncNow(item))) continue;
        rememberRoomProjects(session.roomId, [item.id]);
        await syncRoomMediaNow(session, item);
        const listed = await listRoomProjects(session);
        if (listed.ok) setRoomProjects(listed.projects);
      }
    } catch {
      /* tried again with the next refresh */
    } finally {
      sharingRef.current = false;
    }
  };

  const refreshRoomLists = useCallback(async (sessionOverride?: CollabSession | null) => {
    const sess = sessionOverride ?? collabSessionRef.current;
    if (!sess) return;
    setRoomListLoading(true);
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
        setRoomProjects(projRes.projects);
        void shareLocalProjectsRef.current(sess, projRes.projects.map((p) => p.project_id));
      }
    } finally {
      setRoomListLoading(false);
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
          void saveRoomCatalogState(sess, next)
            .then((res) => {
              if (!res.ok) notify('Nie zapisano stałej obsady w pokoju. Spróbuj ponownie.', 'warn');
            })
            .catch(() => notify('Brak połączenia: zmiany stałej obsady nie trafiły do pokoju.', 'warn'));
        }, 550);
      }
      return next;
    });
  }, [notify]);

  // Update presence only when view, selected cue, recording state, or director role changes (never on playhead ticks!)
  useEffect(() => {
    if (!collabSession || !collabChannelRef.current) return;
    collabChannelRef.current.updatePresence({
      view,
      selectedCueId,
      recordingCueId: isRecording ? recCueIdRef.current : null,
      isDirector: collabSession.isDirector,
      projectId: project.id,
    });
    if (!collabSession.isDirector) return;
    collabChannelRef.current.broadcastDirectorState({
      projectId: projectRef.current.id,
      view,
      selectedCueId,
      playheadSec: playheadRef.current,
      updatedBy: collabSession.nickname,
      updatedAt: Date.now(),
    });
  }, [collabSession?.roomId, collabSession?.nickname, collabSession?.isDirector, view, selectedCueId, isRecording, project.id]);

  // Throttle playhead broadcasts from director to ~2 Hz
  useEffect(() => {
    if (!collabSession?.isDirector || !collabChannelRef.current) return;
    if (directorTimerRef.current) return;
    directorTimerRef.current = window.setTimeout(() => {
      directorTimerRef.current = null;
      const sess = collabSessionRef.current;
      if (!sess?.isDirector) return;
      collabChannelRef.current?.broadcastDirectorState({
      projectId: projectRef.current.id,
        view,
        selectedCueId,
        playheadSec: playheadRef.current,
        updatedBy: sess.nickname,
        updatedAt: Date.now(),
      });
    }, 500);
  }, [collabSession?.isDirector, playheadSec, view, selectedCueId, playheadRef]);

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
        setRoomHead(remoteProject);
        // Joining opens the room's episode. The project open so far stays in "Projekty".
        if (!receiveRemote(remoteProject) && remoteProject.cues.length > 0) openProject(remoteProject);
      }
      if (isCreator) {
        // Upload existing local project takes/media right away so joiners can hear them
        void syncRoomMediaNow(session, projectRef.current);
      }
    },
    [syncRoomMediaNow, openProject, receiveRemote, setRoomHead]
  );

  const handleLeaveCollab = useCallback(() => {
    collabChannelRef.current?.disconnect();
    collabChannelRef.current = null;
    saveCollabSession(null);
    setCollabSession(null);
    setGateState('checking');
    setLocalMode(false);
    setGateNotice('Wylogowano — wejdź ponownie nickiem.');
    setCollabStatus('offline');
    setCollabPeers([]);
    setRoomCodeInUrl(null);
    setPendingRoomCode(null);
    setCollabOpen(false);
  }, [setLocalMode]);

  const handleSaveVoiceSample = useCallback(
    async (sample: VoiceSampleRecord, blob?: Blob) => {
      if (sample.audioId && blob) {
        await saveMediaBlob(sample.audioId, blob);
      }
      await saveVoiceSample(sample);
      setVoiceSamples((prev) => {
        const rest = prev.filter((x) => x.id !== sample.id);
        return [sample, ...rest].sort((a, b) => b.createdAt - a.createdAt);
      });
      const sess = collabSessionRef.current;
      if (sess) {
        if (sample.audioId && blob) {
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

  /** Clips "Meet ..." hold the original voice of a character; Casting compares the crew with it. */
  const captureOriginalVoices = useCallback(
    async (clips: Array<{ clip: MeetClip; file: File }>) => {
      const { cutLeadVoice } = await import('./lib/voiceMeasure');
      const ready: string[] = [];
      const failed: string[] = [];
      for (const { clip, file } of clips) {
        const name = PAWS_ROSTER.find((c) => c.key === clip.characterKey)?.name ?? clip.characterKey;
        const current = voiceSamplesRef.current.find((s) => s.kind === 'character_ref' && s.characterKey === clip.characterKey);
        // A sample someone chose by hand is better than an automatic cut.
        if (current && !current.notes?.startsWith('Auto')) continue;
        try {
          const others = voiceSamplesRef.current.flatMap((s) =>
            s.kind === 'character_ref' && s.characterKey !== clip.characterKey && s.features.voiceprint ? [s.features.voiceprint] : []
          );
          const voice = await cutLeadVoice(file, undefined, others);
          if (!voice) throw new Error('brak wyraźnego głosu');
          const { wav, ...measured } = voice;
          const session = collabSessionRef.current;
          await handleSaveVoiceSample(
            {
              id: current?.id ?? uid('cref'),
              roomId: session?.roomId,
              kind: 'character_ref',
              subjectName: name,
              characterKey: clip.characterKey,
              audioId: `ref_${uid('a')}`,
              mimeType: 'audio/wav',
              ...measured,
              uploadedBy: session?.nickname ?? 'Ja',
              notes: `Auto z filmu ${file.name}`,
              createdAt: Date.now(),
            },
            wav
          );
          ready.push(name);
        } catch (e) {
          console.warn('Original voice', file.name, e);
          failed.push(name);
        }
      }
      if (ready.length > 0) notify(`Oryginalne głosy w Castingu: ${ready.join(', ')}. Odsłuchaj je, zanim obsadzicie role.`, 'ok');
      if (failed.length > 0) notify(`Nie udało się wyciąć głosu: ${failed.join(', ')}. Wgraj czysty fragment w Castingu.`, 'warn');
    },
    [handleSaveVoiceSample, notify]
  );

  const handleDeleteVoiceSample = useCallback(
    async (sampleId: string) => {
      const target = voiceSamples.find((s) => s.id === sampleId);
      const nick = collabSessionRef.current?.nickname || loadSavedNickname();
      if (target && !canDeleteSample(nick, target)) {
        notify(ACCESS_DENIED, 'warn');
        return;
      }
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
      notify(`Zaktualizowano obsadę (${assignments.length} ról z castingu).`, 'ok');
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

      return {
        ...prev,
        targetLufs: -14,
        characters: nextChars,
        music: {
          ...prev.music,
          duckingEnabled: prev.music.id !== 'none' ? true : prev.music.duckingEnabled,
          duckAmountDb: prev.music.id !== 'none' ? Math.max(prev.music.duckAmountDb, 12) : prev.music.duckAmountDb,
        },
      };
    });
    clearVoiceCache();
    mixCacheRef.current = null;
    notify('Auto-Mastering gotowy: wyrównano poziomy aktorów, cel −14 LUFS!', 'ok');
  }, [commitProject, notify, mixCacheRef]);

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) ?? null,
    [project.cues, selectedCueId]
  );

  const deferredProject = useDeferredValue(project);
  const qaIssues = useMemo(() => runProjectQa(deferredProject), [deferredProject]);
  const qaErrorCount = useMemo(() => qaIssues.filter((i) => i.severity === 'error').length, [qaIssues]);
  const qaWarnCount = useMemo(() => qaIssues.filter((i) => i.severity === 'warn').length, [qaIssues]);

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

  const selectTake = useCallback(
    (cueId: string, takeId: string) => {
      const cue = projectRef.current.cues.find((c) => c.id === cueId);
      if (!cue) return;
      const { activeTakeId, trimStart, trimEnd } = withTake(cue, takeId);
      updateCue(cueId, { activeTakeId, trimStart, trimEnd });
    },
    [updateCue]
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
      const nick = collabSessionRef.current?.nickname || loadSavedNickname();
      if (!canDeleteCue(nick, projectRef.current)) {
        notify(ACCESS_DENIED, 'warn');
        return;
      }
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
      const nick = collabSessionRef.current?.nickname || loadSavedNickname();
      if (!canDeleteCue(nick, projectRef.current)) {
        notify(ACCESS_DENIED, 'warn');
        return;
      }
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

  const removeTake = useCallback(
    (cueId: string, takeId: string) => {
      const nick = collabSessionRef.current?.nickname || loadSavedNickname();
      const current = projectRef.current;
      const cue = current.cues.find((c) => c.id === cueId);
      const take = cue?.takes.find((t) => t.id === takeId);
      const actor = current.characters.find((ch) => ch.id === cue?.characterId)?.actorName;
      if (!take || !canDeleteTake(nick, current, take, actor)) {
        notify(ACCESS_DENIED, 'warn');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const rest = c.takes.filter((t) => t.id !== takeId);
          const next = { ...c, takes: rest, updatedAt: Date.now() };
          return c.activeTakeId === takeId ? withTake(next, rest[rest.length - 1]?.id) : next;
        }),
      }));
      clearVoiceCache();
    },
    [commitProject, notify],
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

  // Older copies of the Pilot gave some lines to the wrong characters.
  useEffect(() => {
    const next = fixPilotSpeakers(project);
    if (next === project) return;
    setProject(next);
    notify('Poprawiono, kto mówi które kwestie w Pilocie.', 'ok');
  }, [project, setProject, notify]);

  // The first drafts of the "Meet ..." clips had guessed times. Replace them with lines set by the film.
  // Recordings from that draft — and the best (or only) personal attempt — stay on the main project.
  useEffect(() => {
    const scripted = withMeetScript(project);
    const kids = projects.filter(
      (p) => p.id !== scripted.id && (p.auditionOf === scripted.id || parseAuditionId(p.id)?.parentId === scripted.id)
    );
    const hydrated = scripted.auditionOf ? scripted : hydrateMainFromAttempts(scripted, kids);
    const next = withMainTakesOnProject(hydrated);
    if (next === project) return;
    setProject(next);
    setProjects((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    if (scripted !== project) {
      setSelectedCueId(next.cues[0]?.id ?? null);
      setSelectedCueIds(next.cues[0] ? [next.cues[0].id] : []);
      notify(`Kwestie są teraz ustawione według filmu (${next.cues.length}).`, 'ok');
    } else if (hydrated !== scripted) {
      notify('Najlepsza (albo jedyna) próba jest teraz głównym dubbingiem.', 'ok');
    }
  }, [project, projects, setProject, notify]);

  const handleImportVideo = useCallback(
    async (file: File) => {
      if (videoUploadBusyRef.current) {
        notify('Poczekaj, aż skończy się wgrywanie. Możesz dalej pracować w studiu.', 'info');
        return;
      }
      videoUploadBusyRef.current = true;
      const job = (stage: string, percent: number): VideoUploadJob => ({
        name: file.name,
        stage,
        percent,
        done: 0,
        total: 1,
      });
      setVideoUpload(job('Zaczynam…', 2));
      try {
        const isAudioOnly =
          file.type.startsWith('audio/') ||
          (/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(file.name) && !file.type.startsWith('video/'));

        if (isAudioOnly) {
          setVideoUpload(job('Zapisuję audio…', 20));
          const id = uid('aud-src');
          await saveMediaBlob(id, file);
          setVideoUpload(job('Odczytuję dźwięk…', 55));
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

        const video = await importVideoFile(file, null, (p) => setVideoUpload(job(p.stage, p.percent)));
        const isLargeVideo = file.size > 120 * 1024 * 1024;
        stopPlayback();
        mixCacheRef.current = null;
        if (projectRef.current.video.videoId) evictDecodedMedia(projectRef.current.video.videoId);
        commitProject((prev) => withKnownBroadcast(withVideo(prev, video), file.name));
        clearVoiceCache();
        setAutoDubFile(file);
        const onlyHere = Boolean(collabSessionRef.current && file.size > MAX_ROOM_FILE_BYTES);
        if (onlyHere) {
          const note = localOnlyFilmNotice(file.name, matchPawsFilm(file.name)?.shareLabel);
          notify(note.text, note.tone);
        } else {
          notify(`Wgrano ${file.name} (${video.durationSec.toFixed(1)} s).`, 'ok');
          void uploadAndBroadcastAudio(video.videoId, file, 'original', file.name, video.durationSec);
        }

        let alignedTrailer = false;
        const canScanSubs = !isLargeVideo || file.size <= 350 * 1024 * 1024;
        if (canScanSubs) {
          const scanResult = await detectEmbeddedSubtitles(file, file.name).catch(() => null);
          if (scanResult) setAutoDubScan(scanResult);
          if (scanResult && scanResult.cues.length > 0) {
            const timed = timeTrailer(projectRef.current, heardFromCaptions(scanResult.cues));
            if (timed) {
              commitProject(() => timed);
              alignedTrailer = true;
              notify('Kwestie są tam, gdzie się je słyszy w Twoim filmie.', 'ok');
            } else if (!isTrailerScript(projectRef.current)) {
              notify(`Wykryto ${scanResult.cues.length} napisów w MP4 — kliknij „Napisy (+${scanResult.cues.length})” na pasku wideo.`, 'info');
            }
          }
        }
        if (hasDraftTimes(projectRef.current) && !alignedTrailer) {
          setAutoDubAuto(true);
          setAutoDubOpen(true);
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się wczytać pliku wideo.', 'warn');
      } finally {
        videoUploadBusyRef.current = false;
        setVideoUpload(null);
      }
    },
    [commitProject, notify, stopPlayback, mixCacheRef, uploadAndBroadcastAudio]
  );
  /** The newest copy of a project: local edits merged with what the crew has. */
  const loadLatestProject = useCallback(
    async (id: string): Promise<DubbingProject> => {
      const session = collabSessionRef.current;
      const got = session ? await fetchRoomProject(session, id).catch(() => null) : null;
      const local = findLocalProject(id);
      if (got?.project) return local ? mergeIncomingCloudProject(local, got.project) : got.project;
      if (local) return local;
      throw new Error(got?.error ?? 'Nie udało się pobrać projektu. Sprawdź połączenie.');
    },
    [findLocalProject]
  );

  const openTrailerProject = useCallback(async () => {
    const isTrailer = (id: string, code?: string | null, series?: string | null) =>
      id === PAWS_TRAILER_PROJECT_ID || (series === 'paws-of-purity' && code === 'TRAILER');
    const id =
      roomProjects.find((p) => isTrailer(p.project_id, p.episode_code, p.series_id))?.project_id ??
      projects.find((p) => isTrailer(p.id, p.episodeCode, p.seriesId))?.id;
    try {
      const target = id ? await loadLatestProject(id) : createPawsTrailerProject();
      if (openProject(target, { view: 'studio' })) notify(id ? `Otwarto „${target.title}”.` : `Utworzono „${target.title}”.`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Nie udało się otworzyć zwiastuna.', 'warn');
    }
  }, [projects, roomProjects, loadLatestProject, openProject, notify]);

  const roomPicturesRef = useRef(new Map<string, string[]>());
  const loadRoomPictures = useCallback(async (id: string): Promise<string[]> => {
    const known = roomPicturesRef.current.get(id);
    if (known) return known;
    const session = collabSessionRef.current;
    const got = session ? await fetchRoomProject(session, id).catch(() => null) : null;
    const pictures = projectPictures(got?.project?.video);
    if (pictures.length > 0) roomPicturesRef.current.set(id, pictures);
    return pictures;
  }, []);

  /** Edit any project, open or not, and send it to the room. */
  const changeProject = useCallback(
    async (base: DubbingProject, change: (p: DubbingProject) => DubbingProject): Promise<DubbingProject> => {
      let next: DubbingProject;
      if (projectRef.current.id === base.id) {
        commitProject(change);
        next = projectRef.current;
      } else {
        next = stampProjectChanges(base, change(base));
        await saveProject(next);
        setProjects((prev) => (prev.some((p) => p.id === next.id) ? prev.map((p) => (p.id === next.id ? next : p)) : [next, ...prev]));
      }
      if (collabSessionRef.current) await syncNow(next);
      return next;
    },
    [commitProject, syncNow]
  );

  /** Each video becomes a project. "Meet ..." clips join the project of that character when it already exists. */
  const handleUploadVideos = useCallback(
    async (picked: File[], dest?: VideoDropDest) => {
      if (videoUploadBusyRef.current) {
        notify('Poczekaj, aż skończy się wgrywanie. Możesz dalej pracować w studiu.', 'info');
        return;
      }
      if (activeMicRef.current) {
        notify('Najpierw zakończ nagrywanie, potem wgraj filmy.', 'warn');
        return;
      }
      const files = picked.filter(isVideoFile);
      if (files.length < picked.length) notify('Pominięto pliki, które nie są filmami.', 'warn');
      if (files.length === 0) return;

      videoUploadBusyRef.current = true;
      const session = collabSessionRef.current;
      const failed: string[] = [];
      const onlyHere: string[] = [];
      const notSent: string[] = [];
      const meetClips: Array<{ clip: MeetClip; file: File }> = [];
      let last: DubbingProject | null = null;
      let added = 0;
      try {
        const listed = session ? await listRoomProjects(session).catch(() => null) : null;
        const inRoom = listed?.ok ? listed.projects : session ? roomProjects : [];
        for (const [index, file] of files.entries()) {
          setVideoUpload({
            done: index,
            total: files.length,
            name: file.name,
            stage: 'Zaczynam…',
            percent: importBatchPercent(index, files.length, 2),
          });
          try {
            const clip = matchMeetClip(file.name);
            const paws = matchPawsFilm(file.name);
            const cav = matchCavFilm(file.name, dest?.seriesId === CAV_SERIES_ID);
            const gov = matchGameoverseFilm(file.name, dest?.seriesId === GAMEOVERSE_SERIES_ID);
            const slot =
              dest?.episodeCode && dest.seriesId
                ? PROJECT_FOLDERS.find((f) => f.id === dest.seriesId)?.slots.find((s) => s.episodeCode === dest.episodeCode)
                : undefined;
            const known = clip ?? paws ?? cav ?? gov ?? (slot ? { projectId: slot.projectId, episodeCode: slot.episodeCode, create: slot.create } : null);
            const seriesId = clip || paws ? 'paws-of-purity' : cav ? CAV_SERIES_ID : gov ? GAMEOVERSE_SERIES_ID : dest?.seriesId;
            let base: DubbingProject | null = null;
            if (known) {
              const stored = await loadAllProjects();
              const existing =
                inRoom.find((p) => p.project_id === known.projectId || (seriesId && p.series_id === seriesId && p.episode_code === known.episodeCode))?.project_id ??
                stored.find((p) => p.id === known.projectId || (seriesId && p.seriesId === seriesId && p.episodeCode === known.episodeCode))?.id;
              const storedCopy = stored.find((p) => p.id === existing);
              base = existing
                ? await loadLatestProject(existing).catch((e) => {
                    if (storedCopy) return storedCopy;
                    throw e;
                  })
                : clip
                  ? createMeetProject(clip, catalogState.castBindings['paws-of-purity'])
                  : paws
                    ? paws.create()
                    : cav
                      ? cav.create()
                      : gov
                        ? gov.create()
                        : slot!.create();
            }
            const video = await importVideoFile(file, null, (p) => {
              setVideoUpload({
                done: index,
                total: files.length,
                name: file.name,
                stage: p.stage,
                percent: importBatchPercent(index, files.length, p.percent),
              });
            });
            base ??= createBlankProject(titleFromFileName(file.name));
            if (projectRef.current.id === base.id) {
              stopPlayback();
              mixCacheRef.current = null;
              clearVoiceCache();
            }
            last = await changeProject(base, (p) => {
              const next = withKnownBroadcast(withVideo(p, video), file.name);
              if (seriesId && !next.seriesId) {
                const folder = PROJECT_FOLDERS.find((f) => f.id === seriesId);
                return { ...next, seriesId, seriesTitle: folder?.title ?? next.seriesTitle };
              }
              return next;
            });
            if (isTrailerScript(last)) {
              const scan = await detectEmbeddedSubtitles(file, file.name).catch(() => null);
              const timed = scan?.cues.length ? timeTrailer(last, heardFromCaptions(scan.cues)) : null;
              if (timed) last = await changeProject(timed, () => timed);
            }
            added += 1;
            if (clip) meetClips.push({ clip, file });
            if (!session) continue;
            if (file.size > MAX_ROOM_FILE_BYTES) {
              onlyHere.push(file.name);
              continue;
            }
            const sent = await uploadRoomAudio(session, video.videoId, file, { kind: 'original', label: file.name, durationSec: video.durationSec });
            if (sent.ok) {
              uploadedMediaIdsRef.current.add(video.videoId);
              collabChannelRef.current?.broadcastMediaUploaded(video.videoId, 'original', file.name, session.nickname);
            } else notSent.push(file.name);
          } catch (e) {
            failed.push(`${file.name} (${e instanceof Error ? e.message : 'błąd pliku'})`);
          }
        }
        if (session) await refreshRoomLists(session);
      } finally {
        videoUploadBusyRef.current = false;
        setVideoUpload(null);
      }
      if (added > 0) notify(added === 1 ? 'Film jest w Projektach.' : `Filmy w Projektach: ${added}. Wybierz, od którego zaczynacie.`, 'ok');
      if (onlyHere.length > 0) {
        const yt = onlyHere.map((n) => matchPawsFilm(n)?.shareLabel).find(Boolean);
        const note = localOnlyFilmNotice(onlyHere.join(', '), yt);
        notify(note.text, note.tone);
      }
      if (notSent.length > 0) notify(`Nie wysłano do ekipy: ${notSent.join(', ')}. Otwórz projekt, żeby spróbować ponownie.`, 'warn');
      if (failed.length > 0) notify(`Nie udało się wgrać: ${failed.join(', ')}.`, 'warn');
      if (meetClips.length > 0) {
        notify('Wycinam oryginalne głosy z filmów. Nie zamykaj karty, dam znać, gdy będą gotowe.', 'info');
        void captureOriginalVoices(meetClips);
      }
      if (files.length === 1 && last) {
        const opened = openProject(projectRef.current.id === last.id ? projectRef.current : last, { view: 'studio' });
        // The film is here, so its lines can be put where they are said.
        if (opened && hasDraftTimes(last)) {
          setAutoDubFile(files[0]);
          setAutoDubAuto(true);
          setAutoDubOpen(true);
        }
      }
    },
    [roomProjects, catalogState.castBindings, loadLatestProject, changeProject, refreshRoomLists, notify, openProject, stopPlayback, mixCacheRef, captureOriginalVoices]
  );

  const handleOpenFolderSlot = useCallback(
    async (slot: FolderSlot) => {
      try {
        const local = findLocalProject(slot.projectId);
        if (local) {
          openProject(local, { view: 'studio' });
          return;
        }
        try {
          const fromRoom = await loadLatestProject(slot.projectId);
          if (openProject(fromRoom, { view: 'studio' })) notify(`Otwarto „${fromRoom.title}”.`, 'ok');
          return;
        } catch {
          /* not in the room yet */
        }
        const created = slot.create();
        await saveProject(created);
        if (openProject(created, { view: 'studio' })) {
          notify(`Otwarto „${created.title}”. Wgraj MP4, gdy będziesz mieć plik.`, 'ok');
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się otworzyć projektu.', 'warn');
      }
    },
    [findLocalProject, loadLatestProject, openProject, notify]
  );

  /** A film from a link becomes a project of its own, and its lines are translated and laid out by themselves. */
  const addYouTubeFilm = useCallback(
    async (youtubeId: string | null, film: Pick<YouTubeDownload, 'title' | 'video' | 'roomCopy' | 'audio' | 'captions'>) => {
      if (activeMicRef.current) throw new Error('Najpierw zakończ nagrywanie, potem dodaj film.');
      const session = collabSessionRef.current;
      // The same link again joins the project it already has.
      const pawsId = youtubeId ? pawsProjectIdOfYouTube(youtubeId) : undefined;
      const known = youtubeId
        ? (projects.find((p) => p.video.youtubeId === youtubeId)?.id ?? roomProjects.find((r) => r.project_id === pawsId)?.project_id)
        : undefined;
      const base = known ? await loadLatestProject(known) : createBlankProject(film.title);
      const ytName = film.video.name || film.title;
      setVideoUpload({ name: ytName, stage: 'Przygotowuję film…', percent: 6, done: 0, total: 1 });
      let video;
      try {
        video = await importVideoFile(film.video, film.audio, (p) => {
          setVideoUpload({ name: ytName, stage: p.stage, percent: p.percent, done: 0, total: 1 });
        });
      } finally {
        setVideoUpload(null);
      }
      if (projectRef.current.id === base.id) {
        stopPlayback();
        mixCacheRef.current = null;
        clearVoiceCache();
      }
      const heard = film.captions?.cues ?? [];
      const saved = await changeProject(base, (p) => {
        const timed = timeTrailer(p, heard) ?? p;
        return withVideo(youtubeId ? { ...timed, video: { ...timed.video, youtubeId, youtubeTitle: film.title, youtubeMuted: true } } : timed, video);
      });
      if (!openProject(projectRef.current.id === saved.id ? projectRef.current : saved, { view: 'studio' })) return;

      if (session) {
        // The crew gets a light copy of a big film, under the same id.
        const full = film.video.size <= MAX_ROOM_FILE_BYTES ? film.video : null;
        const shared = film.video.size <= PART_BYTES ? full : (film.roomCopy ?? full);
        if (shared) void uploadAndBroadcastAudio(video.videoId, shared, 'original', video.fileName, video.durationSec);
        else notify('Film jest za duży, żeby wysłać go ekipie. Zobaczą podgląd z YouTube, a pełny plik dodadzą tym samym linkiem.', 'warn');
        if (video.soundId && film.audio) void uploadAndBroadcastAudio(video.soundId, film.audio, 'original', video.fileName, video.durationSec);
        void refreshRoomLists(session);
      }
      if (saved.cues.length > 0 && !hasDraftTimes(saved)) {
        notify(hasDraftTimes(base) ? 'Film jest w projekcie, a kwestie są ustawione według niego.' : 'Film jest w projekcie. Kwestie zostały bez zmian.', 'ok');
        return;
      }
      setAutoDubFile(film.audio ? new File([film.audio], 'dzwiek.m4a', { type: 'audio/mp4' }) : film.video);
      setAutoDubScan(
        film.captions
          ? {
              container: 'mp4',
              tracks: [{ id: 'youtube', language: film.captions.language, codec: 'YouTube', format: 'unknown', extractable: true, cueCount: film.captions.cues.length }],
              selectedTrackId: 'youtube',
              cues: film.captions.cues,
              note: film.captions.automatic ? 'Automatyczna transkrypcja z YouTube' : 'Napisy z YouTube',
            }
          : null
      );
      setAutoDubAuto(true);
      setAutoDubOpen(true);
    },
    [projects, roomProjects, loadLatestProject, changeProject, openProject, stopPlayback, mixCacheRef, uploadAndBroadcastAudio, refreshRoomLists, notify]
  );
  const youtube = useYouTubeImport(addYouTubeFilm);

  const handleImportBackup = useCallback(
    async (file: File) => {
      try {
        const isZip = file.name.toLowerCase().endsWith('.zip');
        const parsed = isZip ? (await importProjectArchive(file)).project : (JSON.parse(await file.text()) as DubbingProject);
        if (!parsed?.id || !Array.isArray(parsed.cues) || !Array.isArray(parsed.characters)) throw new Error('to nie jest kopia projektu');
        const nick = collabSessionRef.current?.nickname || loadSavedNickname();
        const clean: DubbingProject = { ...parsed, id: uid('proj'), createdAt: Date.now(), updatedAt: Date.now(), createdBy: nick || parsed.createdBy };
        await saveProject(clean);
        if (openProject(clean, { view: 'studio' })) notify(`Wczytano „${clean.title}”.`, 'ok');
        // It is a new project, so this also sends it to the crew.
        void refreshRoomLists();
      } catch (e) {
        notify(`Nie udało się wczytać kopii: ${e instanceof Error ? e.message : 'nieprawidłowy plik'}.`, 'warn');
      }
    },
    [notify, openProject, refreshRoomLists]
  );

  const handleProjectAction = useCallback(
    async (action: ProjectAction, row: ProjectRow) => {
      const session = collabSessionRef.current;
      try {
        if (action === 'delete') {
          const nick = session?.nickname || loadSavedNickname();
          const target = row.local ?? (await loadLatestProject(row.id).catch(() => undefined));
          if (!canManageProject(nick, target ?? { id: row.id }, row.shared && Boolean(session))) {
            throw new Error(ACCESS_DENIED);
          }
          if (activeMicRef.current) throw new Error('Najpierw zakończ nagrywanie.');
          // Edits still waiting to be sent would bring the project back.
          forgetProject(row.id);
          if (session && row.shared) {
            const res = await deleteRoomProject(session, row.id);
            if (!res.ok) throw new Error(res.error ?? 'Nie udało się usunąć projektu u ekipy.');
          }
          if (projectRef.current.id === row.id) {
            // Switch first, so the autosave cannot write the deleted project back.
            const next = projects.find((p) => p.id !== row.id) ?? createBlankProject('Nowy projekt');
            if (!openProject(next, { discardCurrent: true })) return;
          }
          await deleteProjectById(row.id);
          setProjects((prev) => prev.filter((p) => p.id !== row.id));
          setRoomProjects((prev) => prev.filter((p) => p.project_id !== row.id));
          notify(`Usunięto „${row.title}”.`, 'info');
          return;
        }
        if ((action === 'open' || action === 'history') && row.id === projectRef.current.id) {
          if (action === 'open') setProjectsOpen(false);
          else setHistoryOpen(true);
          return;
        }
        const latest = await loadLatestProject(row.id);
        if (action === 'open' || action === 'history') {
          await saveProject(latest);
          if (!openProject(latest)) return;
          if (action === 'open') setProjectsOpen(false);
          if (action === 'history') setHistoryOpen(true);
          if (session) void syncRoomMediaNow(session, latest);
        } else if (action === 'duplicate') {
          const now = Date.now();
          const copy: DubbingProject = {
            ...structuredClone(latest),
            id: uid('proj'),
            title: `${latest.title} (kopia)`,
            createdAt: now,
            updatedAt: now,
            createdBy: session?.nickname || loadSavedNickname() || latest.createdBy,
            auditionOf: undefined,
            auditionBy: undefined,
          };
          await saveProject(copy);
          setProjects((prev) => [copy, ...prev]);
          notify('Zduplikowano projekt.', 'ok');
        } else if (action === 'share') {
          if (!(await syncNow(latest))) throw new Error('Nie udało się wysłać projektu. Spróbuję ponownie po połączeniu.');
          if (session) await syncRoomMediaNow(session, latest);
          await refreshRoomLists();
          notify(`Ekipa ma już „${latest.title}”.`, 'ok');
        } else {
          if (session) for (const item of collectProjectAudioIds(latest)) await downloadSingleRoomAudio(session, item.id);
          const { blob, skippedVideo } = await exportProjectArchive(latest);
          const slug = latest.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'projekt';
          triggerBlobDownload(blob, `${slug}.haraka.zip`);
          notify(skippedVideo ? 'Pobrano kopię bez filmu, bo plik jest za duży.' : 'Pobrano kopię projektu.', 'ok');
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się tego zrobić.', 'warn');
      }
    },
    [projects, forgetProject, openProject, loadLatestProject, syncRoomMediaNow, syncNow, refreshRoomLists, downloadSingleRoomAudio, notify]
  );

  const handleStartAudition = useCallback(
    async (row: ProjectRow) => {
      const name = (collabSessionRef.current?.nickname || loadSavedNickname() || 'Ja').trim();
      try {
        const latest = await loadLatestProject(row.id);
        const rootId = latest.auditionOf ?? rootAuditionId(latest.id);
        const source = rootId === latest.id ? latest : await loadLatestProject(rootId).catch(() => latest);
        const id = auditionProjectId(source.id, name);
        const existing = findLocalProject(id);
        if (existing) {
          if (openProject(existing, { view: 'booth' })) notify(`Twoja próba „${existing.title}”.`, 'ok');
          setProjectsOpen(false);
          return;
        }
        const session = collabSessionRef.current;
        if (session) {
          const fromRoom = await fetchRoomProject(session, id).catch(() => null);
          if (fromRoom?.project) {
            if (openProject(fromRoom.project, { view: 'booth' })) notify(`Twoja próba „${fromRoom.project.title}”.`, 'ok');
            setProjectsOpen(false);
            return;
          }
        }
        const created = createAuditionProject(source, name);
        await saveProject(created);
        if (!openProject(created, { view: 'booth' })) return;
        if (session) {
          if (!(await syncNow(created))) notify('Próba jest u Ciebie. Wyślę ją ekipie, gdy będzie połączenie.', 'info');
          else await refreshRoomLists();
        }
        const label = shortAuditionLabel(meetClipOfProject(source), source.title);
        notify(`To Twoja próba „${label}”. Ranking jest pod nazwą filmu u góry.`, 'ok');
        setProjectsOpen(false);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się otworzyć próby.', 'warn');
      }
    },
    [findLocalProject, loadLatestProject, openProject, syncNow, refreshRoomLists, notify]
  );

  useEffect(() => {
    if (view === 'projects') {
      setView('studio');
      setProjectsOpen(true);
    }
  }, [view]);

  useEffect(() => {
    if (projectsOpen && gateState === 'verified') void refreshRoomLists();
  }, [projectsOpen, gateState, refreshRoomLists]);

  useEffect(() => {
    if (!projectsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProjectsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [projectsOpen]);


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
    }
    if (oldAudId && oldAudId !== oldId) {
      evictDecodedMedia(oldAudId);
    }
    setAutoDubFile(null);
    setAutoDubScan(null);
    notify('Usunięto wideo z projektu.', 'info');
  }, [commitProject, notify, stopPlayback, mixCacheRef]);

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
      if (payload.mode === 'replace' && isTrailerScript(projectRef.current)) {
        const timed = timeTrailer(projectRef.current, heardFromCaptions(payload.cues));
        if (timed) {
          commitProject(() => timed);
          setView('studio');
          notify('Kwestie są ustawione według filmu.', 'ok');
          return;
        }
        notify('Nie udało się ustawić kwestii według Twojego filmu. Zostawiłem gotowy skrypt zwiastuna.', 'warn');
        return;
      }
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
    [commitProject, notify, setPlayheadSec]
  );

  // Command Palette Dispatcher
  /** Restoring is an ordinary edit: it can be undone and it reaches the rest of the crew. */
  const handleRestoreVersion = useCallback(
    async (version: DubbingProject, label: string) => {
      const current = projectRef.current;
      try {
        await saveSnapshot({
          id: uid('snap'),
          projectId: current.id,
          label: `Przed przywróceniem (${label})`,
          createdAt: Date.now(),
          project: JSON.parse(JSON.stringify(current)) as DubbingProject,
        });
      } catch {
        notify('Nie udało się zapisać bieżącej wersji, więc nic nie zmieniono.', 'warn');
        return;
      }
      if (projectRef.current.id !== current.id) return;
      commitProject((p) => buildRestoredProject(p, version));
      clearVoiceCache();
      setHistoryOpen(false);
      notify(`Przywrócono wersję: ${label}.`, 'ok');
      const session = collabSessionRef.current;
      if (session) void syncRoomMediaNow(session, projectRef.current);
    },
    [commitProject, notify, syncRoomMediaNow]
  );

  // Escape closes the topmost light dialog. Export and Auto-Dub stay open: they may be working.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const dialogs: Array<[boolean, () => void]> = [
        [historyOpen, () => setHistoryOpen(false)],
        [helpOpen, () => setHelpOpen(false)],
        [inboxOpen, () => setInboxOpen(false)],
        [collabOpen, () => setCollabOpen(false)],
        [mobileInspectorOpen, () => setMobileInspectorOpen(false)],
      ];
      dialogs.find(([isOpen]) => isOpen)?.[1]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyOpen, helpOpen, inboxOpen, collabOpen, mobileInspectorOpen]);

  const handlePaletteCommand = useCallback(
    (cmdId: string) => {
      switch (cmdId) {
        case 'playback.toggle':
          togglePlay();
          break;
        case 'playback.loop':
          setLoopCue((v) => !v);
          break;
        case 'playback.listenOriginal':
          setAbOriginalMode((prev) => {
            const next = !prev;
            notify(next ? 'Odsłuch: oryginał filmu' : 'Odsłuch: dubbing', 'info');
            return next;
          });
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
        case 'view.tasks':
          setView('tasks');
          break;
        case 'project.history':
          setHistoryOpen(true);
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
        case 'project.openTrailer':
          void openTrailerProject();
          break;
        case 'project.snapshot': {
          const label = `Wersja z ${new Date().toLocaleTimeString('pl-PL')}`;
          const snap: ProjectSnapshot = {
            id: uid('snap'),
            projectId: projectRef.current.id,
            label,
            createdAt: Date.now(),
            project: JSON.parse(JSON.stringify(projectRef.current)),
          };
          void saveSnapshot(snap).then(() => notify(`Zapisano: ${label}.`, 'ok'));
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
        case 'inspector.mixer':
          setView('studio');
          setInspectorTab('mixer');
          break;
        case 'inspector.sfx':
          setView('studio');
          setInspectorTab('sfx');
          break;
        case 'project.discordBot':
          setView('discord');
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
      openTrailerProject,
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
      if (target.modal === 'export') setExportOpen(true);
      else if (target.modal === 'qa') {
        setHelpTab('qa');
        setHelpOpen(true);
      } else if (target.modal === 'teleprompter') setTeleprompterOpen(true);
      else if (target.modal === 'palette') setPaletteOpen(true);
      else if (target.modal === 'trailer') void openTrailerProject();
    },
    [openTrailerProject]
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
        const label = `Wersja z ${new Date().toLocaleTimeString('pl-PL')}`;
        const snap: ProjectSnapshot = {
          id: uid('snap'),
          projectId: projectRef.current.id,
          label,
          createdAt: Date.now(),
          project: JSON.parse(JSON.stringify(projectRef.current)),
        };
        void saveSnapshot(snap).then(() => notify(`Zapisano: ${label}.`, 'ok'));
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
      <div className="flex h-screen items-center justify-center bg-[var(--bg-root)] text-sm text-[var(--text-secondary)]">
        Ładowanie Haraka Studio…
      </div>
    );
  }

  if (!collabSession && !localMode) {
    return (
      <RoomAccessGate
        notice={gateNotice}
        onUnlock={(sess, remoteProj) => void handleCollabConnected(sess, remoteProj, false)}
        onWorkLocally={() => setLocalMode(true)}
      />
    );
  }

  if (collabSession && gateState === 'checking') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-root)] px-4 text-center text-[var(--text-primary)]">
        <img
          src="./haraka-logo.jpg"
          alt="Haraka Studio"
          className="h-14 w-14 rounded-full border border-overlay/25 object-cover shadow-[0_0_24px_rgba(0,0,0,0.55)]"
        />
        <p className="text-sm font-medium text-[var(--text-secondary)]">Weryfikuję dostęp do Haraka Studio…</p>
      </div>
    );
  }

  if (collabSession && gateState === 'error') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-[var(--bg-root)] px-4 text-center text-[var(--text-primary)]">
        <img
          src="./haraka-logo.jpg"
          alt="Haraka Studio"
          className="h-14 w-14 rounded-full border border-overlay/25 object-cover"
        />
        <div className="max-w-sm space-y-1">
          <h1 className="font-display text-lg font-bold text-[var(--text-primary)]">Nie udało się zweryfikować dostępu</h1>
          <p className="text-xs text-[var(--text-secondary)]">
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
            className="rounded-xl bg-[var(--text-primary)] px-4 py-2 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105"
          >
            Spróbuj ponownie
          </button>
          <button
            type="button"
            onClick={handleLeaveCollab}
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Wejdź ponownie
          </button>
        </div>
      </div>
    );
  }

  const shellProps = {
    project,
    view,
    onViewChange: (next: StudioView) => {
      if (next === 'projects') {
        setProjectsOpen(true);
        return;
      }
      setView(next);
    },
    theme,
    onToggleTheme: toggleTheme,
    saveStatus,
    syncStatus,
    syncError,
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
    onOpenProjects: () => setProjectsOpen((v) => !v),
    projectsOpen,
    onOpenDiscordBot: () => setView('discord'),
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
        {projectsOpen && (
          <>
            <button
              type="button"
              aria-label="Zamknij listę filmów"
              className="fixed inset-0 z-[55] bg-black/50"
              onClick={() => setProjectsOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Filmy"
              className="animate-drawer-in fixed inset-y-0 right-0 z-[60] flex w-full max-w-md flex-col border-l border-overlay/15 bg-[var(--bg-card)] shadow-[-24px_0_80px_rgba(0,0,0,0.55)]"
            >
              <div className="flex min-h-0 flex-1 flex-col">
                <Suspense fallback={<p className="p-6 text-sm text-[var(--text-secondary)]">Ładowanie filmów…</p>}>
                  <ProjectsView
                    variant="panel"
                    onClose={() => setProjectsOpen(false)}
                    projects={projects}
                    roomProjects={roomProjects}
                    currentProject={project}
                    inRoom={Boolean(collabSession)}
                    loading={roomListLoading}
                    upload={videoUpload}
                    youtube={{
                      progress: youtube.progress,
                      error: youtube.error,
                      helper: youtube.helper,
                      onStart: youtube.start,
                      onCancel: youtube.cancel,
                      onFile: (file, link) => {
                        addYouTubeFilm(extractYouTubeVideoId(link), { title: titleFromFileName(file.name), video: file, roomCopy: null, audio: null, captions: null }).catch((e) =>
                          notify(e instanceof Error ? e.message : 'Nie udało się dodać filmu.', 'warn')
                        );
                      },
                    }}
                    onUploadVideos={(files, dest) => void handleUploadVideos(files, dest)}
                    onOpenFolderSlot={(slot) => {
                      setProjectsOpen(false);
                      void handleOpenFolderSlot(slot);
                    }}
                    onCreate={() => {
                      const day = new Date().toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
                      const nick = collabSessionRef.current?.nickname || loadSavedNickname();
                      setProjectsOpen(false);
                      openProject(createBlankProject(`Projekt z ${day}`, nick), { view: 'studio' });
                    }}
                    onImportBackup={(file) => void handleImportBackup(file)}
                    onAction={handleProjectAction}
                    loadPictures={loadRoomPictures}
                    actorName={collabSession?.nickname || loadSavedNickname() || 'Ja'}
                    samples={voiceSamples}
                    onStartAudition={handleStartAudition}
                    onRename={async (row, title) => {
                      try {
                        const nick = collabSessionRef.current?.nickname || loadSavedNickname();
                        const latest = await loadLatestProject(row.id);
                        if (!canManageProject(nick, latest, row.shared && Boolean(collabSessionRef.current))) {
                          throw new Error(ACCESS_DENIED);
                        }
                        await changeProject(latest, (p) => ({ ...p, title }));
                        await refreshRoomLists();
                      } catch (e) {
                        notify(e instanceof Error ? e.message : 'Nie udało się zmienić nazwy.', 'warn');
                      }
                    }}
                    onMediaCleaned={clearHistory}
                  />
                </Suspense>
              </div>
            </div>
          </>
        )}
        {videoUpload && <MediaImportBanner job={videoUpload} />}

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
            <div className="studio-island theme-dark flex min-h-0 flex-col overflow-hidden">
            <StageMonitor
              project={project}
              videoUrl={videoUrl}
              onVideoError={handleVideoError}
              playheadSec={playheadSec}
              totalDurationSec={totalDurationSec}
              isPlaying={isPlaying || isRolling}
              silent={isRolling}
              isBuffering={isBuffering}
              isRecording={isRecording}
              recSec={recSec}
              micLevel={micLevel}
              loopCue={loopCue}
              playbackRate={isRolling ? 1 : playbackRate}
              selectedCue={selectedCue}
              inspectorOpen={inspectorOpen}
              onToggleInspector={() => setInspectorOpen((v) => !v)}
              onOpenMobileInspector={() => setMobileInspectorOpen(true)}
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
              onImportVideos={(files) => void handleUploadVideos(files)}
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
                  notify(next ? 'Odsłuch: oryginał filmu' : 'Odsłuch: dubbing', 'info');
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

            <div
              className={`studio-island min-h-0 overflow-hidden ${
                inspectorOpen ? 'lg:block' : 'lg:hidden'
              } ${
                mobileInspectorOpen ? 'fixed inset-2 z-40 flex flex-col' : 'hidden'
              }`}
            >
              {mobileInspectorOpen && (
                <div className="flex shrink-0 items-center justify-between border-b border-overlay/[0.06] bg-[var(--bg-panel)] px-3 py-2 lg:hidden">
                  <span className="text-xs font-bold text-[var(--text-primary)]">Kwestia i dźwięk</span>
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="rounded-lg bg-overlay/[0.08] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]"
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
                onAutoMasterScene={handleAutoMasterScene}
                onSelectTake={(cueId, takeId) => {
                  selectTake(cueId, takeId);
                  clearVoiceCache();
                }}
                onDeleteTake={removeTake}
                onPreviewCue={previewCue}
                playheadSec={playheadSec}
                onScrub={handleScrub}
                onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
                onUpdateMusic={(patch) => {
                  commitProject((p) => ({ ...p, music: { ...p.music, ...patch } }));
                  clearVoiceCache();
                }}
                onUpdateOrig={(patch) => commitProject((p) => ({ ...p, originalAudio: { ...p.originalAudio, ...patch } }))}
                background={background}
                onMakeBackground={makeBackgroundNow}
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
            <div className="h-1 w-12 rounded-full bg-overlay/[0.12] transition group-hover:w-20 group-hover:bg-[var(--accent)]" />
          </div>

          {/* Bottom Bento Island: Multi-Track Timeline */}
          <div className="studio-island shrink-0 overflow-hidden" style={{ height: timelineHeight }}>
            <MultiTrackTimeline
              project={project}
              totalDurationSec={totalDurationSec}
              playheadSec={playheadSec}
              isPlaying={isPlaying || isRolling}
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
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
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
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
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
            onJumpToNextUnrecorded={(charId) => jumpNextUnrecorded(charId)}
            onOpenCasting={() => setView('casting')}
          />
          </Suspense>
        </div>
      )}

      {view === 'booth' && (
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-[var(--bg-root)] text-xs text-[var(--text-secondary)]">
                Ładowanie Kabiny Aktora…
              </div>
            }
          >
            <BoothView
              project={project}
              videoUrl={videoUrl}
              onVideoError={handleVideoError}
              selectedCueId={selectedCueId}
              isRecording={isRecording}
              isRolling={isRolling}
              playheadSec={playheadSec}
              recSec={recSec}
              micLevel={micLevel}
              peers={collabPeers}
              commentAuthor={collabSession?.nickname || loadSavedNickname() || 'Aktor'}
              adrCountInEnabled={adrCountInEnabled}
              onToggleAdrCountIn={() => setAdrCountInEnabled((v) => !v)}
              adrCountdown={adrCountdown}
              onSelectCue={(id) => {
                setSelectedCueId(id);
                const cue = projectRef.current.cues.find((c) => c.id === id);
                if (cue) setPlayheadSec(cue.startSec);
              }}
              onToggleRecord={(cueId) => toggleRecordForCue(cueId)}
              onPrepareCuePreview={prepareCuePreview}
              onStopPreview={stopPreview}
              onPrepareOriginalWindow={prepareOriginalWindow}
              onUpdateCue={updateCue}
              onSelectTake={(cueId, takeId) => {
                selectTake(cueId, takeId);
                clearVoiceCache();
              }}
              onDeleteTake={removeTake}
              onClearCharacterTakes={(characterId) => {
                const nick = collabSessionRef.current?.nickname || loadSavedNickname();
                if (!canClearCharacterTakes(nick, projectRef.current)) {
                  notify(ACCESS_DENIED, 'warn');
                  return;
                }
                const name = projectRef.current.characters.find((c) => c.id === characterId)?.name ?? 'tej roli';
                let removed = 0;
                commitProject((prev) => {
                  const next = clearCharacterTakes(prev, characterId);
                  removed = next.removed;
                  return next.project;
                });
                clearVoiceCache();
                if (!removed) notify(`Brak dubli do usunięcia (${name}).`, 'info');
                else notify(`Usunięto ${removed} ${removed === 1 ? 'dubel' : 'dubli'} roli ${name}.`, 'ok');
              }}
              onImportVideo={handleImportVideo}
              onExit={() => setView('studio')}
              onPlayhead={setPlayheadSec}
            />
          </Suspense>
        </div>
      )}

      {view === 'tasks' && (
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <TasksView
              project={project}
              nickname={collabSession?.nickname || loadSavedNickname()}
              selectedCueId={selectedCueId}
              onSelectCue={setSelectedCueId}
              onOpenInBooth={(cueId) => {
                setSelectedCueId(cueId);
                const cue = projectRef.current.cues.find((c) => c.id === cueId);
                if (cue) setPlayheadSec(cue.startSec);
                setView('booth');
              }}
              onPreviewTake={previewCue}
              onPlayOriginal={handlePlayOriginalWindow}
              onUpdateCue={(cueId, patch) => {
                updateCue(cueId, patch);
                if (patch.activeTakeId) clearVoiceCache();
              }}
              onUpdateCharacter={(charId, patch) =>
                commitProject((p) => ({
                  ...p,
                  characters: p.characters.map((ch) => (ch.id === charId ? { ...ch, ...patch } : ch)),
                }))
              }
              onOpenHistory={() => setHistoryOpen(true)}
            />
          </Suspense>
        </div>
      )}

      {view === 'casting' && (
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-[var(--bg-root)] text-xs text-[var(--text-secondary)]">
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
                notify(`Zapisano ${Object.keys(bindings).length} ról w stałej obsadzie.`, 'ok');
              }}
              onNotify={notify}
            />
          </Suspense>
        </div>
      )}

      {view === 'discord' && (
        <div className="studio-island min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={<p className="p-6 text-sm text-[var(--text-secondary)]">Ładowanie…</p>}>
            <DiscordView currentProject={project} onNotify={notify} />
          </Suspense>
        </div>
      )}

      {/* Mobile Bottom Dock (< md) */}
      <StudioMobileNav view={view} onViewChange={shellProps.onViewChange} />
      </div>

      {historyOpen && (
        <Suspense fallback={null}>
          <HistoryModal
            project={project}
            session={collabSession}
            onClose={() => setHistoryOpen(false)}
            onRestore={handleRestoreVersion}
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

      {teleprompterOpen && (
        <Suspense fallback={null}>
          <TeleprompterModal
            open={teleprompterOpen}
            project={project}
            onClose={() => setTeleprompterOpen(false)}
            onApplySegments={async (segments) => {
              for (const seg of segments) {
                await attachTakeToCue(seg.cueId, seg.blob, 'continuous', seg.name, true);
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
              await attachTakeToCue(targetId, blob, 'scratchpad', label, true);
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
            background={background}
            onMakeBackground={makeBackgroundNow}
            mediaRevision={mediaRevision}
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
            auto={autoDubAuto}
            onClose={() => {
              setAutoDubOpen(false);
              setAutoDubAuto(false);
            }}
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
              if (issue.code === 'TOO_LONG_LINE' || issue.code === 'WHITESPACE_ISSUE') {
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

      <ToastBar toasts={toasts} onDismiss={dismissToast} onDismissAll={dismissAll} />
    </div>
  );
}

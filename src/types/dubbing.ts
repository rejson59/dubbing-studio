export type AspectRatio = '16:9' | '9:16';

export type SubtitleStyle = 'classic' | 'shorts-pop' | 'bubble' | 'cinema' | 'none';

export type CueEmotion =
  | 'neutral'
  | 'happy'
  | 'angry'
  | 'shock'
  | 'sad'
  | 'whisper'
  | 'sarcastic'
  | 'panic'
  | 'laugh'
  | 'serious';

export type CueReviewStatus = 'todo' | 'review' | 'retake' | 'approved';

export interface CueComment {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  resolved?: boolean;
  updatedAt?: number;
}

export interface DubCharacter {
  id: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  avatarUrl?: string;
  demoPitchHz: number;
  muted: boolean;
  solo: boolean;
  volume: number; // 0 .. 1.5
  pan: number;    // -1 .. 1
  armed: boolean;
  actorName?: string;
  dueDate?: string;     // YYYY-MM-DD, deadline for this role's recordings
  updatedAt?: number;
}

export interface DubTake {
  id: string;
  label: string;        // e.g. "Take 1"
  audioId: string;      // IndexedDB blob key
  durationSec: number;
  waveform: number[];   // 64 normalized bars
  createdAt: number;
  source: 'mic' | 'upload' | 'continuous' | 'scratchpad';
  peakDb?: number;
  /** The part used when this take is active; the start is synchronised with the picture. */
  trimStart?: number;
  trimEnd?: number;
  starred?: boolean;
  restoredAt?: number;  // set when an undo brings a deleted take back
  /** Who recorded this take (room nick). Used so others cannot delete it. */
  recordedBy?: string;
}

export interface DubCue {
  id: string;
  characterId: string;
  text: string;
  textAlt?: string;      // Optional second language track (e.g. EN)
  startSec: number;
  durationSec: number;   // Slot duration on timeline (used if no audio or for subtitle end)
  pauseAfterSec: number;
  emotion: CueEmotion;
  voiceNote?: string;    // Acting direction shown in teleprompter
  collabNote?: string;   // Review/director note
  comments?: CueComment[]; // Threaded director/actor comments synced across collab peers
  reviewStatus?: CueReviewStatus; // Collaborative QA workflow status
  locked?: boolean;
  takes: DubTake[];
  activeTakeId?: string;
  trimStart: number;     // seconds from take start
  trimEnd: number;       // seconds from take start (0 = full end)
  fadeInSec: number;     // 0 .. 1.5
  fadeOutSec: number;    // 0 .. 1.5
  clipGain: number;      // 0.05 .. 4.0
  updatedAt?: number;
}

export type BuiltinSfxId =
  | 'vine-boom'
  | 'whoosh'
  | 'beep-censor'
  | 'pop'
  | 'door-knock'
  | 'radio-static'
  | 'alert'
  | 'rimshot'
  | 'ding';

export interface SfxClip {
  id: string;
  label: string;
  startSec: number;
  durationSec: number;
  volume: number;        // 0 .. 1.5
  sourceType: 'builtin' | 'custom';
  builtinId?: BuiltinSfxId;
  audioId?: string;      // IndexedDB blob key when custom
  waveform?: number[];
  color?: string;
  updatedAt?: number;
}

export type BuiltinBgmId = 'none' | 'lofi' | 'tension' | 'elevator' | 'action' | 'ambient' | 'custom';

export interface MusicConfig {
  id: BuiltinBgmId;
  customAudioId?: string;
  customFileName?: string;
  volume: number;         // 0 .. 1.2
  muted: boolean;
  solo: boolean;
  duckingEnabled: boolean;
  duckAmountDb: number;   // 4 .. 30
  duckAttackSec: number;  // 0.02 .. 0.5
  duckReleaseSec: number; // 0.1 .. 1.2
  loop: boolean;
  offsetSec: number;
}

export interface OriginalAudioConfig {
  audioId?: string;
  waveform?: number[];
  durationSec?: number;
  volume: number;          // 0 .. 1.5
  muted: boolean;
  solo: boolean;
  vocalCut: boolean;       // Stereo L-R center cancellation for DIY M&E backing
  duckUnderDub: boolean;
  duckAmountDb: number;
}

export interface TimelineMarker {
  id: string;
  timeSec: number;
  label: string;
  color: string;
  updatedAt?: number;
}

export interface VideoMediaMeta {
  videoId?: string;         // IndexedDB blob key
  fileName?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  thumbnails?: string[];    // Data URLs for timeline filmstrip
  poster?: string;          // One small frame for project lists; unlike thumbnails it goes to the room
  hasAudioTrack?: boolean;
  youtubeId?: string;       // Optional embedded YouTube iframe (muted by default for dubbing)
  youtubeTitle?: string;
  youtubeMuted?: boolean;
  fitMode?: 'contain' | 'cover'; // Default 'contain' (show full frame without cropping, like CapCut)
  sharedSourceUrl?: string; // Optional cloud link (Drive/Mega/Dropbox) so the whole team can download the same MP4
}

export interface DubbingProject {
  id: string;
  title: string;
  description: string;
  seriesId?: string;
  seriesTitle?: string;
  seasonNumber?: number;
  episodeCode?: string;
  episodeTitle?: string;
  /** Shared Meet/clip this personal take belongs to (`paws-of-purity-meet-ivy-pl`). */
  auditionOf?: string;
  /** Who recorded this take, shown in the ranking. */
  auditionBy?: string;
  /** Who made this project (room nick). Catalog films stay studio-owned. */
  createdBy?: string;
  fps: 24 | 25 | 30 | 60;
  aspectRatio: AspectRatio;
  durationSec: number;      // Total project duration (auto-extends to fit video/cues)
  rangeInSec?: number;      // Optional scene In point ([) for focused export/review
  rangeOutSec?: number;     // Optional scene Out point (]) for focused export/review
  subtitleStyle: SubtitleStyle;
  showSpeakerInSubs: boolean;
  showSafeZones: boolean;
  altLanguageCode: string;
  targetLufs: number | null; // -14 | -16 | -23 | null
  demoAudioEnabled: boolean; // Synthesize cartoon babble for unrecorded cues
  masterGain: number;        // 0.2 .. 1.8
  video: VideoMediaMeta;
  originalAudio: OriginalAudioConfig;
  music: MusicConfig;
  characters: DubCharacter[];
  cues: DubCue[];
  sfxClips: SfxClip[];
  markers: TimelineMarker[];
  deletedCueIds?: string[]; // Legacy cue tombstones (kept for clients without `tombstones`)
  tombstones?: Record<string, number>; // entity/take id -> deletion time, for collaborative merge
  updatedAt: number;
  createdAt: number;
}

export interface ProjectSnapshot {
  id: string;
  projectId: string;
  label: string;
  createdAt: number;
  project: DubbingProject;
}

export interface ScratchpadRecording {
  id: string;
  label: string;
  audioId: string;
  durationSec: number;
  waveform: number[];
  createdAt: number;
  source: 'mic' | 'upload';
}

export type StudioView = 'studio' | 'booth' | 'script' | 'cast' | 'casting' | 'projects' | 'tasks' | 'discord';
export type InspectorTab = 'cue' | 'mixer' | 'sfx';

export interface VoiceFeatures {
  version: 1 | 2;
  f0MedianHz: number;
  f0P10Hz: number;
  f0P90Hz: number;
  f0StdSemitones: number;
  f0RangeSemitones: number;
  voicedRatio: number;
  voicedDurationSec: number;
  totalDurationSec: number;
  logMel12: number[];
  mfcc12: number[];
  /** Optional v2 fields for channel-robust & multi-segment matching (backward-compatible with v1). */
  mfccStd12?: number[];
  logMelDb12?: number[];
  spectralFlatness?: number;
  sampleQuality?: number;
  segmentCount?: number;
  spectralCentroidHz: number;
  spectralRolloffHz: number;
  zcr: number;
  dynamicRangeDb: number;
  speechRateHint: number;
  energyContour8: number[];
  /** Speaker embedding (256 numbers), see lib/voiceEmbedding.ts. Older samples do not have it yet. */
  voiceprint?: number[];
}

export type VoiceSampleKind = 'collaborator' | 'character_ref';

export interface VoiceSampleRecord {
  id: string;
  roomId?: string;
  kind: VoiceSampleKind;
  subjectName: string;
  characterKey?: string | null;
  audioId?: string | null;
  mimeType?: string | null;
  durationSec: number;
  features: VoiceFeatures;
  waveform: number[];
  uploadedBy: string;
  notes?: string;
  createdAt: number;
}

export interface VoiceMatchScore {
  overall: number; // 0 .. 100
  pitchScore: number;
  timbreScore: number;
  brightnessScore: number;
  pitchDiffSemitones: number;
  confidence: 'high' | 'medium' | 'low';
  verdict: string;
  reasons?: string[];
  cautions?: string[];
}

export interface CollabSession {
  roomId: string;
  roomName: string;
  token: string;
  nickname: string;
  color: string;
  isDirector: boolean;
  version: number;
  joinedAt: number;
}

export interface CollabPeer {
  clientId: string;
  nickname: string;
  color: string;
  view: StudioView;
  selectedCueId: string | null;
  recordingCueId?: string | null;
  isDirector: boolean;
  projectId?: string;
  onlineAt: number;
}

export interface DirectorScreenState {
  projectId?: string;
  view: StudioView;
  selectedCueId: string | null;
  playheadSec: number;
  updatedBy: string;
  updatedAt: number;
}

export interface QaIssue {
  id: string;
  severity: 'error' | 'warn' | 'info';
  code: string;
  message: string;
  cueId?: string;
  timeSec?: number;
}

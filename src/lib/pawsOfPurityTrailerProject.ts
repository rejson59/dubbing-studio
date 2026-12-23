import type { DubCue, DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';
import { cloneVoicePreset } from './voicePresets.ts';

export const PAWS_TRAILER_PROJECT_ID = 'paws-of-purity-trailer-pl';
export const PAWS_TRAILER_YOUTUBE_ID = 'utFLIzgzaZo';
export const PAWS_TRAILER_TITLE = 'Łapy Oczyszczenia — Zwiastun (PL)';

export type PawsShortCode = 'MEET-IVY' | 'MEET-MAL' | 'MEET-SOX' | 'MEET-RICO' | 'BROADCAST' | 'INTERROGATION';

export interface PawsWarmupShortMeta {
  projectId: string;
  episodeCode: PawsShortCode;
  youtubeId: string;
  shortLabel: string;
  title: string;
  castHint: string;
  runtimeLabel: string;
  hasStarterScript: boolean;
}

/** Official short SleepyKats character-intro & teaser clips ideal for testing dubbing before the 25-min Pilot. */
export const PAWS_WARMUP_SHORTS: readonly PawsWarmupShortMeta[] = [
  {
    projectId: 'paws-of-purity-meet-ivy-pl',
    episodeCode: 'MEET-IVY',
    youtubeId: 'CoR7eEG5EUg',
    shortLabel: 'Meet Ivy',
    title: 'Łapy Oczyszczenia — Meet Ivy... (PL)',
    castHint: 'Ivy Evergreen + Pan Howl',
    runtimeLabel: '~1 min',
    hasStarterScript: true,
  },
  {
    projectId: 'paws-of-purity-meet-mal-pl',
    episodeCode: 'MEET-MAL',
    youtubeId: 'cB9ZIQB3QNs',
    shortLabel: 'Meet Mal',
    title: 'Łapy Oczyszczenia — Meet Mal... (PL)',
    castHint: 'Malachi (Mal)',
    runtimeLabel: '~1 min',
    hasStarterScript: false,
  },
  {
    projectId: 'paws-of-purity-meet-sox-pl',
    episodeCode: 'MEET-SOX',
    youtubeId: 'U6z_6Totfps',
    shortLabel: 'Meet Sox',
    title: 'Łapy Oczyszczenia — Meet Sox! (PL)',
    castHint: 'Sox',
    runtimeLabel: '~1 min',
    hasStarterScript: false,
  },
  {
    projectId: 'paws-of-purity-meet-rico-pl',
    episodeCode: 'MEET-RICO',
    youtubeId: 'RPJgTE521w0',
    shortLabel: 'Meet Rico',
    title: 'Łapy Oczyszczenia — Meet Rico (PL)',
    castHint: 'Rico + Mylo Weathers',
    runtimeLabel: '~1 min',
    hasStarterScript: true,
  },
];

interface StarterLine {
  charKey: 'ivy' | 'mr-howl' | 'rico' | 'mylo';
  startSec: number;
  durationSec: number;
  text: string;
  altText: string;
  emotion: DubCue['emotion'];
}

// Draft PL/EN scripts based on Paws of Purity Wiki transcripts; timing is approximate — align on timeline or with T key.
const STARTER_SCRIPTS: Partial<Record<PawsShortCode, readonly StarterLine[]>> = {
  'MEET-IVY': [
    {
      charKey: 'ivy',
      startSec: 4.0,
      durationSec: 2.6,
      text: 'Czy... to w ogóle działa?',
      altText: 'Is... this thing on?',
      emotion: 'panic',
    },
    {
      charKey: 'mr-howl',
      startSec: 8.5,
      durationSec: 3.4,
      text: 'Pamiętaj... sama to wybrałaś.',
      altText: 'Remember... this is what you chose.',
      emotion: 'serious',
    },
    {
      charKey: 'ivy',
      startSec: 15.0,
      durationSec: 6.2,
      text: 'Cześć, mam na imię Ivy. Yy... naprawdę, naprawdę chcę trafić do tej placówki, o której mówiliście.',
      altText: 'Hi, my name is Ivy. Uh... I really, really want to be a part of that facility you mentioned.',
      emotion: 'neutral',
    },
    {
      charKey: 'ivy',
      startSec: 22.0,
      durationSec: 9.0,
      text: 'Mam wrażenie, że ostatnio podjęłam parę strasznych decyzji, które nie dają mi spokoju... wtedy na ranczu, parę dni temu. Ktoś się zakradł. W ciemności nie widziałam, kto to był.',
      altText: "Um... I feel like I've made some really bad decisions lately, that I can't stop feeling... guilty about-- on the... ranch a few days ago. Someone snuck in. I couldn't see who it was in the dark.",
      emotion: 'sad',
    },
    {
      charKey: 'ivy',
      startSec: 35.0,
      durationSec: 9.5,
      text: 'Nie powiedziałam rodzicom. Nie chcę być z tego znana. Ja... naprawdę potrzebuję nowego startu. Tak jak w telewizji — potrzebuję nowej siebie. I tak nikt by nie tęsknił za obecną mną.',
      altText: "I haven't told my parents. I don't want to be known for this. I... I really need that restart. Like on the TV, I need a new me. I'm sure no one would miss the current me anyways.",
      emotion: 'sad',
    },
    {
      charKey: 'ivy',
      startSec: 46.0,
      durationSec: 3.8,
      text: 'Dlatego błagam was. Dajcie mi szansę.',
      altText: 'So, I beg of you. Please give me a chance.',
      emotion: 'panic',
    },
  ],
  'MEET-RICO': [
    {
      charKey: 'rico',
      startSec: 2.0,
      durationSec: 3.8,
      text: 'Nie umiecie się już poznać na żarcie? No, co chcesz powiedzieć?',
      altText: "Can't you all take a joke anymore? What do ya wanna say?",
      emotion: 'sarcastic',
    },
    {
      charKey: 'rico',
      startSec: 7.5,
      durationSec: 2.5,
      text: 'Och... DOBRZE, dobra, dobra.',
      altText: 'Oh... FINE, fine, fine.',
      emotion: 'angry',
    },
    {
      charKey: 'mylo',
      startSec: 11.2,
      durationSec: 2.6,
      text: 'Co zamierzacie mi zrobić?!',
      altText: 'What are you going to do with me?!',
      emotion: 'panic',
    },
    {
      charKey: 'rico',
      startSec: 14.3,
      durationSec: 4.0,
      text: 'Ja? Nic! Po prostu sobie siedzimy! Poznajemy się.',
      altText: "Me? Nothing! We're just hangin' out! Gettin' to know each other.",
      emotion: 'sarcastic',
    },
    {
      charKey: 'mylo',
      startSec: 18.8,
      durationSec: 4.2,
      text: 'Jeśli chodzi o kasę, którą wiszę, przysięgam, że ją ogarnę! Potrzebuję tylko chwilę—',
      altText: "If this is about money I owe, I swear I'm on it! Just... I need a little--",
      emotion: 'panic',
    },
    {
      charKey: 'rico',
      startSec: 23.2,
      durationSec: 3.8,
      text: 'Oj, za bardzo się pocisz. To nie ma z tym nic wspólnego.',
      altText: "Oh, you sweat too much. This isn't about any of that.",
      emotion: 'laugh',
    },
    {
      charKey: 'rico',
      startSec: 28.0,
      durationSec: 2.1,
      text: 'Dostałeś dar.',
      altText: "You've been gifted.",
      emotion: 'whisper',
    },
    {
      charKey: 'mylo',
      startSec: 30.5,
      durationSec: 1.5,
      text: 'Dar?',
      altText: 'Gifted?',
      emotion: 'shock',
    },
    {
      charKey: 'rico',
      startSec: 32.5,
      durationSec: 5.5,
      text: 'Tak, tak. Dobroduszny Pan Howl podarował ci szansę na odkupienie... żeby cię ocalić!',
      altText: 'Yes, yes. The kind Mr. Howl has gifted you an opportunity of redemption. ...to save you!',
      emotion: 'happy',
    },
    {
      charKey: 'mylo',
      startSec: 38.6,
      durationSec: 2.8,
      text: 'Ocalić mnie? ...Przed czym?',
      altText: 'Save me? ...Save me from what?',
      emotion: 'panic',
    },
    {
      charKey: 'rico',
      startSec: 41.8,
      durationSec: 3.0,
      text: 'No nie żartuj. Przed samym sobą, kolego.',
      altText: 'Oh come on now. From yourself, buddy.',
      emotion: 'whisper',
    },
    {
      charKey: 'mylo',
      startSec: 45.4,
      durationSec: 2.7,
      text: 'Ja... nie wiem, o czym ty mówisz.',
      altText: "I... don't know what you're talking about.",
      emotion: 'panic',
    },
    {
      charKey: 'rico',
      startSec: 48.6,
      durationSec: 4.8,
      text: 'Nieważne. W swoim czasie się wyrobisz. O! Mam do ciebie jednak jedno pytanie.',
      altText: "Whatever. You'll shape up in due time. Oh! I have one question for you, though.",
      emotion: 'serious',
    },
  ],
  INTERROGATION: [
    {
      charKey: 'rico',
      startSec: 1.5,
      durationSec: 4.2,
      text: 'W swoim czasie się wyrobisz. O! Mam do ciebie jednak jedno pytanie.',
      altText: "You'll shape up in due time. Oh! I have one question for you, though.",
      emotion: 'serious',
    },
    {
      charKey: 'rico',
      startSec: 6.2,
      durationSec: 9.5,
      text: 'Wierzysz, że każdego da się odkupić? Że przy wystarczającym poświęceniu można zmyć swoje grzechy... CZY może zostają z tobą na zawsze i prześladują cię bez względu na wszystko?',
      altText: 'Uh, do you believe anyone can be redeemed? With enough sacrifice, you should be able to wipe your sins clean, OR... or... do you think they should stay with you forever, haunting you no matter what?',
      emotion: 'serious',
    },
    {
      charKey: 'mylo',
      startSec: 16.5,
      durationSec: 2.1,
      text: 'Nie... wiem?',
      altText: "I don't... know?",
      emotion: 'panic',
    },
    {
      charKey: 'rico',
      startSec: 19.2,
      durationSec: 9.0,
      text: 'Chcesz wiedzieć, co ja myślę? Ludzie po prostu tacy się rodzą. Nieważne, jak bardzo próbujemy się zmienić — zawsze dzieli nas jeden impuls od prawdziwego „ja”. Więc czemu go nie zaakceptować?',
      altText: "Well, wanna know what I think? I think people are just born the way they are. No matter how much we try to change, we're always one tick away from bringing out the true us. So why not embrace it?",
      emotion: 'whisper',
    },
  ],
};

function buildStarterCues(code: PawsShortCode, project: DubbingProject): DubCue[] {
  const lines = STARTER_SCRIPTS[code];
  if (!lines?.length) return [];
  const now = Date.now();
  const findChar = (key: StarterLine['charKey']) =>
    project.characters.find((c) => c.id.startsWith(`${key}-`)) ?? project.characters[0];

  return lines.map((line, idx) => {
    const ch = findChar(line.charKey);
    return {
      id: `${code.toLowerCase()}-cue-${idx + 1}`,
      characterId: ch?.id ?? `${line.charKey}-1`,
      text: line.text,
      altText: line.altText,
      startSec: line.startSec,
      durationSec: line.durationSec,
      pauseAfterSec: 0,
      emotion: line.emotion,
      takes: [],
      trimStart: 0,
      trimEnd: 0,
      fadeInSec: 0.02,
      fadeOutSec: 0.02,
      clipGain: 1,
      voiceEffects: cloneVoicePreset(ch?.defaultVoicePreset ?? 'clean'),
      reviewStatus: 'todo',
      comments: [],
      updatedAt: now,
    };
  });
}

/**
 * Creates a dedicated, lightweight standalone project for dubbing one of the
 * ~1-minute SleepyKats "Meet ..." / teaser clips before tackling the full Pilot.
 */
export function createPawsShortProject(code: PawsShortCode): DubbingProject {
  const series = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
  const shortsSeason = series.seasons.find((s) => s.seasonNumber === 99)!;
  const ep = shortsSeason.episodes.find((e) => e.code === code);
  if (!ep || !ep.youtubeId) {
    throw new Error(`Unknown Paws of Purity short code: ${code}`);
  }

  const meta = PAWS_WARMUP_SHORTS.find((m) => m.episodeCode === code);
  const base = createEpisodeTemplateProject(series, shortsSeason, ep);
  const starterCues = buildStarterCues(code, base);
  const maxCueEnd = starterCues.reduce((max, c) => Math.max(max, c.startSec + c.durationSec), 0);

  return {
    ...base,
    id: meta?.projectId ?? `paws-of-purity-${code.toLowerCase()}-pl`,
    title: meta?.title ?? `Łapy Oczyszczenia — ${ep.title}`,
    description: starterCues.length > 0
      ? `Krótki klip testowy SleepyKats (${ep.code}) z gotowym szkicem kwestii PL/EN. Czasy są orientacyjne — dopasuj je na osi czasu albo stukaj klawiszem T przy wyciszonym podglądzie YouTube.`
      : `Krótki klip testowy SleepyKats (${ep.code}) do rozgrzewki przed pełnym pilotem. Wyciszony podgląd YouTube jest już podpięty — wgraj SRT, użyj Auto-napisów albo stukaj kwestie klawiszem T.`,
    durationSec: Math.max(65, Math.ceil(maxCueEnd + 8)),
    cues: starterCues,
    video: {
      youtubeId: ep.youtubeId,
      youtubeTitle: ep.title,
      youtubeMuted: true,
    },
  };
}

/**
 * Creates a dedicated, lightweight standalone project for dubbing the
 * "Łapy Oczyszczenia" (Paws of Purity) Final Trailer using the embedded
 * muted YouTube preview — ideal for starting fast without 4K MP4 stutter.
 */
export function createPawsTrailerProject(): DubbingProject {
  const series = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
  const trailerSeason = series.seasons.find((s) => s.seasonNumber === 0)!;
  const trailerEp = trailerSeason.episodes.find((e) => e.code === 'TRAILER')!;
  const base = createEpisodeTemplateProject(series, trailerSeason, trailerEp);

  return {
    ...base,
    id: PAWS_TRAILER_PROJECT_ID,
    title: PAWS_TRAILER_TITLE,
    description:
      'Osobny projekt na finałowy zwiastun serii Łapy Oczyszczenia (Paws of Purity). Wyciszony podgląd YouTube jest już podpięty — wgraj SRT, użyj Auto-napisów albo stukaj kwestie na żywo klawiszem T.',
    durationSec: 120,
    video: {
      youtubeId: PAWS_TRAILER_YOUTUBE_ID,
      youtubeTitle: 'Łapy Oczyszczenia — Finałowy zwiastun',
      youtubeMuted: true,
    },
  };
}

import type { CueEmotion, DubbingProject, DubCharacter, DubCue } from '../types/dubbing';
import { cloneVoicePreset } from './voicePresets.ts';

/**
 * Lines of the "Meet ..." clips with the original words from YouTube.
 * Ivy and Sox: loud and quiet parts were measured in the sound track, and the lines were matched to them
 * by length and order. Rico: official subtitles of the Pilot, where the same scene starts at about 276.86 s.
 */
type Line = [who: string, start: number, end: number, pl: string, en: string, emotion?: CueEmotion];

const SCRIPTS: Record<string, readonly Line[]> = {
  'MEET-IVY': [
    ['ivy', 0.1, 1.4, 'Czy... to działa?', 'Is... this thing on?', 'panic'],
    ['mr-howl', 3.35, 5.4, 'Pamiętaj... to był twój wybór.', 'Remember... this is what you chose.', 'serious'],
    ['ivy', 5.75, 7.95, 'Cześć, mam na imię Ivy.', 'Hi, my name is Ivy.'],
    ['ivy', 8.5, 8.95, 'Yyy...', 'Uh...'],
    ['ivy', 9.9, 13.5, 'Naprawdę, naprawdę chcę trafić do tego ośrodka, o którym mówiliście.', 'I really, really want to be a part of that facility you mentioned.'],
    ['ivy', 13.95, 14.35, 'Eee...', 'Um...'],
    ['ivy', 15.2, 18.05, 'Mam wrażenie, że ostatnio podjęłam kilka fatalnych decyzji', "I feel like I've made some really bad decisions lately", 'sad'],
    ['ivy', 18.4, 21.45, 'i nie potrafię przestać czuć się...', "that I can't stop feeling...", 'sad'],
    ['ivy', 22.55, 23.1, 'winna.', 'guilty about...', 'sad'],
    ['ivy', 23.35, 24.7, 'Na ranczu, parę dni temu,', 'On the ranch a few days ago,', 'sad'],
    ['ivy', 25.3, 26.4, 'ktoś się zakradł.', 'someone snuck in.', 'serious'],
    ['ivy', 27.15, 29.1, 'Było ciemno, nie widziałam, kto to.', "I couldn't see who it was in the dark.", 'panic'],
    ['ivy', 31.85, 33.75, 'Nie powiedziałam rodzicom.', "I haven't told my parents.", 'sad'],
    ['ivy', 34.85, 36.35, 'Nie chcę, żeby mnie z tym kojarzono.', "I don't want to be known for this.", 'sad'],
    ['ivy', 37.25, 37.7, 'Ja...', 'I...', 'sad'],
    ['ivy', 39.05, 40.45, 'Naprawdę potrzebuję nowego startu.', 'I really need that restart.', 'sad'],
    ['ivy', 41.1, 42.2, 'Tak jak w telewizji,', 'Like on the TV,'],
    ['ivy', 42.8, 43.85, 'potrzebuję nowej siebie.', 'I need a new me.', 'sad'],
    ['ivy', 44.75, 47.1, 'Na pewno nikt by nie tęsknił za obecną mną.', "I'm sure no one would miss the current me anyways.", 'sad'],
    ['ivy', 48.15, 49.1, 'Więc błagam was,', 'So, I beg of you,', 'panic'],
    ['ivy', 49.7, 51.2, 'proszę, dajcie mi szansę.', 'please give me a chance.', 'panic'],
  ],
  'MEET-RICO': [
    ['rico', 0.1, 2.3, 'Nie znacie się już na żartach?', "Can't you all take a joke anymore?", 'sarcastic'],
    ['rico', 2.37, 3.5, 'Co chcesz powiedzieć?', 'What do you want to say?', 'sarcastic'],
    ['mylo', 3.6, 4.95, '(Mamrocze przez taśmę)', '(Muffled through the tape)', 'panic'],
    ['rico', 5.2, 7.9, 'Och... DOBRA, dobra, dobra.', 'Oh... FINE, fine, fine.', 'angry'],
    ['mylo', 8.45, 9.2, 'AUĆ!', 'Ow!', 'panic'],
    ['mylo', 9.45, 11.15, 'Co wy ze mną zrobicie?!', 'What are you going to do with me?!', 'panic'],
    ['rico', 11.7, 15.4, 'Ja? Nic! Po prostu sobie siedzimy i się poznajemy.', "Me? Nothing! We're just hanging out, getting to know each other.", 'sarcastic'],
    ['mylo', 15.45, 17.1, 'Jeśli chodzi o kasę, którą wiszę...', 'If this is about money I owe...', 'panic'],
    ['mylo', 17.17, 19.7, 'Przysięgam, ogarnę to! Potrzebuję tylko trochę...', "I swear I'm on it! Just... I need a little--", 'panic'],
    ['rico', 19.75, 21.45, '(Szyderczy śmiech)', '(Mock laughter)', 'laugh'],
    ['rico', 21.55, 23.05, 'Oj, za bardzo się pocisz.', 'Oh, you sweat too much.', 'sarcastic'],
    ['rico', 23.3, 25, 'Tu wcale nie o to chodzi.', "This isn't about any of that.", 'sarcastic'],
    ['rico', 25.5, 26.95, 'Zostałeś obdarowany.', "You've been gifted.", 'whisper'],
    ['mylo', 27.4, 28.3, 'Obdarowany?', 'Gifted?', 'shock'],
    ['rico', 28.37, 31.5, 'Tak, tak... Dobrotliwy Pan Howl', 'Yes, yes. The kind Mr. Howl', 'happy'],
    ['rico', 31.52, 36.05, 'podarował ci szansę na odkupienie...', 'has gifted you an opportunity of redemption...', 'happy'],
    ['rico', 36.15, 37.4, 'żeby cię ocalić!', 'to save you!', 'happy'],
    ['mylo', 37.9, 38.8, 'Ocalić mnie?', 'Save me?', 'panic'],
    ['mylo', 39.6, 40.7, 'Ale przed czym?', 'Save me from what?', 'panic'],
    ['rico', 40.73, 42.05, 'Oj, daj spokój.', 'Oh, come on now.', 'sarcastic'],
    ['rico', 42.15, 43.6, 'Przed samym sobą, kolego.', 'From yourself, buddy.', 'whisper'],
    ['mylo', 43.72, 45.8, 'Ja... nie wiem, o czym mówisz.', "I... don't know what you're talking about.", 'panic'],
    ['rico', 45.95, 47.5, 'Heh. Nieważne.', 'Huh. Whatever.', 'sarcastic'],
    ['rico', 48.05, 50.15, 'Wyrobisz się w swoim czasie.', "You'll shape up in due time.", 'serious'],
    ['rico', 50.5, 53.35, 'O! Mam do ciebie jeszcze jedno pytanie.', 'Oh! I have one question for you, though.', 'serious'],
  ],
  'MEET-SOX': [
    ['sox', 1.7, 3.8, 'Yyy... cześć.', 'Uh... hi.', 'panic'],
    ['mr-howl', 4.7, 6.9, 'Odkupienie było twoim wyborem.', 'Redemption was your choice.', 'serious'],
    ['mr-howl', 7.95, 10.4, 'Nie mówiłem, że będzie łatwo.', 'I never said it was easy.', 'serious'],
    ['sox', 10.6, 11.2, 'Hej, no więc...', 'Hey, so I...'],
    ['sox', 11.8, 13.4, 'Widziałem tę reklamę w telewizji.', 'I saw the TV ad.'],
    ['sox', 14.05, 17.05, 'No, może nie reklamę, tylko to przejęcie sygnału.', 'Well, not really an ad, but the hijacking.'],
    ['sox', 17.35, 21.3, 'Pomysł, żeby zacząć wszystko od nowa, brzmi...', 'The concept of a fresh restart sounds...', 'happy'],
    ['sox', 21.8, 23.05, 'naprawdę fajnie.', 'really nice.', 'happy'],
    ['sox', 23.2, 25.5, 'Tutaj nie jest za dobrze', "It's not great here,", 'sad'],
    ['sox', 25.7, 27.9, 'i przez to sam robiłem niezbyt dobre rzeczy.', "and it's caused me to do [not] great things, too.", 'sad'],
    ['sox', 28.1, 29.95, 'Przez to wszyscy ode mnie odchodzą.', "It's causing everyone to go away.", 'sad'],
    ['sox', 31.2, 31.9, 'Ja... ja...', 'I... I...', 'sad'],
    ['sox', 32.2, 33.3, 'chyba mogłem...', 'I might have...', 'sad'],
    ['sox', 36.1, 40, 'Sam nie wiem, kim teraz tak naprawdę jestem.', "I don't really know what 'me' is right now.", 'sad'],
    ['sox', 41.1, 42.95, 'Ale jedno wiem na pewno:', 'But if I know one thing for sure,', 'serious'],
    ['sox', 43.25, 46.2, 'kimkolwiek teraz jestem, nie chcę taki być.', 'whatever I am right now is not what I want to be.', 'serious'],
    ['sox', 47.5, 48.9, 'Nie chcę być sam.', "I don't want to be alone.", 'sad'],
    ['sox', 50.9, 52.55, 'Zrobię wszystko, co trzeba.', "I'll do what it takes.", 'serious'],
    ['sox', 53.2, 54.85, 'Tylko mnie naprawcie.', 'Just... make me better.', 'sad'],
  ],
};

/** Fixed and older than any edit of these lines, so a stale copy that gets the script never beats the crew's work. */
const SCRIPT_UPDATED_AT = Date.UTC(2026, 11, 23);

export function buildMeetCues(code: string, characters: readonly DubCharacter[]): DubCue[] {
  return (SCRIPTS[code] ?? []).map(([who, start, end, text, textAlt, emotion], i): DubCue => ({
    id: `${code.toLowerCase()}-line-${i + 1}`,
    characterId: (characters.find((c) => c.id.startsWith(`${who}-`)) ?? characters[0])?.id ?? `${who}-1`,
    text,
    textAlt,
    startSec: start,
    durationSec: Number((end - start).toFixed(2)),
    pauseAfterSec: 0,
    emotion: emotion ?? 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.02,
    fadeOutSec: 0.02,
    clipGain: 1,
    voiceEffects: cloneVoicePreset('clean'),
    reviewStatus: 'todo',
    comments: [],
    updatedAt: SCRIPT_UPDATED_AT,
  }));
}

/** Start times of the first drafts, written without the film. */
const OLD_DRAFT_STARTS: Record<string, readonly number[]> = {
  'MEET-IVY': [4, 8.5, 15, 22, 35, 46],
  'MEET-RICO': [2, 7.5, 11.2, 14.3, 18.8, 23.2, 28, 30.5, 32.5, 38.6, 41.8, 45.4, 48.6],
};

/**
 * Puts the right lines into a "Meet ..." project that still has the old draft or no lines at all.
 * Anything the crew has recorded, commented or moved stays as it is.
 * Do not pass the result through `stampProjectChanges`: it would make the script look like a fresh edit.
 */
export function withMeetScript(project: DubbingProject): DubbingProject {
  const code = project.episodeCode ?? '';
  if (!SCRIPTS[code]) return project;
  const { cues } = project;
  const draft = OLD_DRAFT_STARTS[code] ?? [];
  const untouched =
    cues.length === 0
      ? !project.deletedCueIds?.length
      : cues.length === draft.length &&
        cues.every((c, i) => /-cue-\d+$/.test(c.id) && c.startSec === draft[i] && c.takes.length === 0 && !c.comments?.length);
  if (!untouched) return project;
  // Each old line is deleted as of its own last edit, so a newer edit from somebody else keeps it.
  const tombstones = { ...project.tombstones };
  for (const c of cues) tombstones[c.id] = Math.max(tombstones[c.id] ?? 0, c.updatedAt ?? 0);
  return { ...project, cues: buildMeetCues(code, project.characters), tombstones, updatedAt: (project.updatedAt || 0) + 1 };
}

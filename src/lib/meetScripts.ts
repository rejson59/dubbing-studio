import type { CueEmotion, DubbingProject, DubCharacter, DubCue } from '../types/dubbing';
import { copyTakesOntoCues } from './takes.ts';

/**
 * Lines of the "Meet ..." clips with the original words. The times come from speech recognition
 * with word times, run on the clips themselves.
 */
type Line = [who: string, start: number, end: number, pl: string, en: string, emotion?: CueEmotion];

const SCRIPTS: Record<string, readonly Line[]> = {
  'MEET-IVY': [
    ['ivy', 0.1, 1.3, 'Czy... to działa?', 'Is... this thing on?', 'panic'],
    ['mr-howl', 2, 5.25, 'Pamiętaj... to był twój wybór.', 'Remember... this is what you chose.', 'serious'],
    ['ivy', 5.9, 7.9, 'Cześć, mam na imię Ivy.', 'Hi, my name is Ivy.'],
    ['ivy', 8.6, 9, 'Yyy...', 'Uh...'],
    ['ivy', 9.9, 13.4, 'Naprawdę, naprawdę chcę trafić do tego ośrodka, o którym mówiliście.', 'I really, really want to be a part of that facility you mentioned.'],
    ['ivy', 14.05, 14.4, 'Eee...', 'Um...'],
    ['ivy', 15.2, 18, 'Mam wrażenie, że ostatnio podjęłam kilka fatalnych decyzji', "I feel like I've made some really bad decisions lately", 'sad'],
    ['ivy', 18.4, 20.4, 'i nie potrafię przestać czuć się...', "that I can't stop feeling...", 'sad'],
    ['ivy', 20.5, 21.3, 'winna.', 'guilty about...', 'sad'],
    ['ivy', 22.65, 24.6, 'Na ranczu, parę dni temu,', 'On the ranch a few days ago,', 'sad'],
    ['ivy', 25.4, 26.3, 'ktoś się zakradł.', 'someone snuck in.', 'serious'],
    ['ivy', 27.25, 28.9, 'Było ciemno, nie widziałam, kto to.', "I couldn't see who it was in the dark.", 'panic'],
    ['ivy', 32, 33.6, 'Nie powiedziałam rodzicom.', "I haven't told my parents.", 'sad'],
    ['ivy', 34.6, 36.15, 'Nie chcę, żeby mnie z tym kojarzono.', "I don't want to be known for this.", 'sad'],
    ['ivy', 37.4, 37.8, 'Ja...', 'I...', 'sad'],
    ['ivy', 38.85, 40.2, 'Naprawdę potrzebuję nowego startu.', 'I really need that restart.', 'sad'],
    ['ivy', 41.2, 42.05, 'Tak jak w telewizji,', 'Like on the TV,'],
    ['ivy', 42.8, 43.75, 'potrzebuję nowej siebie.', 'I need a new me.', 'sad'],
    ['ivy', 44.8, 46.95, 'Na pewno nikt by nie tęsknił za obecną mną.', "I'm sure no one would miss the current me anyways.", 'sad'],
    ['ivy', 48.2, 49.2, 'Więc błagam was,', 'So, I beg of you,', 'panic'],
    ['ivy', 49.6, 50.8, 'proszę, dajcie mi szansę.', 'please give me a chance.', 'panic'],
  ],
  'MEET-MAL': [
    ['malachi', 7.4, 8.2, 'Gdzie my jesteśmy?', 'Where are we?', 'panic'],
    ['sox', 11.8, 14.8, 'Oby dali nam parę dni przerwy od tych testów.', "I'm just hoping we get a break from these tests for a few days.", 'sad'],
    ['sox', 15.85, 16.7, 'Jestem zmęczony.', "I'm tired.", 'sad'],
    ['ivy', 17.35, 21.2, 'No raczej. Nie pisałam się na stawkę życie albo śmierć.', 'No kidding. These life-or-death stakes are not what I signed up for.', 'sarcastic'],
    ['sox', 21.8, 23, 'Dokładnie.', 'You can say that again.', 'sarcastic'],
    ['malachi', 25.6, 26.6, 'Nadal gdzieś tam jesteś,', "You're still out there,", 'whisper'],
    ['malachi', 27.7, 28.4, 'prawda, Shiloh?', "aren't you, Shiloh?", 'whisper'],
    ['malachi', 30.5, 31.4, 'Przysięgam,', 'I swear', 'serious'],
    ['malachi', 32.4, 33.5, 'że cię znajdę.', "I'm going to find you.", 'serious'],
    ['mr-howl', 34.65, 35.4, 'Dzień dobry, koty.', 'Morning, cats.', 'happy'],
    ['mr-howl', 36.85, 41.9, 'Mam małe ogłoszenie: dzisiaj dołączy do nas nowy obiekt.', 'I just want to make a little announcement that a new subject will be joining us today.', 'happy'],
    ['mr-howl', 42.95, 49.4, 'Zróbcie więc miejsce dla kogoś nowego i dobrze wprowadźcie go w nasz świat.', 'So, make room for someone new, and give him a good introduction to our world.', 'happy'],
    ['ivy', 51, 51.7, 'Nowy kot?', 'A new cat?', 'shock'],
    ['ivy', 52.35, 53.7, 'Dawno żadnego nie mieliśmy.', "We haven't had one of those in ages.", 'shock'],
  ],
  'MEET-RICO': [
    ['rico', 0.15, 2.15, 'Nie znacie się już na żartach?', "Can't you all take a joke anymore?", 'sarcastic'],
    ['rico', 2.3, 3.3, 'Co chcesz powiedzieć?', 'What do you want to say?', 'sarcastic'],
    ['mylo', 3.6, 4.95, '(Mamrocze przez taśmę)', '(Muffled through the tape)', 'panic'],
    ['rico', 5.6, 6.9, 'Och... DOBRA, dobra, dobra.', 'Oh... FINE, fine, fine.', 'angry'],
    ['mylo', 8.4, 9, 'AUĆ!', 'Ow!', 'panic'],
    ['mylo', 9.5, 10.55, 'Co wy ze mną zrobicie?!', 'What are you going to do with me?!', 'panic'],
    ['rico', 11, 15.25, 'Ja? Nic! Po prostu sobie siedzimy i się poznajemy.', "Me? Nothing! We're just hanging out, getting to know each other.", 'sarcastic'],
    ['mylo', 15.45, 16.8, 'Jeśli chodzi o kasę, którą wiszę...', 'If this is about money I owe...', 'panic'],
    ['mylo', 16.8, 19.5, 'Przysięgam, ogarnę to! Potrzebuję tylko trochę...', "I swear I'm on it! Just... I need a little--", 'panic'],
    ['rico', 19.75, 21.45, '(Szyderczy śmiech)', '(Mock laughter)', 'laugh'],
    ['rico', 21.7, 22.9, 'Oj, za bardzo się pocisz.', 'Oh, you sweat too much.', 'sarcastic'],
    ['rico', 23, 24.65, 'Tu wcale nie o to chodzi.', "This isn't about any of that.", 'sarcastic'],
    ['rico', 25.45, 26.45, 'Zostałeś obdarowany.', "You've been gifted.", 'whisper'],
    ['mylo', 27.4, 28, 'Obdarowany?', 'Gifted?', 'shock'],
    ['rico', 28.55, 31.5, 'Tak, tak... Dobrotliwy Pan Howl', 'Yes, yes. The kind Mr. Howl', 'happy'],
    ['rico', 31.55, 35.9, 'podarował ci szansę na odkupienie...', 'has gifted you an opportunity of redemption...', 'happy'],
    ['rico', 36, 37.05, 'żeby cię ocalić!', 'to save you!', 'happy'],
    ['mylo', 38.1, 38.9, 'Ocalić mnie?', 'Save me?', 'panic'],
    ['mylo', 39.5, 40.6, 'Ale przed czym?', 'Save me from what?', 'panic'],
    ['rico', 40.65, 42, 'Oj, daj spokój.', 'Oh, come on now.', 'sarcastic'],
    ['rico', 42.1, 43.5, 'Przed samym sobą, kolego.', 'From yourself, buddy.', 'whisper'],
    ['mylo', 43.6, 45.7, 'Ja... nie wiem, o czym mówisz.', "I... don't know what you're talking about.", 'panic'],
    ['rico', 46.4, 47.4, 'Heh. Nieważne.', 'Huh. Whatever.', 'sarcastic'],
    ['rico', 47.9, 49.8, 'Wyrobisz się w swoim czasie.', "You'll shape up in due time.", 'serious'],
    ['rico', 50.6, 53.2, 'O! Mam do ciebie jeszcze jedno pytanie.', 'Oh! I have one question for you, though.', 'serious'],
  ],
  'MEET-SOX': [
    ['sox', 1.7, 2.5, 'Yyy... cześć.', 'Uh... hi.', 'panic'],
    ['mr-howl', 4.7, 6.8, 'Odkupienie było twoim wyborem.', 'Redemption was your choice.', 'serious'],
    ['mr-howl', 8.05, 9.2, 'Nie mówiłem, że będzie łatwo.', 'I never said it was easy.', 'serious'],
    ['sox', 9.95, 11.1, 'Hej, no więc...', 'Hey, so I...'],
    ['sox', 12, 13.4, 'Widziałem tę reklamę w telewizji.', 'I saw the TV ad.'],
    ['sox', 14.05, 16.9, 'No, może nie reklamę, tylko to przejęcie sygnału.', 'Well, not really an ad, but the hijacking.'],
    ['sox', 17.4, 19.9, 'Pomysł, żeby zacząć wszystko od nowa, brzmi...', 'The concept of a fresh restart sounds...', 'happy'],
    ['sox', 20, 21.05, 'naprawdę fajnie.', 'really nice.', 'happy'],
    ['sox', 21.9, 23.9, 'Tutaj nie jest za dobrze', "It's not great here,", 'sad'],
    ['sox', 25, 27.6, 'i przez to sam robiłem niezbyt dobre rzeczy.', "and it's caused me to do [not] great things, too.", 'sad'],
    ['sox', 28.15, 29.8, 'Przez to wszyscy ode mnie odchodzą.', "It's causing everyone to go away.", 'sad'],
    ['sox', 31.4, 32, 'Ja... ja...', 'I... I...', 'sad'],
    ['sox', 32.2, 33.1, 'chyba mogłem...', 'I might have...', 'sad'],
    ['sox', 36.2, 39.8, 'Sam nie wiem, kim teraz tak naprawdę jestem.', "I don't really know what 'me' is right now.", 'sad'],
    ['sox', 41.1, 42.8, 'Ale jedno wiem na pewno:', 'But if I know one thing for sure,', 'serious'],
    ['sox', 43.3, 46.05, 'kimkolwiek teraz jestem, nie chcę taki być.', 'whatever I am right now is not what I want to be.', 'serious'],
    ['sox', 47.5, 48.8, 'Nie chcę być sam.', "I don't want to be alone.", 'sad'],
    ['sox', 50.9, 52, 'Zrobię wszystko, co trzeba.', "I'll do what it takes.", 'serious'],
    ['sox', 53.2, 54.4, 'Tylko mnie naprawcie.', 'Just... make me better.', 'sad'],
  ],
};

/** Fixed and older than any edit of these lines, so a stale copy that gets the script never beats the crew's work. */
const SCRIPT_UPDATED_AT = Date.UTC(2026, 11, 25);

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
  const oldDraftShape =
    cues.length === 0
      ? !project.deletedCueIds?.length
      : cues.length === draft.length && cues.every((c, i) => /-cue-\d+$/.test(c.id) && c.startSec === draft[i]);
  if (oldDraftShape) {
    // Each old line is deleted as of its own last edit, so a newer edit from somebody else keeps it.
    const tombstones = { ...project.tombstones };
    for (const c of cues) tombstones[c.id] = Math.max(tombstones[c.id] ?? 0, c.updatedAt ?? 0);
    const canon = buildMeetCues(code, project.characters);
    const nextCues = cues.some((c) => c.takes.length > 0) ? copyTakesOntoCues(cues, canon) : canon;
    return { ...project, cues: nextCues, tombstones, updatedAt: (project.updatedAt || 0) + 1 };
  }
  return fixMeetMalOpening(refreshUnrecordedMeetLines(project, code), code);
}

/** The film starts at “Where are we?”, not “Shiloh?”. Fix even if a take was already made on the old line. */
function stillHasWrongMalOpening(cue: DubCue): boolean {
  return /^Shiloh\s*\?/i.test(cue.text.trim()) || /^Shiloh\s*\?/i.test((cue.textAlt ?? '').trim());
}

function fixMeetMalOpening(project: DubbingProject, code: string): DubbingProject {
  if (code !== 'MEET-MAL') return project;
  const opening = buildMeetCues(code, project.characters)[0];
  if (!opening) return project;
  let changed = false;
  const cues = project.cues.map((c) => {
    const isOpening = c.id === opening.id || (c.startSec < 15 && /malachi/i.test(c.characterId) && stillHasWrongMalOpening(c));
    if (!isOpening || !stillHasWrongMalOpening(c)) return c;
    changed = true;
    return {
      ...c,
      text: opening.text,
      textAlt: opening.textAlt,
      startSec: opening.startSec,
      durationSec: opening.durationSec,
      emotion: opening.emotion,
      reviewStatus: c.takes.length > 0 ? ('retake' as const) : c.reviewStatus,
      updatedAt: SCRIPT_UPDATED_AT,
    };
  });
  return changed ? { ...project, cues, updatedAt: (project.updatedAt || 0) + 1 } : project;
}

/** Later wording/speaker fixes, only on lines the crew has not recorded, commented or rewritten. */
function refreshUnrecordedMeetLines(project: DubbingProject, code: string): DubbingProject {
  const canon = buildMeetCues(code, project.characters);
  const byId = new Map(canon.map((c) => [c.id, c]));
  let changed = false;
  const cues = project.cues.map((c) => {
    const next = byId.get(c.id);
    if (!next || c.takes.length > 0 || (c.comments?.length ?? 0) > 0) return c;
    if ((c.updatedAt ?? 0) > SCRIPT_UPDATED_AT) return c;
    if (
      c.text === next.text &&
      c.textAlt === next.textAlt &&
      c.characterId === next.characterId &&
      c.startSec === next.startSec &&
      c.durationSec === next.durationSec &&
      c.emotion === next.emotion
    ) {
      return c;
    }
    changed = true;
    return {
      ...c,
      text: next.text,
      textAlt: next.textAlt,
      characterId: next.characterId,
      startSec: next.startSec,
      durationSec: next.durationSec,
      emotion: next.emotion,
      updatedAt: SCRIPT_UPDATED_AT,
    };
  });
  return changed ? { ...project, cues, updatedAt: (project.updatedAt || 0) + 1 } : project;
}

import type { CueEmotion, DubCharacter, DubCue, DubbingProject } from '../types/dubbing.ts';
import { timeLinesByFilm, type HeardLine } from './lineTiming.ts';

type Line = [who: string, start: number, end: number, pl: string, en: string, emotion?: CueEmotion, note?: string];

/**
 * Lines of the trailer from its captions on YouTube. Polish texts and characters are the same as in the Pilot.
 * The page gives no times, so these are drafts until the film is added (`timeTrailer`).
 */
const LINES: Line[] = [
  ['shiloh', 4, 7.5, 'Chodź, po prostu chodźmy, proszę.', "Come on. Let's just go. Please.", 'sad'],
  ['malachi', 8, 10, 'Wiesz, co mi zrobili.', 'You know what they did to me.', 'angry'],
  ['shiloh', 10.8, 13.3, 'Może teraz będzie... inaczej.', 'Maybe things will be different.'],
  ['malachi', 14.5, 17.5, 'Shiloh, nic się nie zmieni, jeśli zostaniemy.', "Shiloh, things won't ever change if we stay.", 'serious'],
  ['shiloh', 20, 20.6, 'Hę?', 'Huh?', 'whisper'],
  ['shiloh', 21.5, 22.2, 'Halo?', 'Hello?', 'whisper'],
  ['rico', 23.5, 25, 'Chcesz to z powrotem?', 'Do you want this back?', 'whisper'],
  ['rico', 27, 28.1, 'Cześć wam.', 'Hi there.'],
  ['rico', 30, 32.4, 'Nie chciałbyś czasem zacząć od nowa?', "Don't you ever just want to restart?"],
  ['rico', 33, 36, 'Dostać nowe życie, nowych przyjaciół.', 'Get a new life, new friends,'],
  ['rico', 36.8, 40, 'Nową rodzinę. Nowego siebie?', 'new family, a new you?'],
  ['mr-howl', 43, 47, 'Jak pewnie zauważyliście, mamy dziś nowego przyjaciela.', 'As you may have noticed, we have a new friend with us today.'],
  ['mr-howl', 47.2, 50.7, 'Żeby uczcić tę okazję, przeprowadzimy test.', 'To celebrate the occasion, we will be running a test.'],
  ['mylo', 52, 54.5, 'Co się dzieje? Gdzie ja jestem?', "What's happening? Where am I?", 'panic'],
  ['ivy', 55, 59, 'Nasz szef, Pan Howl, uważa, że wyrządziliśmy światu krzywdę,', "Higher up, Mr. Howl believes we've done the world wrong."],
  ['ivy', 59.2, 62.6, 'więc poddaje nas próbom, żeby sprawdzić, czy zasługujemy na odkupienie.', "So, we're being tested to see if we can be redeemed."],
  ['rico', 65, 67.2, 'Wierzysz, że każdego da się odkupić?', 'Do you believe anyone can be redeemed?', 'serious'],
  ['rico', 67.8, 72.3, 'Że odpowiednim poświęceniem można zmyć swoje grzechy? Czy...', 'With enough sacrifice, you should be able to wipe your sins clean. Or'],
  ['mylo', 72.6, 73.2, 'Czy?', 'Or?', 'whisper'],
  ['rico', 73.6, 76, 'uważasz, że zostają z tobą na zawsze?', 'do you think they should stay with you forever?', 'serious'],
  ['rico', 76.2, 79.2, 'Prześladują cię bez względu na wszystko?', 'Haunting you, no matter what?', 'angry'],
  ['mylo', 80, 81, 'Nie wiem.', "I don't know.", 'whisper'],
  ['rico', 81.4, 84, 'Cóż, chcesz wiedzieć, co ja myślę?', 'Well, want to know what I think?'],
  ['rico', 92, 93.8, 'Witaj, chłopczyku.', 'Hello, little boy.', 'whisper', 'Do sprawdzenia w filmie: kto to mówi'],
  ['ivy', 98, 102.2, 'Mylo... nie wiem, jak to miejsce wygląda teraz z twojej perspektywy,', "Mylo, I'm not sure what this place looks like to you right now,"],
  ['ivy', 102.8, 107.4, 'ale tu jest, cóż... mówiąc krótko, istne piekło.', 'but this place is well, H E double hockey sticks, to put it short.', 'sad'],
  ['malachi', 111, 113.2, 'Ludzie nie żyją tu długo.', "People don't last long here.", 'serious'],
  ['malachi', 114, 118.6, 'Najlepsze, co możesz dla siebie zrobić... to się nie przywiązywać.', 'The best thing you can do for yourself is not get attached.', 'sad'],
];

const ID = /^trailer-line-(\d+)$/;

export function buildTrailerCues(characters: readonly DubCharacter[]): DubCue[] {
  return LINES.map(([who, start, end, text, textAlt, emotion, voiceNote], i) => ({
    id: `trailer-line-${i + 1}`,
    characterId: characters.find((c) => c.id.startsWith(`${who}-`))!.id,
    text,
    textAlt,
    startSec: start,
    durationSec: Number((end - start).toFixed(2)),
    pauseAfterSec: 0,
    emotion: emotion ?? 'neutral',
    voiceNote,
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.02,
    fadeOutSec: 0.02,
    clipGain: 1,
    reviewStatus: 'todo',
    comments: [],
  }));
}

/** The Polish trailer script, whether or not the times are still a draft. */
export function isTrailerScript(project: Pick<DubbingProject, 'cues'>): boolean {
  return project.cues.length > 0 && project.cues.every((c) => ID.test(c.id));
}

/** Nobody has set the lines by the film yet: all of them are where the draft put them. */
export function hasDraftTimes(project: Pick<DubbingProject, 'cues'>): boolean {
  return isTrailerScript(project) && project.cues.every((c) => c.startSec === LINES[Number(ID.exec(c.id)?.[1]) - 1]?.[1]);
}

export function heardFromCaptions(
  captions: ReadonlyArray<{ start?: number; end?: number; startSec?: number; durationSec?: number; text: string; textAlt?: string }>
): HeardLine[] {
  return captions.map((c) => {
    const start = c.start ?? c.startSec ?? 0;
    const end = c.end ?? start + (c.durationSec ?? 0);
    return { start, end, text: (c.textAlt || c.text).trim() };
  }).filter((h) => h.text && h.end > h.start);
}

/** The project with lines set by what is heard in the film, or null when that is not possible. */
export function timeTrailer(project: DubbingProject, heard: readonly HeardLine[]): DubbingProject | null {
  if (!isTrailerScript(project)) return null;
  // A new MP4 can replace YouTube timing, but not once someone has recorded.
  if (!hasDraftTimes(project) && project.cues.some((c) => c.takes.length > 0)) return null;
  const cues = timeLinesByFilm(project.cues, heard);
  return cues && { ...project, cues };
}

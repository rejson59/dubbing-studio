/**
 * Complete Polish dubbing script for "Paws of Purity — Pilot" (25:38 / 1538 s),
 * split into individual playable/recordable cues mapped to the official cast
 * with chapter markers (Rozdziały 1–8) and zero same-speaker overlaps.
 */

import type { CueEmotion, DubCharacter, DubCue, DubbingProject, TimelineMarker, VoicePresetId } from '../types/dubbing.ts';
import { cloneVoicePreset } from './voicePresets.ts';

export interface PilotCastSeed {
  id: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  defaultVoicePreset: VoicePresetId;
  demoPitchHz: number;
}

export const PAWS_PILOT_CAST: PilotCastSeed[] = [
  { id: 'pop-mylo', name: 'Mylo Weathers', role: 'Uczestnik programu Clean Slate', color: '#e35b64', avatarEmoji: '🐱', defaultVoicePreset: 'clean', demoPitchHz: 195 },
  { id: 'pop-sox', name: 'Sox', role: 'Uczestnik programu Clean Slate', color: '#ffa94d', avatarEmoji: '🧦', defaultVoicePreset: 'buddy', demoPitchHz: 185 },
  { id: 'pop-ivy', name: 'Ivy Evergreen', role: 'Uczestniczka programu Clean Slate', color: '#63e6be', avatarEmoji: '🌿', defaultVoicePreset: 'clean', demoPitchHz: 240 },
  { id: 'pop-malachi', name: 'Malachi (Mal)', role: 'Jeden z pierwszych · Szuka Shiloha', color: '#74c0fc', avatarEmoji: '🐾', defaultVoicePreset: 'studio_pro', demoPitchHz: 165 },
  { id: 'pop-shiloh', name: 'Shiloh', role: 'Zaginiony przyjaciel Malachiego', color: '#d0bfff', avatarEmoji: '✨', defaultVoicePreset: 'clean', demoPitchHz: 210 },
  { id: 'pop-rico', name: 'Rico', role: 'Antagonista · Prawa ręka Mr. Howla', color: '#ff6b6b', avatarEmoji: '🦝', defaultVoicePreset: 'radio', demoPitchHz: 160 },
  { id: 'pop-mr-howl', name: 'Mr. Howl', role: 'Nadzorca programu Clean Slate', color: '#d8c0c3', avatarEmoji: '👁️', defaultVoicePreset: 'boss', demoPitchHz: 115 },
  { id: 'pop-announcer', name: 'Głos / Komunikat', role: 'Komunikaty placówki i dzieci', color: '#faa2c1', avatarEmoji: '📢', defaultVoicePreset: 'radio', demoPitchHz: 215 },
];

type SpeakerSlug =
  | 'mylo'
  | 'sox'
  | 'ivy'
  | 'malachi'
  | 'shiloh'
  | 'rico'
  | 'howl'
  | 'announcer';

const SLUG_TO_ID: Record<SpeakerSlug, string> = {
  mylo: 'pop-mylo',
  sox: 'pop-sox',
  ivy: 'pop-ivy',
  malachi: 'pop-malachi',
  shiloh: 'pop-shiloh',
  rico: 'pop-rico',
  howl: 'pop-mr-howl',
  announcer: 'pop-announcer',
};

interface BeatLine {
  s: SpeakerSlug;
  t: string;
  emotion?: CueEmotion;
  note?: string;
}

interface PilotBeat {
  atSec: number;
  endSec?: number;
  lines: BeatLine[];
}

export const PAWS_PILOT_CHAPTERS: Array<{ id: string; timeSec: number; label: string; color: string }> = [
  { id: 'pop-ch-1', timeSec: 16, label: 'Rozdz. 1: Tajemnicze spotkanie', color: '#74c0fc' },
  { id: 'pop-ch-2', timeSec: 216, label: 'Rozdz. 2: Przybycie do placówki', color: '#ff6b6b' },
  { id: 'pop-ch-3', timeSec: 460, label: 'Rozdz. 3: Zespół i misja', color: '#63e6be' },
  { id: 'pop-ch-4', timeSec: 636, label: 'Rozdz. 4: Test w sierocińcu', color: '#ffa94d' },
  { id: 'pop-ch-5', timeSec: 814, label: 'Rozdz. 5: Wewnętrzne konflikty', color: '#d0bfff' },
  { id: 'pop-ch-6', timeSec: 1037, label: 'Rozdz. 6: Polowanie się zaczyna', color: '#e35b64' },
  { id: 'pop-ch-7', timeSec: 1225, label: 'Rozdz. 7: Tragiczna strata', color: '#ff5252' },
  { id: 'pop-ch-8', timeSec: 1389, label: 'Rozdz. 8: Cena odkupienia', color: '#d8c0c3' },
];

const PILOT_BEATS: PilotBeat[] = [
  // Rozdział 1: Tajemnicze spotkanie (0:16 – 3:35)
  {
    atSec: 16,
    lines: [
      { s: 'shiloh', t: 'Chodź, pogadajmy o tym.' },
      { s: 'malachi', t: 'Nie ma o czym gadać.' },
      { s: 'shiloh', t: 'Jak wrócimy teraz, może nawet nie zauważą, że nas nie było.' },
    ],
  },
  {
    atSec: 25,
    lines: [
      { s: 'malachi', t: 'Świetnie. To wracaj sam do sierocińca.', emotion: 'angry' },
      { s: 'shiloh', t: 'Wiesz, że nie mogę.' },
      { s: 'malachi', t: 'Przed chwilą mówiłeś co innego.' },
      { s: 'shiloh', t: 'Przecież wiesz,' },
    ],
  },
  {
    atSec: 34,
    lines: [
      { s: 'shiloh', t: 'nie to miałem na myśli. Tu na zewnątrz jest tak zimno.' },
      { s: 'malachi', t: 'Lepiej tu niż tam w środku.' },
    ],
  },
  {
    atSec: 44,
    lines: [
      { s: 'shiloh', t: 'Chodź, po prostu chodźmy, proszę.', emotion: 'sad' },
      { s: 'malachi', t: 'Wiesz, co mi zrobili?' },
    ],
  },
  {
    atSec: 52,
    lines: [
      { s: 'shiloh', t: 'Może teraz będzie... inaczej.' },
      { s: 'malachi', t: 'Shiloh, nic się nie zmieni, jeśli zostaniemy.' },
      { s: 'shiloh', t: 'Halo?', emotion: 'shock' },
    ],
  },
  {
    atSec: 66,
    lines: [
      { s: 'howl', t: 'Chciałeś to z powrotem? Cześć wam. Nie powinno was tu być tak późno... Gdzie są wasi rodzice?', emotion: 'whisper' },
    ],
  },
  {
    atSec: 78,
    lines: [
      { s: 'malachi', t: 'To nie twój interes. Musimy iść.', emotion: 'angry' },
      { s: 'howl', t: 'Nie możesz tam wrócić, Malachi.' },
    ],
  },
  {
    atSec: 86,
    lines: [
      { s: 'howl', t: 'Znowu cię skrzywdzą.' },
      { s: 'malachi', t: 'Skąd znasz moje imię?', emotion: 'shock' },
      { s: 'howl', t: 'Och, wiele rzeczy można usłyszeć, gdy mieszka się w' },
    ],
  },
  {
    atSec: 94,
    lines: [
      { s: 'howl', t: 'ciemności. Ale tu jest miło. Ludzie nie mogą cię skrzywdzić, jeśli nie potrafią cię znaleźć. Dlatego chowany to twoja ulubiona gra. Prawda?' },
    ],
  },
  {
    atSec: 106,
    lines: [
      { s: 'shiloh', t: 'Malachi, nie rozmawiaj z nim.', emotion: 'panic' },
      { s: 'howl', t: 'Nie chciałbyś czasem zacząć od nowa?' },
    ],
  },
  {
    atSec: 111,
    lines: [
      { s: 'howl', t: 'Dostać nowe życie, nowych przyjaciół. Nową rodzinę. Nowego siebie?' },
    ],
  },
  {
    atSec: 119,
    lines: [
      { s: 'malachi', t: 'Zawsze tylko tego chciałem.', emotion: 'sad' },
      { s: 'howl', t: 'Tutaj, w ciemności, każdy dostaje nową szansę. Dołącz do mnie.' },
    ],
  },
  {
    atSec: 129,
    lines: [
      { s: 'shiloh', t: 'Mal, nie! Mal!', emotion: 'panic' },
      { s: 'malachi', t: 'Och!', emotion: 'shock' },
    ],
  },
  {
    atSec: 140,
    lines: [{ s: 'malachi', t: 'Te wszystkie skazy, wolę wyrwać z siebie każdy błąd, by idealnym dla was być.', emotion: 'sad', note: 'Śpiew' }],
  },
  {
    atSec: 149,
    lines: [{ s: 'malachi', t: 'Bym zasługiwał w końcu na miłość twą. Chcę tylko wolnym stać się już, zmyj ze mnie to, czego w sobie tak nienawidzę.', emotion: 'sad', note: 'Śpiew' }],
  },
  {
    atSec: 158,
    lines: [{ s: 'malachi', t: 'Bym idealnym stać się bytem i kimś, kogo naprawdę będziesz chcieć.', emotion: 'sad', note: 'Śpiew' }],
  },
  {
    atSec: 167,
    lines: [{ s: 'malachi', t: 'Trzymaj nade mną nóż, dopóki będziesz patrzeć. Czy wierzysz, że naprawdę można odkupić winy?', emotion: 'sad', note: 'Śpiew' }],
  },
  {
    atSec: 179,
    endSec: 196,
    lines: [{ s: 'malachi', t: 'Wiesz, że na kolanach błagam, by ten szept wreszcie ucichł. Jeśli zostanę z tobą na zawsze, obiecuję – w końcu wystarczę.', emotion: 'sad', note: 'Śpiew' }],
  },
  {
    atSec: 207,
    lines: [
      { s: 'rico', t: 'O, obudziłeś się. Och, dawno nie miałem nowej zabawki do psucia.', emotion: 'sarcastic' },
    ],
  },

  // Rozdział 2: Przybycie do placówki (3:36 – 7:39)
  {
    atSec: 216,
    lines: [{ s: 'rico', t: 'Och! Pewnie jesteś zdezorientowany, przerażony i tak dalej, te wszystkie bzdury!', emotion: 'happy' }],
  },
  {
    atSec: 220,
    lines: [{ s: 'rico', t: 'Ale n-nie martw się. Stary dobry Rico zaraz cię we wszystko wprowadzi. Zostałeś wybrany przez wielkiego Pana' }],
  },
  {
    atSec: 228,
    lines: [{ s: 'rico', t: 'Howla. Widzi w tobie potencjał. Ale, eee... zobaczmy, co to takiego, co? Imię: Mylo Weathers, wiek: eee... 33.' }],
  },
  {
    atSec: 238,
    lines: [{ s: 'rico', t: 'Bla, bla... bla, bla, bla, bla... Fuj...', emotion: 'sarcastic' }],
  },
  {
    atSec: 241,
    lines: [{ s: 'rico', t: 'Firma ubezpieczeniowa? Pracujesz w ubezpieczeniach?! Stary, ale nuda! Eee... O!', emotion: 'shock' }],
  },
  {
    atSec: 249,
    lines: [{ s: 'rico', t: 'Tu się zaczyna coś ciekawego.' }],
  },
  {
    atSec: 250,
    lines: [{ s: 'rico', t: 'Miałeś żonę i córkę! Eee... po rozwodzie, co? Ooo, uuu!', emotion: 'sarcastic' }],
  },
  {
    atSec: 257,
    lines: [{ s: 'rico', t: 'Kiedyś też lubiłeś przyćpać, co? O, o! Uuu, uuu, uuu!', emotion: 'sarcastic' }],
  },
  {
    atSec: 263,
    lines: [{ s: 'rico', t: 'Eee... czy te dwie rzeczy się łączą? Za bardzo się naćpałeś jak na gust swojej żonki? To układa się w jasny obrazek.' }],
  },
  {
    atSec: 271,
    lines: [
      { s: 'mylo', t: '(Stłumiony krzyk)', emotion: 'panic', note: 'Stłumiony krzyk' },
      { s: 'rico', t: 'Jezu, tylko się z tobą droczę. Nie znacie się już na żartach?' },
    ],
  },
  {
    atSec: 279,
    lines: [
      { s: 'mylo', t: 'Co chcesz powiedzieć? (Stłumiony krzyk)', emotion: 'panic', note: 'Stłumiony krzyk' },
      { s: 'rico', t: 'Dobra, dobra, dobra...' },
    ],
  },
  {
    atSec: 285,
    lines: [
      { s: 'mylo', t: 'AŁA! Co wy ze mną zrobicie?!', emotion: 'panic' },
      { s: 'rico', t: 'Ja?! Nic. Po prostu sobie siedzimy, poznajemy się.' },
      { s: 'mylo', t: 'Jeśli chodzi o kasę, którą wiszę...' },
    ],
  },
  {
    atSec: 293,
    lines: [
      { s: 'mylo', t: 'Przysięgam, załatwię to. Potrzebuję tylko trochę...' },
      { s: 'rico', t: 'Za bardzo się pocisz.' },
    ],
  },
  {
    atSec: 299,
    lines: [
      { s: 'rico', t: 'Tu wcale nie o to chodzi... zostałeś obdarowany.' },
      { s: 'mylo', t: 'Obdarowany?', emotion: 'shock' },
      { s: 'rico', t: 'Tak, tak...' },
    ],
  },
  {
    atSec: 306,
    lines: [{ s: 'rico', t: 'Dobrotliwy Pan Howl podarował ci szansę na odkupienie, żeby cię ocalić!' }],
  },
  {
    atSec: 314,
    lines: [
      { s: 'mylo', t: 'Ocalić mnie? Przed czym niby?', emotion: 'shock' },
      { s: 'rico', t: 'Oj, daj spokój. Przed samym sobą, kolego!' },
    ],
  },
  {
    atSec: 320,
    lines: [
      { s: 'mylo', t: 'Nie wiem, o czym ty mówisz...' },
      { s: 'rico', t: 'Heh, nieważne. Wyrobisz się w swoim czasie. O!' },
    ],
  },
  {
    atSec: 328,
    lines: [{ s: 'rico', t: 'Mam do ciebie jedno pytanie. Wierzysz, że każdego da się odkupić? Że odpowiednim poświęceniem można zmyć' }],
  },
  {
    atSec: 336,
    lines: [{ s: 'rico', t: 'swoje grzechy?! Czy... czy uważasz, że zostają z tobą na zawsze?! Prześladują cię bez względu na wszystko?!', emotion: 'happy' }],
  },
  {
    atSec: 346,
    lines: [
      { s: 'mylo', t: 'Nie wiem.' },
      { s: 'rico', t: 'Cóż, chcesz wiedzieć, co ja myślę?' },
    ],
  },
  {
    atSec: 350,
    lines: [{ s: 'rico', t: 'Myślę, że ludzie po prostu rodzą się tacy, jacy są. Nieważne, jak bardzo próbujemy się zmienić, zawsze dzieli nas jeden krok od pokazania' }],
  },
  {
    atSec: 358,
    lines: [{ s: 'rico', t: 'prawdziwego siebie. Więc czemu tego nie zaakceptować? Ale, eee... ej, nie nakabluj na mnie, że tak powiedziałem,' }],
  },
  {
    atSec: 366,
    lines: [{ s: 'rico', t: 'okej? Uff, Pan Howl by mnie... zabił. O, ale hej,' }],
  },
  {
    atSec: 375,
    lines: [
      { s: 'rico', t: 'odpocznij sobie, będziemy się widywać znacznie częściej.' },
      { s: 'mylo', t: 'Czekaj, nie, nie, nie, NIE!', emotion: 'panic' },
    ],
  },
  {
    atSec: 389,
    lines: [
      { s: 'mylo', t: 'AAH! Odejdź ode mnie!', emotion: 'panic' },
      { s: 'sox', t: 'Przepraszam, przepraszam. Nie chciałem cię wystraszyć.', emotion: 'shock' },
      { s: 'ivy', t: 'Jezu. W końcu się obudził, co?' },
    ],
  },
  {
    atSec: 397,
    lines: [
      { s: 'ivy', t: 'Myślałam, że Rico tym razem naprawdę kogoś zabił.' },
      { s: 'mylo', t: 'Co się dzieje? Gdzie ja jestem?', emotion: 'panic' },
      { s: 'sox', t: 'Nie martw się.' },
    ],
  },
  {
    atSec: 405,
    lines: [
      { s: 'sox', t: 'Nie skrzywdzimy cię.' },
      { s: 'ivy', t: 'Słuchaj. Wiem, na twoim miejscu też byłam skołowana. Jesteś, cóż... w miejscu, które nazywamy domem.' },
      { s: 'mylo', t: 'Domem?' },
    ],
  },
  {
    atSec: 416,
    lines: [
      { s: 'mylo', t: 'To nie jest mój dom...' },
      { s: 'ivy', t: 'Cóż, teraz już jest.' },
    ],
  },
  {
    atSec: 421,
    lines: [
      { s: 'mylo', t: 'Dlaczego? Nic nie rozumiem.' },
      { s: 'ivy', t: 'Jesteś Grzesznikiem, staruszku, i trafiłeś tu, żeby dostąpić odkupienia albo' },
    ],
  },
  {
    atSec: 429,
    lines: [
      { s: 'ivy', t: 'czegoś w tym stylu. Albo najpewniej zginąć.' },
      { s: 'mylo', t: 'Zginąć?!', emotion: 'shock' },
    ],
  },
  {
    atSec: 433,
    lines: [
      { s: 'sox', t: 'Nie! Nie zginąć.' },
      { s: 'ivy', t: 'No, może...' },
    ],
  },
  {
    atSec: 437,
    lines: [{ s: 'sox', t: 'Słuchaj, wszyscy... cóż, nasz szef, Pan Howl, uważa, że wyrządziliśmy światu krzywdę,' }],
  },
  {
    atSec: 444,
    lines: [
      { s: 'sox', t: 'więc poddaje nas próbom, żeby sprawdzić, czy zasługujemy na odkupienie.' },
      { s: 'mylo', t: 'Odkupienie?! Nie powinno mnie tu być...', emotion: 'angry' },
      { s: 'sox', t: 'Wiem, że trudno to przetrawić, ale...' },
    ],
  },
  {
    atSec: 452,
    lines: [{ s: 'howl', t: 'Pobudka, kociaki. Jak pewnie zauważyliście, mamy dziś nowego przyjaciela, więc żeby uczcić tę okazję...' }],
  },

  // Rozdział 3: Zespół i misja (7:40 – 10:35)
  {
    atSec: 460,
    lines: [{ s: 'howl', t: 'Przeprowadzimy test. Liczę na to, że wszyscy pomożecie mu przywyknąć do naszego świata.' }],
  },
  {
    atSec: 468,
    lines: [
      { s: 'howl', t: 'Uczestnikami dzisiejszych prób będą: Mylo, Ivy, Mal oraz Sox.' },
      { s: 'ivy', t: 'Sox? Cholera...', emotion: 'angry' },
    ],
  },
  {
    atSec: 487,
    lines: [{ s: 'ivy', t: 'Sox?' }],
  },
  {
    atSec: 488,
    lines: [{ s: 'sox', t: 'W porządku. I tak w końcu by mnie wybrali, ale ostatnim razem...' }],
  },
  {
    atSec: 493,
    lines: [
      { s: 'ivy', t: 'Przysięgam... nie pozwolę, żeby to się powtórzyło.' },
      { s: 'sox', t: 'Ej, uciekłaś beze mnie!' },
      { s: 'ivy', t: 'Och, przepraszam.' },
    ],
  },
  {
    atSec: 500,
    lines: [
      { s: 'ivy', t: 'To było ważne. I, ech... szkoda, że nie ma więcej czasu, żeby to wszystko wyjaśnić... Dobra, dobra, przedstawmy się. Jestem Ivy,' },
    ],
  },
  {
    atSec: 508,
    lines: [
      { s: 'ivy', t: 'a to jest Sox! A ty?' },
      { s: 'mylo', t: 'Mylo...' },
    ],
  },
  {
    atSec: 512,
    lines: [
      { s: 'ivy', t: 'Mylo! Super! Dobra. Więc tak: czekamy na pociąg, wsiadamy, robimy parę zadań czy coś i wracamy tutaj.', emotion: 'happy' },
    ],
  },
  {
    atSec: 520,
    lines: [
      { s: 'ivy', t: 'Bułka z masłem.' },
      { s: 'sox', t: 'Daj spokój, Ivy, wiesz, że to bagatelizujesz. A co, jeśli znowu ktoś zginie?' },
      { s: 'ivy', t: 'To się nie stanie, Sox.' },
    ],
  },
  {
    atSec: 528,
    lines: [
      { s: 'ivy', t: 'Plan się nie zmienia. Przejdziemy te testy i pojedziemy na moje ranczo, tak jak obiecałam.' },
      { s: 'sox', t: 'Z końmi?' },
    ],
  },
  {
    atSec: 535,
    lines: [
      { s: 'ivy', t: 'Tak! Możesz nawet jednego nazwać.' },
      { s: 'mylo', t: 'Ja... potrzebuję chwili.' },
      { s: 'mylo', t: 'Ranczo?' },
    ],
  },
  {
    atSec: 543,
    lines: [
      { s: 'ivy', t: 'To chłopak z miasta. Nigdy nie był na takiej wsi, na jakiej ja dorastałam.' },
      { s: 'mylo', t: 'O,' },
    ],
  },
  {
    atSec: 551,
    lines: [
      { s: 'mylo', t: 'o co chodzi z tym posągiem?' },
      { s: 'ivy', t: 'O, to jest, eee...' },
      { s: 'malachi', t: 'siema.' },
      { s: 'mylo', t: 'O mój Boże, ostrzegaj następnym razem!', emotion: 'shock' },
    ],
  },
  {
    atSec: 559,
    lines: [
      { s: 'ivy', t: 'Co ten ministrant tam wyprawia? Pociąg nam ucieknie.' },
      { s: 'sox', t: 'Daj mu chwilę.' },
      { s: 'ivy', t: 'Nieważne.' },
    ],
  },
  {
    atSec: 567,
    lines: [
      { s: 'malachi', t: 'Wsiadajcie już do tego pociągu. Chcę wrócić do czytania.', emotion: 'sarcastic' },
      { s: 'ivy', t: 'Dla nas to nie takie proste. Ale ma rację.' },
    ],
  },
  {
    atSec: 575,
    lines: [
      { s: 'ivy', t: 'Musimy wsiąść do tego pociągu. Chodź, Sox.' },
      { s: 'mylo', t: 'Więc dokąd nas to dokładnie zabierze?' },
    ],
  },
  {
    atSec: 585,
    lines: [
      { s: 'malachi', t: 'Ej, wyluzuj, dziadku. Powie nam, jak dojedziemy.', emotion: 'sarcastic' },
      { s: 'ivy', t: 'Mal, daj spokój, jest nowy.' },
      { s: 'malachi', t: 'Masz rację. Więc nie bądź kulą u nogi, dobra?' },
    ],
  },
  {
    atSec: 594,
    lines: [
      { s: 'malachi', t: 'Mamy już w drużynie tego tutaj.' },
      { s: 'ivy', t: 'Ej! Pilnuj własnego nosa, Mal!', emotion: 'angry' },
      { s: 'malachi', t: 'Uwierz mi, taki mam plan.' },
    ],
  },
  {
    atSec: 604,
    lines: [
      { s: 'announcer', t: 'Następny przystanek: sierociniec.' },
      { s: 'ivy', t: 'Daj spokój, sam nas poganiałeś.' },
      { s: 'malachi', t: 'Ta... ta...' },
    ],
  },
  {
    atSec: 627,
    lines: [
      { s: 'announcer', t: 'Witamy w Sierocińcu Brownsdale.' },
      { s: 'ivy', t: 'Brownsdale. Mówi ci to coś?' },
      { s: 'malachi', t: 'Nie.' },
    ],
  },

  // Rozdział 4: Test w sierocińcu (10:36 – 13:33)
  {
    atSec: 636,
    lines: [
      { s: 'malachi', t: 'W ogóle.' },
      { s: 'howl', t: 'Święta to czas pełen cudów i radości.' },
    ],
  },
  {
    atSec: 651,
    lines: [{ s: 'howl', t: 'Jednak nie każde dziecko może świętować takie chwile, a już na pewno nie dzieci z Brownsdale.' }],
  },
  {
    atSec: 660,
    lines: [
      { s: 'howl', t: 'Dajcie tej trójce dzieci wybrany przez was prezent, a uznamy sprawę za załatwioną.' },
      { s: 'mylo', t: 'Co to do cholery jest?', emotion: 'shock' },
    ],
  },
  {
    atSec: 667,
    lines: [
      { s: 'sox', t: 'Aww, są urocze~' },
      { s: 'ivy', t: 'I bezduszne...' },
    ],
  },
  {
    atSec: 671,
    lines: [
      { s: 'mylo', t: 'Czy te rzeczy żyją?' },
      { s: 'ivy', t: 'Ta, jakimś cudem.' },
      { s: 'mylo', t: 'Więc co właściwie zalicza się jako prezent?' },
    ],
  },
  {
    atSec: 679,
    lines: [
      { s: 'ivy', t: 'Cóż, eee... zgaduję, że cokolwiek zechcemy? Czekaj, Mal, dokąd idziesz?' },
    ],
  },
  {
    atSec: 685,
    lines: [
      { s: 'malachi', t: 'Zrobić ten test.' },
      { s: 'ivy', t: 'Mal, mamy się trzymać razem!' },
    ],
  },
  {
    atSec: 688,
    lines: [
      { s: 'ivy', t: 'Te testy są niebezpieczne.' },
      { s: 'malachi', t: 'Nie słyszę cię!', emotion: 'sarcastic' },
      { s: 'ivy', t: 'Czemu tak trudno z nim współpracować?' },
      { s: 'sox', t: 'Po prostu robi, co chce,' },
    ],
  },
  {
    atSec: 696,
    lines: [
      { s: 'sox', t: 'ta. Jest taki zdystansowany i tajemniczy, czyli, eee... totalnie w twoim typie~', emotion: 'sarcastic' },
      { s: 'ivy', t: 'Ej!', emotion: 'angry' },
    ],
  },
  {
    atSec: 704,
    lines: [
      { s: 'ivy', t: 'Wolałabym umrzeć!' },
      { s: 'mylo', t: 'Ej, eee, Ivy? Nie mogłem nie usłyszeć... Niebezpieczne?' },
      { s: 'ivy', t: 'Och... ta.' },
    ],
  },
  {
    atSec: 712,
    lines: [
      { s: 'ivy', t: 'Skoro mamy chwilę oddechu, pewnie masz parę pytań.' },
      { s: 'sox', t: 'Mam... poszukać prezentów, póki rozmawiacie?' },
      { s: 'ivy', t: 'E-e, nie ma mowy, kolego!' },
    ],
  },
  {
    atSec: 721,
    lines: [
      { s: 'ivy', t: 'Nie spuszczę cię z oka. Sadzaj tyłek na miejscu. Mówiąc najprościej, dla Pana Howla to wszystko to tylko jakaś gra,' },
    ],
  },
  {
    atSec: 730,
    lines: [
      { s: 'ivy', t: 'co znaczy, że nie jesteśmy tu sami. Zakładam, że poznałeś już jego pomagiera, Rico.' },
      { s: 'mylo', t: 'Tego szopa?' },
      { s: 'ivy', t: 'Tak.' },
    ],
  },
  {
    atSec: 738,
    lines: [{ s: 'ivy', t: 'Więc ta nasza mała przystań, w której byłeś, to bezpieczna strefa. Jednak gdy tylko wsiadamy do pociągu, trafiamy na tak zwane Pustkowia.' }],
  },
  {
    atSec: 746,
    lines: [
      { s: 'ivy', t: 'To teren łowiecki Rico.' },
      { s: 'mylo', t: 'To czemu po prostu mnie nie zabił, gdy byłem związany?' },
      { s: 'ivy', t: 'Bo Pan Howl' },
    ],
  },
  {
    atSec: 753,
    lines: [
      { s: 'ivy', t: 'jeszcze mu na to nie pozwala. Jest szalony, ale w gruncie rzeczy to tylko marionetka.' },
      { s: 'mylo', t: 'A jak mogę stąd wyjść?' },
      { s: 'ivy', t: 'W oczach Pana Howla...' },
    ],
  },
  {
    atSec: 762,
    lines: [{ s: 'ivy', t: 'musisz odkupić winy za to, co zrobiłeś.' }],
  },
  {
    atSec: 765,
    lines: [
      { s: 'ivy', t: 'Tylko tak cię wypuści.' },
      { s: 'sox', t: 'Nie tylko tak!' },
      { s: 'ivy', t: 'Sox, nie...' },
    ],
  },
  {
    atSec: 770,
    lines: [{ s: 'sox', t: 'To jest Shiloh. Był pierwszą i jedyną osobą, która dostąpiła odkupienia i... opuściła placówkę. Nie ma go już od jakiegoś czasu... Ale jestem pewien, że wróci po nas lada dzień.' }],
  },
  {
    atSec: 779,
    lines: [
      { s: 'ivy', t: 'Ale to tylko pobożne życzenia. Nie wiemy, czy naprawdę wróci.' },
      { s: 'sox', t: 'Wróci.' },
    ],
  },
  {
    atSec: 794,
    lines: [{ s: 'malachi', t: 'Co to za chory żart, Howl? Wszystko jest dokładnie tak, jak to zostawiłem...', emotion: 'angry' }],
  },
  {
    atSec: 805,
    lines: [{ s: 'malachi', t: 'Co tu się do cholery dzieje?! Nawet ulubiona zabawka Shiloha... Skąd oni...', emotion: 'shock' }],
  },

  // Rozdział 5: Wewnętrzne konflikty (13:34 – 17:16)
  {
    atSec: 814,
    lines: [{ s: 'shiloh', t: 'Hej, Malachi.', emotion: 'whisper' }],
  },
  {
    atSec: 818,
    lines: [
      { s: 'sox', t: 'A co z tym samolotem?' },
      { s: 'ivy', t: 'Serio, samolot?' },
      { s: 'sox', t: 'Co? Jako dziecko miałem różowy samolocik.' },
    ],
  },
  {
    atSec: 825,
    lines: [{ s: 'sox', t: 'Ale mój tata go wyrzucił, bo uznał, że jestem zbyt dziewczęcy...', emotion: 'sad' }],
  },
  {
    atSec: 828,
    lines: [
      { s: 'ivy', t: 'No i spójrz, jak skończyłeś.', emotion: 'sarcastic' },
      { s: 'sox', t: 'Hej, wezmę to za komplement.' },
    ],
  },
  {
    atSec: 833,
    lines: [
      { s: 'mylo', t: 'Czemu ty się w ogóle tak ubierasz?' },
      { s: 'sox', t: 'O co ci chodzi?' },
      { s: 'mylo', t: 'No, w te wszystkie babskie ciuchy? To jest dla dziewczyn, nie?' },
      { s: 'ivy', t: 'Mylo!', emotion: 'angry' },
    ],
  },
  {
    atSec: 845,
    lines: [
      { s: 'sox', t: 'Muszę zaczerpnąć powietrza.', emotion: 'sad' },
      { s: 'ivy', t: 'Ej, trzymaj się blisko, okej?' },
      { s: 'sox', t: 'Nieważne.' },
    ],
  },
  {
    atSec: 855,
    lines: [
      { s: 'ivy', t: 'Czemu to powiedziałeś?!', emotion: 'angry' },
      { s: 'mylo', t: 'Nie wolno było tego mówić?' },
    ],
  },
  {
    atSec: 858,
    lines: [
      { s: 'ivy', t: 'Nie! Wiesz, jak trudno jest już teraz ciągać go po tych testach tak, żeby samemu nie zginąć?', emotion: 'angry' },
      { s: 'ivy', t: 'Przepraszam. Przepraszam...', emotion: 'sad' },
    ],
  },
  {
    atSec: 869,
    lines: [
      { s: 'ivy', t: 'Nie chciałam wybuchnąć. Po prostu... bardzo zależy mi na Soxie i...' },
      { s: 'mylo', t: 'Ojej, hej, co się stało?' },
    ],
  },
  {
    atSec: 880,
    lines: [{ s: 'ivy', t: 'Po prostu... miałam nadzieję, że tak nie odejdzie i że pogadamy...', emotion: 'sad' }],
  },
  {
    atSec: 884,
    lines: [{ s: 'ivy', t: 'Nie mogę go tak ciągle chronić. Chciałabym, żeby takie sytuacje zdarzały się rzadko, ale... tak nie jest.', emotion: 'sad' }],
  },
  {
    atSec: 894,
    lines: [
      { s: 'ivy', t: 'Chcę, żeby się otworzył, ale nie czuję, żebym wystarczała. Nie wiem, jak się nim zająć.', emotion: 'sad' },
      { s: 'mylo', t: 'Ja, eee... sam kiedyś byłem ojcem,' },
    ],
  },
  {
    atSec: 904,
    lines: [
      { s: 'mylo', t: 'opiekowałem się córką. Ale, cóż, sam fakt, że jestem w placówce odkupienia, mówi sam za siebie.' },
      { s: 'ivy', t: 'Co zrobiłeś?' },
    ],
  },
  {
    atSec: 913,
    lines: [
      { s: 'mylo', t: 'Coś, z czym nie jestem jeszcze gotowy się zmierzyć.' },
      { s: 'ivy', t: 'Mylo... nie wiem, jak to miejsce wygląda teraz z twojej perspektywy,' },
    ],
  },
  {
    atSec: 923,
    lines: [{ s: 'ivy', t: 'ale tu jest, cóż... mówiąc krótko, istne piekło. Jesteśmy tu z Soxem uwięzieni od około roku.' }],
  },
  {
    atSec: 932,
    lines: [{ s: 'ivy', t: 'Walczymy o życie. Na początku wszystko wygląda niewinnie. Jak teraz, gdy zbieramy prezenty dla dzieciaków! Brzmi miło.' }],
  },
  {
    atSec: 941,
    lines: [{ s: 'ivy', t: 'Ale koniec końców to tylko pretekst, żeby wyprowadzić nas na teren łowiecki.' }],
  },
  {
    atSec: 946,
    lines: [
      { s: 'mylo', t: 'Cóż, może niedługo uda wam się wyjść.' },
      { s: 'ivy', t: 'Naszą największą szansą jest powrót Shiloha. Sox naprawdę wierzy, że on wróci.' },
    ],
  },
  {
    atSec: 954,
    lines: [{ s: 'ivy', t: 'Ale my nawet nie wiemy, czy on w ogóle stąd wyszedł. Nawet jeśli tak, nie winiłabym go, gdyby się za siebie nie obejrzał.' }],
  },
  {
    atSec: 963,
    lines: [{ s: 'ivy', t: 'Po prostu... boję się... I szczerze mówiąc, mniej o siebie. Sox jest dla mnie jak młodszy brat,', emotion: 'sad' }],
  },
  {
    atSec: 971,
    lines: [{ s: 'ivy', t: 'ale jak mam go tu chronić? Pewnego dnia może trafić na test, w którym mnie nie będzie, i nikt nie potrzyma go za rękę tak jak ja.', emotion: 'sad' }],
  },
  {
    atSec: 982,
    lines: [
      { s: 'ivy', t: 'Przepraszam, przepraszam... Nie powinnam zrzucać tego wszystkiego na ciebie...', emotion: 'sad' },
      { s: 'mylo', t: 'Nie, nie, w porządku.' },
    ],
  },
  {
    atSec: 988,
    lines: [
      { s: 'mylo', t: 'Żałuję tylko, że nie mam odpowiedzi, której mógłbym ci udzielić.' },
      { s: 'malachi', t: '(Krzyk Mala w oddali)', emotion: 'panic', note: 'Krzyk w oddali' },
      { s: 'ivy', t: 'To Mal!', emotion: 'shock' },
    ],
  },
  {
    atSec: 993,
    lines: [
      { s: 'ivy', t: 'P-powinnam to sprawdzić. Przypilnuj Soxa, proszę...' },
      { s: 'shiloh', t: 'Czemu mnie zostawiłeś, Malachi...', emotion: 'whisper' },
      { s: 'malachi', t: 'Nie zostawiłem cię!', emotion: 'panic' },
    ],
  },
  {
    atSec: 1002,
    lines: [
      { s: 'shiloh', t: 'Zostawiłeś mnie! Myślisz, że po tym wszystkim, co zrobili? Tak po prostu... pozwoliliby mi odejść? Wciąż tu jestem, Malachi...', emotion: 'whisper' },
    ],
  },
  {
    atSec: 1014,
    lines: [{ s: 'shiloh', t: 'Tu jest tak... z-zimno... J-ja chcę do domu...', emotion: 'sad' }],
  },
  {
    atSec: 1020,
    lines: [
      { s: 'ivy', t: 'Mal! Nic ci nie jest?', emotion: 'shock' },
      { s: 'malachi', t: 'Nie! To coś podszywa się pod Shiloha!', emotion: 'panic' },
      { s: 'shiloh', t: 'Proszę... pomóż mi... Mal...', emotion: 'whisper' },
    ],
  },
  {
    atSec: 1028,
    lines: [
      { s: 'malachi', t: 'To... nie jest Shiloh.' },
      { s: 'mylo', t: 'Hej, Sox.' },
      { s: 'sox', t: 'Hej...' },
    ],
  },

  // Rozdział 6: Polowanie się zaczyna (17:17 – 20:24)
  {
    atSec: 1037,
    lines: [
      { s: 'mylo', t: 'Słuchaj, przepraszam za to, co powiedziałem. Nie miałem tego na myśli w ten sposób.' },
      { s: 'sox', t: 'W porządku... słyszałem o wiele gorsze rzeczy od ojca.' },
    ],
  },
  {
    atSec: 1046,
    lines: [
      { s: 'sox', t: 'Chyba po prostu muszę być w tym wszystkim trochę bardziej pewny siebie.' },
      { s: 'mylo', t: 'Powinieneś czuć się swobodnie, będąc sobą.' },
      { s: 'sox', t: 'Chciałbym, żeby to było takie proste.' },
    ],
  },
  {
    atSec: 1055,
    lines: [
      { s: 'mylo', t: 'Powinniśmy, eee... poszukać innych prezentów.' },
      { s: 'sox', t: 'Dobry pomysł. Jestem dla niej ciężarem,' },
    ],
  },
  {
    atSec: 1065,
    lines: [
      { s: 'sox', t: 'prawda?', emotion: 'sad' },
      { s: 'mylo', t: 'Słyszałeś to wszystko?' },
      { s: 'sox', t: 'Trudno było nie usłyszeć... Nigdy nie słyszałem, żeby Ivy płakała.' },
      { s: 'mylo', t: 'To nie twoja wina.' },
    ],
  },
  {
    atSec: 1074,
    lines: [
      { s: 'mylo', t: 'To miejsce ma nas złamać. Jak to niby miałaby być twoja wina?' },
      { s: 'sox', t: 'Brzmiała, jakby bardziej martwiła się o moje życie niż o własne...', emotion: 'sad' },
    ],
  },
  {
    atSec: 1081,
    lines: [
      { s: 'sox', t: 'Jak mam się z tym czuć?' },
      { s: 'mylo', t: 'Moja córka była podobna. Jej poczucie własnej wartości zależało od tego, co myśleli o niej inni.' },
    ],
  },
  {
    atSec: 1091,
    lines: [
      { s: 'mylo', t: 'Chyba nie najlepiej okazywałem jej swoją wdzięczność...' },
      { s: 'sox', t: 'Więc może o tym powinniście porozmawiać, jak to się skończy.' },
    ],
  },
  {
    atSec: 1100,
    lines: [
      { s: 'mylo', t: 'Ta, mówiła, że chciałaby, żebym więcej rozmawiał. Więc to chyba dobry początek.' },
      { s: 'sox', t: 'Jezu...', emotion: 'shock' },
    ],
  },
  {
    atSec: 1108,
    lines: [
      { s: 'mylo', t: 'Co tu się stało?' },
      { s: 'sox', t: 'Na środku leży lalka. To mógłby być dobry prezent. Nie wiem, czy mam ochotę to brać.' },
    ],
  },
  {
    atSec: 1118,
    lines: [
      { s: 'sox', t: 'Dobra, dam radę. Chyba...' },
      { s: 'mylo', t: 'SOX, UWAŻAJ!', emotion: 'panic' },
    ],
  },
  {
    atSec: 1134,
    lines: [
      { s: 'sox', t: 'ZDEJMIJCIE GO ZE MNIE! PROSZĘ! ZDEJMIJCIE GO!', emotion: 'panic' },
      { s: 'mylo', t: 'NIE RUSZAJ SIĘ!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1147,
    lines: [
      { s: 'sox', t: 'Ty... naprawdę mnie uratowałeś.', emotion: 'shock' },
      { s: 'mylo', t: 'Prawie sobie przy tym kręgosłup wyrwałem, ale tak...' },
    ],
  },
  {
    atSec: 1156,
    lines: [
      { s: 'sox', t: 'Ja... eee, zazwyczaj spodziewam się, że ludzie po prostu uciekną.' },
      { s: 'mylo', t: 'Cóż, może Ivy nie musi być jedyną osobą, która ma na ciebie oko.' },
    ],
  },
  {
    atSec: 1166,
    lines: [{ s: 'ivy', t: 'Co to znaczy, że to nie Shiloh? ON TU JEST!', emotion: 'shock' }],
  },
  {
    atSec: 1169,
    lines: [
      { s: 'ivy', t: 'NIE WIDZISZ GO?!', emotion: 'panic' },
      { s: 'malachi', t: 'Ja...' },
    ],
  },
  {
    atSec: 1171,
    lines: [{ s: 'shiloh', t: 'Nie patrz na nią, Malachi... Spójrz. Na. Mnie...', emotion: 'whisper' }],
  },
  {
    atSec: 1177,
    lines: [{ s: 'shiloh', t: 'Spójrz, kogo zostawiłeś za sobą, bo po prostu nie chciałeś wydobrzeć. A teraz jestem zupełnie sam...', emotion: 'sad' }],
  },
  {
    atSec: 1186,
    lines: [{ s: 'shiloh', t: 'Tutaj na dole...', emotion: 'whisper' }],
  },
  {
    atSec: 1188,
    lines: [
      { s: 'shiloh', t: 'Z szopem...', emotion: 'whisper' },
      { s: 'rico', t: '(złowieszczy śmiech)', emotion: 'sarcastic', note: 'Złowieszczy śmiech' },
      { s: 'malachi', t: 'T-ty jesteś...', emotion: 'panic' },
    ],
  },
  {
    atSec: 1195,
    lines: [
      { s: 'rico', t: 'SIEMA, SIEROTO!', emotion: 'happy' },
      { s: 'ivy', t: '(odległy krzyk)', emotion: 'panic', note: 'Odległy krzyk' },
      { s: 'sox', t: 'To Ivy! Musimy jej pomóc!', emotion: 'panic' },
    ],
  },
  {
    atSec: 1215,
    lines: [{ s: 'sox', t: 'IVY!!!', emotion: 'panic' }],
  },
  {
    atSec: 1217,
    lines: [
      { s: 'announcer', t: 'Wszystkie prezenty zostały dostarczone. Proszę wrócić do pociągu.' },
      { s: 'rico', t: 'Słyszycie to, zwierzaczki? Czas się zawijaaaać!', emotion: 'happy' },
    ],
  },

  // Rozdział 7: Tragiczna strata (20:25 – 23:08)
  {
    atSec: 1225,
    lines: [{ s: 'rico', t: 'Może zostawicie mnie i małą Ivy sam na sam z naszymi sprawami... hm?', emotion: 'sarcastic' }],
  },
  {
    atSec: 1232,
    lines: [
      { s: 'ivy', t: 'Po prostu idźcie.', emotion: 'sad' },
      { s: 'sox', t: 'Pu-puść ją.', emotion: 'panic' },
      { s: 'ivy', t: 'Sox... proszę...' },
    ],
  },
  {
    atSec: 1242,
    lines: [{ s: 'rico', t: 'O, cóż to? Mały chłopczyk Sox naprawdę myśli, że w końcu się postawi i uratuje przyjaciół? No dalej...', emotion: 'sarcastic' }],
  },
  {
    atSec: 1250,
    lines: [{ s: 'rico', t: 'UDERZ MNIE!', emotion: 'angry' }],
  },
  {
    atSec: 1251,
    lines: [{ s: 'ivy', t: 'Sox, proszę... Po prostu idź...', emotion: 'sad' }],
  },
  {
    atSec: 1254,
    lines: [
      { s: 'ivy', t: 'Nie warto...' },
      { s: 'sox', t: 'Jak możesz tak mówić?! Mieliśmy wyjść stąd razem!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1259,
    lines: [
      { s: 'sox', t: 'NA RANCZO!', emotion: 'angry' },
      { s: 'ivy', t: 'To teraz nieważne, Sox...' },
      { s: 'sox', t: 'Ważne... Nie mogę znowu zostać sam.', emotion: 'sad' },
      { s: 'ivy', t: 'Sox...' },
    ],
  },
  {
    atSec: 1271,
    lines: [{ s: 'rico', t: '(złowieszczy śmiech) M-mm... mm... mo-może potrzebujesz trochę więcej motywacji.', emotion: 'sarcastic', note: 'Złowieszczy śmiech' }],
  },
  {
    atSec: 1278,
    lines: [
      { s: 'rico', t: 'Policzę do trzech... Raz!' },
      { s: 'sox', t: 'Zrobię to...', emotion: 'panic' },
    ],
  },
  {
    atSec: 1285,
    lines: [
      { s: 'ivy', t: 'Sox! Nie!', emotion: 'panic' },
      { s: 'rico', t: 'Dwa!!!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1288,
    lines: [
      { s: 'ivy', t: 'Sox, myślę, że lepiej będzie, jak...' },
      { s: 'ivy', t: 'AAAAARGH!!!', emotion: 'panic' },
    ],
  },
  {
    atSec: 1291,
    lines: [
      { s: 'rico', t: 'Zły wybór, koleżko.', emotion: 'sarcastic' },
      { s: 'ivy', t: 'SOX!', emotion: 'panic' },
      { s: 'sox', t: 'N-nie... N-nieeee...', emotion: 'panic' },
    ],
  },
  {
    atSec: 1303,
    lines: [
      { s: 'malachi', t: 'Jesteś dokładnie taki sam jak my wszyscy. Jego marionetka.', emotion: 'angry' },
      { s: 'rico', t: 'Trzy!!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1324,
    lines: [
      { s: 'mylo', t: 'Ivy...' },
      { s: 'mylo', t: 'MAL! Pomóż mi złapać Soxa!', emotion: 'panic' },
    ],
  },
  {
    atSec: 1330,
    lines: [
      { s: 'malachi', t: 'Wychodzimy.', emotion: 'angry' },
      { s: 'mylo', t: 'Mal! O CHOLERA JASNA!', emotion: 'shock' },
    ],
  },
  {
    atSec: 1339,
    lines: [
      { s: 'mylo', t: 'Nie możemy jej zostawić...', emotion: 'panic' },
      { s: 'malachi', t: 'Nie żyje.' },
      { s: 'mylo', t: 'Przepraszam...', emotion: 'sad' },
      { s: 'rico', t: 'Biedny, biedny Mylo, och, łe, łe, łe...', emotion: 'sarcastic' },
    ],
  },
  {
    atSec: 1347,
    lines: [
      { s: 'rico', t: 'Zostawiony sam, gdy najbardziej potrzebuje pomocy. Coś mi to przypomina...' },
      { s: 'mylo', t: 'ZAMKNIJ SIĘ!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1355,
    lines: [{ s: 'rico', t: 'Aww... trafiłem w czuły punkt? Nie lubisz rozmawiać o swojej rodzinie, co, Mylo?', emotion: 'sarcastic' }],
  },
  {
    atSec: 1361,
    lines: [{ s: 'rico', t: 'Nie musimy rozmawiać. Bo na szczęście nie tylko głowie Ivy potrafię zrobić... PYK!', emotion: 'sarcastic' }],
  },
  {
    atSec: 1368,
    lines: [
      { s: 'howl', t: 'Wstrzymaj się.' },
      { s: 'rico', t: 'Heh... heh...' },
    ],
  },
  {
    atSec: 1373,
    lines: [{ s: 'rico', t: 'Uratowany przez gong. Do zobaczenia wkrótce, Mylo...', emotion: 'sarcastic' }],
  },
  {
    atSec: 1383,
    lines: [
      { s: 'howl', t: 'Haloooo! Mówiłem ci, żebyś obchodził się z nimi łagodnie.' },
      { s: 'rico', t: 'Co?' },
    ],
  },

  // Rozdział 8: Cena odkupienia (23:09 – 24:59)
  {
    atSec: 1389,
    lines: [
      { s: 'rico', t: 'Muszę dać nowemu przedsmak tego, jak wygląda ten świat!' },
      { s: 'howl', t: 'To nie jest rzeźnia. To szansa.' },
    ],
  },
  {
    atSec: 1399,
    lines: [
      { s: 'rico', t: 'Dałeś mi robotę... Nie mogę się czasem trochę zabawić?' },
      { s: 'howl', t: 'Pamiętaj o swojej przysiędze.' },
    ],
  },
  {
    atSec: 1406,
    lines: [
      { s: 'howl', t: 'Trzymaj się jej, albo będziesz pływać z resztą.' },
      { s: 'rico', t: 'Nie jestem marionetką.', emotion: 'angry' },
    ],
  },
  {
    atSec: 1433,
    lines: [
      { s: 'mylo', t: 'Wszystko z nim w porządku?' },
      { s: 'malachi', t: 'Nie dzięki tobie! Zostawiłeś go na pewną śmierć!', emotion: 'angry' },
      { s: 'mylo', t: 'Myślisz, że chciałem?! MUSIAŁEM! ZAGONIŁ NAS W RÓG!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1441,
    lines: [
      { s: 'malachi', t: 'A ja jakoś wróciłem cały i zdrowy.' },
      { s: 'mylo', t: 'I ile razy jeszcze tak będzie, co?! Żyjesz tylko dlatego, że on tego chce!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1449,
    lines: [
      { s: 'mylo', t: 'Okej? Nie ma innego wyjścia...' },
      { s: 'malachi', t: 'RICO NIE ZABIŁBY CIĘ NA MIEJSCU!', emotion: 'angry' },
      { s: 'mylo', t: 'I CO Z TEGO?!', emotion: 'angry' },
    ],
  },
  {
    atSec: 1455,
    lines: [
      { s: 'mylo', t: 'MIAŁEM PO PROSTU POZWOLIĆ MU UMRZEĆ?!', emotion: 'angry' },
      { s: 'malachi', t: 'Ludzie nie żyją tu długo. Najlepsze, co możesz dla siebie zrobić...', emotion: 'sad' },
    ],
  },
  {
    atSec: 1465,
    lines: [{ s: 'malachi', t: 'To się nie przywiązywać. Bo inaczej... tak to się kończy.', emotion: 'sad' }],
  },
  {
    atSec: 1474,
    lines: [{ s: 'howl', t: 'Ból jest najlepszym motywatorem, jaki mamy. Bez zrozumienia bólu nie potrafisz docenić wartości życia.' }],
  },
  {
    atSec: 1483,
    lines: [{ s: 'howl', t: 'Nawet dzisiaj uważam, że widzieliśmy rozwój. Możecie postrzegać moje metody odkupienia jako barbarzyńskie albo...' }],
  },
  {
    atSec: 1491,
    endSec: 1502,
    lines: [{ s: 'howl', t: 'nieludzkie, ale prosta prawda jest taka, że... działają.' }],
  },
];

export function buildPawsOfPurityPilotData(): {
  characters: DubCharacter[];
  cues: DubCue[];
  markers: TimelineMarker[];
  durationSec: number;
} {
  const now = Date.now();
  const characters: DubCharacter[] = PAWS_PILOT_CAST.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    color: c.color,
    avatarEmoji: c.avatarEmoji,
    defaultVoicePreset: c.defaultVoicePreset,
    demoPitchHz: c.demoPitchHz,
    volume: 1,
    pan: 0,
    muted: false,
    solo: false,
    armed: false,
  }));

  const defaultPresetBySlug = new Map<SpeakerSlug, VoicePresetId>([
    ['mylo', 'clean'],
    ['sox', 'buddy'],
    ['ivy', 'clean'],
    ['malachi', 'studio_pro'],
    ['shiloh', 'clean'],
    ['rico', 'radio'],
    ['howl', 'boss'],
    ['announcer', 'radio'],
  ]);

  const cues: DubCue[] = [];
  let seq = 1;

  for (let i = 0; i < PILOT_BEATS.length; i += 1) {
    const beat = PILOT_BEATS[i];
    const nextStart = i + 1 < PILOT_BEATS.length ? PILOT_BEATS[i + 1].atSec : 1504;
    const windowEnd = beat.endSec ?? Math.max(beat.atSec + 1.2, Math.min(nextStart - 0.12, beat.atSec + 14));
    const available = Math.max(0.9, windowEnd - beat.atSec);

    const weights = beat.lines.map((ln) => Math.max(6, ln.t.trim().length));
    const totalW = weights.reduce((a, b) => a + b, 0);
    const gap = beat.lines.length > 1 ? 0.08 : 0;
    const usable = Math.max(0.45 * beat.lines.length, available - gap * (beat.lines.length - 1));

    let cursor = beat.atSec;
    for (let j = 0; j < beat.lines.length; j += 1) {
      const ln = beat.lines[j];
      const share = (weights[j] / totalW) * usable;
      const dur = Number(Math.max(0.45, share).toFixed(2));
      const startSec = Number(cursor.toFixed(2));
      const presetId = defaultPresetBySlug.get(ln.s) ?? 'clean';

      cues.push({
        id: `pop-cue-${seq}`,
        characterId: SLUG_TO_ID[ln.s],
        text: ln.t,
        startSec,
        durationSec: dur,
        pauseAfterSec: 0,
        emotion: ln.emotion ?? 'neutral',
        voiceNote: ln.note,
        fadeInSec: 0.02,
        fadeOutSec: 0.04,
        clipGain: 1,
        trimStart: 0,
        trimEnd: 0,
        locked: false,
        takes: [],
        reviewStatus: 'todo',
        comments: [],
        voiceEffects: cloneVoicePreset(presetId),
        updatedAt: now,
      });

      cursor += dur + gap;
      seq += 1;
    }
  }

  // Final overlap guarantee per character (handles any dense beat edge case cleanly)
  const lastEndByChar = new Map<string, number>();
  for (const cue of cues) {
    const prevEnd = lastEndByChar.get(cue.characterId) ?? -Infinity;
    if (cue.startSec < prevEnd + 0.06) {
      cue.startSec = Number((prevEnd + 0.08).toFixed(2));
    }
    lastEndByChar.set(cue.characterId, cue.startSec + cue.durationSec);
  }

  const markers: TimelineMarker[] = PAWS_PILOT_CHAPTERS.map((m) => ({ ...m }));
  return { characters, cues, markers, durationSec: 1538 };
}

/**
 * Applies the complete Polish Paws of Purity Pilot script into an existing project
 * while preserving the user's locally uploaded MP4 video, thumbnails, and original audio.
 */
export function shouldAutoLoadPawsPilot(project: DubbingProject): boolean {
  if (project.cues.length > 0) return false;
  const fileMatch = /paws\s*of\s*purity.*pilot/i.test(project.video.fileName ?? '') ||
    /paws.*pilot/i.test(project.video.fileName ?? '');
  if (!fileMatch) return false;
  const onlyDefaultChar =
    project.characters.length === 0 ||
    (project.characters.length === 1 && /^postać\s*1$/i.test(project.characters[0].name.trim()));
  return onlyDefaultChar;
}

export function applyPawsOfPurityPilotScript(project: DubbingProject): DubbingProject {
  const data = buildPawsOfPurityPilotData();
  const nextDuration = Math.max(project.durationSec, project.video.durationSec ?? 0, data.durationSec);
  return {
    ...project,
    seriesId: 'paws-of-purity',
    title: project.title === 'Nowy projekt' ? 'Paws of Purity — Pilot (PL)' : project.title,
    durationSec: nextDuration,
    characters: data.characters,
    cues: data.cues,
    markers: data.markers,
    updatedAt: Date.now(),
  };
}

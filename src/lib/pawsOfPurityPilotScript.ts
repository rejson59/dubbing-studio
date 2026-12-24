/**
 * Complete Polish dubbing script for "Paws of Purity — Pilot" (25:38 / 1538 s),
 * synced 1:1 to all 593 blocks of the official English YouTube SRT
 * ([English] Paws of Purity - Pilot [DownSub.com].srt) with exact start/end
 * timestamps, original English line in textAlt, 9 named roles, chapter markers
 * (Rozdziały 1–8), and zero same-speaker overlaps.
 */

import type { CueEmotion, DubCharacter, DubCue, DubbingProject, TimelineMarker } from '../types/dubbing.ts';

export const PAWS_PILOT_SCRIPT_REVISION = 'srt-593-v2';

export interface PilotCastSeed {
  id: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  demoPitchHz: number;
}

export const PAWS_PILOT_CAST: PilotCastSeed[] = [
  { id: 'pop-mylo', name: 'Mylo Weathers', role: 'Uczestnik programu Clean Slate', color: '#e35b64', avatarEmoji: '🐱', demoPitchHz: 195 },
  { id: 'pop-sox', name: 'Sox', role: 'Uczestnik programu Clean Slate', color: '#ffa94d', avatarEmoji: '🧦', demoPitchHz: 185 },
  { id: 'pop-ivy', name: 'Ivy Evergreen', role: 'Uczestniczka programu Clean Slate', color: '#63e6be', avatarEmoji: '🌿', demoPitchHz: 240 },
  { id: 'pop-malachi', name: 'Malachi (Mal)', role: 'Jeden z pierwszych · Szuka Shiloha', color: '#74c0fc', avatarEmoji: '🐾', demoPitchHz: 165 },
  { id: 'pop-shiloh', name: 'Shiloh', role: 'Zaginiony przyjaciel Malachiego', color: '#d0bfff', avatarEmoji: '✨', demoPitchHz: 210 },
  { id: 'pop-rico', name: 'Rico', role: 'Antagonista · Prawa ręka Mr. Howla', color: '#ff6b6b', avatarEmoji: '🦝', demoPitchHz: 160 },
  { id: 'pop-mr-howl', name: 'Mr. Howl', role: 'Nadzorca programu Clean Slate', color: '#d8c0c3', avatarEmoji: '👁️', demoPitchHz: 115 },
  { id: 'pop-sonya', name: 'Sonya', role: 'Postać w placówce', color: '#f06595', avatarEmoji: '🎀', demoPitchHz: 235 },
  { id: 'pop-announcer', name: 'Głos / Komunikat', role: 'Komunikaty placówki i pociągu', color: '#faa2c1', avatarEmoji: '📢', demoPitchHz: 215 },
];

type SpeakerSlug =
  | 'mylo'
  | 'sox'
  | 'ivy'
  | 'malachi'
  | 'shiloh'
  | 'rico'
  | 'howl'
  | 'sonya'
  | 'announcer';

const SLUG_TO_ID: Record<SpeakerSlug, string> = {
  mylo: 'pop-mylo',
  sox: 'pop-sox',
  ivy: 'pop-ivy',
  malachi: 'pop-malachi',
  shiloh: 'pop-shiloh',
  rico: 'pop-rico',
  howl: 'pop-mr-howl',
  sonya: 'pop-sonya',
  announcer: 'pop-announcer',
};

interface SyncedPilotCue {
  s: SpeakerSlug;
  start: number;
  end: number;
  t: string;
  en: string;
  emotion?: CueEmotion;
  note?: string;
}

export const PAWS_PILOT_CHAPTERS: Array<{ id: string; timeSec: number; label: string; color: string }> = [
  { id: 'pop-ch-1', timeSec: 16.97, label: 'Rozdz. 1: Tajemnicze spotkanie', color: '#74c0fc' },
  { id: 'pop-ch-2', timeSec: 207.61, label: 'Rozdz. 2: Przybycie do placówki', color: '#ff6b6b' },
  { id: 'pop-ch-3', timeSec: 389.46, label: 'Rozdz. 3: Bezpieczna strefa i zespół', color: '#63e6be' },
  { id: 'pop-ch-4', timeSec: 627.27, label: 'Rozdz. 4: Sierociniec Brownsdale', color: '#ffa94d' },
  { id: 'pop-ch-5', timeSec: 814.91, label: 'Rozdz. 5: Wewnętrzne konflikty', color: '#d0bfff' },
  { id: 'pop-ch-6', timeSec: 1035.33, label: 'Rozdz. 6: Pojednanie i polowanie', color: '#e35b64' },
  { id: 'pop-ch-7', timeSec: 1215.64, label: 'Rozdz. 7: Tragiczna strata', color: '#ff5252' },
  { id: 'pop-ch-8', timeSec: 1383.03, label: 'Rozdz. 8: Cena odkupienia', color: '#d8c0c3' },
];

const SYNCED_PILOT_CUES: SyncedPilotCue[] = [
  { s: 'shiloh', start: 16.97, end: 19.05, t: 'Chodź, pogadajmy o tym.', en: 'Come on, let\'s talk about this.' },
  { s: 'malachi', start: 19.37, end: 20.45, t: 'Nie ma o czym gadać.', en: 'There\'s nothing to talk about.' },
  { s: 'shiloh', start: 22.24, end: 25.52, t: 'Jak wrócimy teraz, może nawet nie zauważą, że nas nie było.', en: 'If we head back now, they might not even notice, we were gone.' },
  { s: 'malachi', start: 25.56, end: 28.04, t: 'Świetnie. To wracaj sam do sierocińca.', en: 'Great. Go back to the orphanage yourself then.', emotion: 'angry' },
  { s: 'shiloh', start: 28.20, end: 30.00, t: 'Wiesz, że nie mogę.', en: 'You know I can\'t do that.', emotion: 'sad' },
  { s: 'malachi', start: 30.52, end: 32.36, t: 'Przed chwilą mówiłeś co innego.', en: 'That\'s not what you were saying before.' },
  { s: 'shiloh', start: 33.75, end: 35.51, t: 'Przecież wiesz, nie to miałem na myśli.', en: 'You know, I didn\'t mean like that.' },
  { s: 'shiloh', start: 37.73, end: 39.81, t: 'Tu na zewnątrz jest tak zimno.', en: 'Out here It\'s so cold.', emotion: 'sad' },
  { s: 'malachi', start: 40.17, end: 42.29, t: 'Lepiej tu niż tam w środku.', en: 'It\'s better out here than in there.' },
  { s: 'shiloh', start: 44.07, end: 48.63, t: 'Chodź, po prostu chodźmy, proszę.', en: 'Come on, let\'s just. Go please.', emotion: 'sad' },
  { s: 'malachi', start: 48.95, end: 51.11, t: 'Wiesz, co mi zrobili?', en: 'You know what they did to me?', emotion: 'angry' },
  { s: 'shiloh', start: 52.75, end: 55.51, t: 'Może teraz będzie... inaczej.', en: 'Maybe things will be. Different.' },
  { s: 'malachi', start: 55.51, end: 58.50, t: 'Shiloh, nic się nie zmieni, jeśli zostaniemy.', en: 'Shiloh Things will never change if we stay.', emotion: 'serious' },
  { s: 'shiloh', start: 64.08, end: 64.58, t: 'Halo?', en: 'Hello?', emotion: 'whisper' },
  { s: 'rico', start: 66.33, end: 67.33, t: 'Chciałeś to z powrotem?', en: 'Did you want this back?', emotion: 'whisper' },
  { s: 'rico', start: 70.94, end: 72.06, t: 'Cześć wam.', en: 'Hi there.' },
  { s: 'rico', start: 73.27, end: 75.31, t: 'Nie powinno was tu być tak późno...', en: 'You two shouldn\'t be out this late...' },
  { s: 'rico', start: 76.19, end: 77.67, t: 'Gdzie są wasi rodzice?', en: 'Where are your parents?' },
  { s: 'malachi', start: 78.67, end: 81.03, t: 'To nie twój interes.', en: 'That\'s none of your business.', emotion: 'angry' },
  { s: 'shiloh', start: 82.07, end: 82.99, t: 'Musimy iść.', en: 'We should go.' },
  { s: 'rico', start: 84.19, end: 85.83, t: 'Nie możesz tam wrócić, Malachi.', en: 'You can\'t go back, Malachi.', emotion: 'serious' },
  { s: 'rico', start: 86.99, end: 88.87, t: 'Znowu cię skrzywdzą.', en: 'They will hurt you again.', emotion: 'whisper' },
  { s: 'malachi', start: 90.28, end: 91.28, t: 'Skąd znasz moje imię?', en: 'How do you know my name?', emotion: 'shock' },
  { s: 'rico', start: 92.20, end: 97.79, t: 'Och, wiele rzeczy można usłyszeć, gdy mieszka się w ciemności. Ale tu jest miło.', en: 'Oh, you hear a lot of things when you live in the dark. It\'s nice here though.' },
  { s: 'rico', start: 98.35, end: 101.55, t: 'Ludzie nie mogą cię skrzywdzić, jeśli nie potrafią cię znaleźć.', en: 'People can\'t hurt you if they can\'t find you.' },
  { s: 'rico', start: 102.03, end: 105.33, t: 'Dlatego chowany to twoja ulubiona gra. Prawda?', en: 'That\'s why Hide and Seek is your favorite game. Right?', emotion: 'sarcastic' },
  { s: 'shiloh', start: 106.27, end: 108.59, t: 'Malachi, nie rozmawiaj z nim.', en: 'Malachi, don\'t talk to him.', emotion: 'panic' },
  { s: 'rico', start: 108.71, end: 111.07, t: 'Nie chciałbyś czasem zacząć od nowa?', en: 'Don\'t you ever just want to restart?' },
  { s: 'rico', start: 111.69, end: 114.63, t: 'Dostać nowe życie, nowych przyjaciół.', en: 'Get a new life, new friends.' },
  { s: 'rico', start: 115.43, end: 118.57, t: 'Nową rodzinę. Nowego siebie?', en: 'New family. A new you?' },
  { s: 'malachi', start: 119.90, end: 121.10, t: 'Zawsze tylko tego chciałem.', en: 'It\'s all I ever wanted.', emotion: 'sad' },
  { s: 'rico', start: 122.03, end: 124.63, t: 'Tutaj, w ciemności, każdy dostaje nową szansę.', en: 'We all get a restart here in the dark.' },
  { s: 'rico', start: 125.99, end: 126.89, t: 'Dołącz do mnie.', en: 'Join me.', emotion: 'whisper' },
  { s: 'shiloh', start: 129.68, end: 131.32, t: 'Mal, nie!', en: 'Mal don\'t.', emotion: 'panic' },
  { s: 'shiloh', start: 133.18, end: 133.86, t: 'Mal!', en: 'Mal!', emotion: 'panic' },
  { s: 'malachi', start: 140.00, end: 140.54, t: 'Och!', en: 'Oh!', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 140.54, end: 143.03, t: 'Te wszystkie skazy,', en: 'All of these impurities', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 143.03, end: 146.13, t: 'wolę wyrwać z siebie każdy błąd,', en: 'I\'d rather rip off all anomalies', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 146.13, end: 149.20, t: 'by idealnym dla was być.', en: 'So i could be the picture perfect peer', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 149.20, end: 153.02, t: 'Bym zasługiwał w końcu na miłość twą.', en: 'And I could be someone deserving of your love', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 153.02, end: 155.02, t: 'Chcę tylko wolnym stać się już,', en: 'All I need to set me free', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 155.02, end: 158.09, t: 'zmyj ze mnie to, czego w sobie tak nienawidzę.', en: 'Want you to wash out what I hate ‘bout me', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 158.09, end: 161.11, t: 'Bym idealnym stać się bytem', en: 'So I could be the picture perfect being', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 161.11, end: 165.36, t: 'i kimś, kogo naprawdę będziesz chcieć.', en: 'And I could be someone that you would truly want', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 167.71, end: 170.72, t: 'Trzymaj nade mną nóż, dopóki będziesz patrzeć.', en: 'Hold a knife above me, as long as I will be seen', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 173.59, end: 176.78, t: 'Czy wierzysz, że naprawdę można odkupić winy?', en: 'Do you really believe in truly being redeemed?', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 179.52, end: 183.28, t: 'Wiesz, że na kolanach błagam, by ten szept wreszcie ucichł.', en: 'You know I’m on my knees, hope the whispering will finally stop', emotion: 'sad', note: 'Śpiew' },
  { s: 'malachi', start: 185.24, end: 189.18, t: 'Jeśli zostanę z tobą na zawsze, obiecuję — w końcu wystarczę.', en: 'If I could stay with you forever, then I promise that I will be enough', emotion: 'sad', note: 'Śpiew' },
  { s: 'rico', start: 207.61, end: 209.62, t: 'O, obudziłeś się.', en: 'Oh, you\'re awake.', emotion: 'sarcastic' },
  { s: 'rico', start: 210.46, end: 216.02, t: 'Och, dawno nie miałem nowej zabawki do psucia.', en: 'Ohh, it\'s been a while since I\'ve had a new toy to mess with', emotion: 'sarcastic' },
  { s: 'rico', start: 216.36, end: 220.28, t: 'Och! Pewnie jesteś zdezorientowany, przerażony i tak dalej, te wszystkie bzdury!', en: 'Oh! I\'m sure you\'re confused, scared, and all that silly stuff!', emotion: 'happy' },
  { s: 'rico', start: 220.58, end: 224.99, t: 'Ale n-nie martw się. Stary dobry Rico zaraz cię we wszystko wprowadzi.', en: 'But d-don\'t worry. Old Rico here. Will get you caught up.' },
  { s: 'rico', start: 225.23, end: 228.93, t: 'Zostałeś wybrany przez wielkiego Pana Howla.', en: 'You\'ve been chosen by the great Mr. Howl.' },
  { s: 'rico', start: 229.39, end: 233.13, t: 'Widzi w tobie potencjał. Ale, eee... zobaczmy, co to takiego, co?', en: 'He sees something in you. But uh- let\'s see what that is, huh?' },
  { s: 'rico', start: 234.92, end: 238.72, t: 'Imię: Mylo Weathers, wiek: eee... 33.', en: 'Name Mylo Weathers age uh- 33.' },
  { s: 'rico', start: 238.72, end: 240.55, t: 'Bla, bla... bla, bla, bla, bla...', en: 'Blah blah- blah blah blah blah--' },
  { s: 'rico', start: 240.87, end: 244.88, t: 'Fuj... Firma ubezpieczeniowa? Pracujesz w ubezpieczeniach?!', en: 'Ew... Insurance company you work for insurance!?', emotion: 'shock' },
  { s: 'rico', start: 245.87, end: 247.51, t: 'Stary, ale nuda!', en: 'Man, that\'s lame!', emotion: 'sarcastic' },
  { s: 'rico', start: 247.51, end: 250.48, t: 'Eee... O! Tu się zaczyna coś ciekawego.', en: 'uh... OH! Here\'s the good stuff.', emotion: 'happy' },
  { s: 'rico', start: 250.76, end: 253.76, t: 'Miałeś żonę i córkę! Eee... po rozwodzie, co?', en: 'You had a wife and a daughter! uh- divorced eh.', emotion: 'sarcastic' },
  { s: 'rico', start: 256.52, end: 260.50, t: 'Ooo, uuu! Kiedyś też lubiłeś przyćpać, co?', en: 'Oh, Ooo! you were a user back in the day too, huh?', emotion: 'sarcastic' },
  { s: 'rico', start: 262.20, end: 265.88, t: 'O, o! Uuu, uuu, uuu! Eee... czy te dwie rzeczy się łączą?', en: 'Oh, oh! oo oo oo! uh- do those two things connect?', emotion: 'laugh' },
  { s: 'rico', start: 265.88, end: 268.52, t: 'Za bardzo się naćpałeś jak na gust swojej żonki?', en: 'Did you get a little too doped up or your wife\'s' },
  { s: 'rico', start: 268.52, end: 271.96, t: 'To układa się w jasny obrazek.', en: 'liking? That paints a clear picture.', emotion: 'sarcastic' },
  { s: 'mylo', start: 271.96, end: 273.58, t: '(Stłumiony krzyk)', en: '*Muffled yelling*', emotion: 'panic', note: 'Knebel' },
  { s: 'rico', start: 274.00, end: 276.04, t: 'Jezu, tylko się z tobą droczę.', en: 'Jeez, I\'m just messing with you.', emotion: 'sarcastic' },
  { s: 'rico', start: 276.97, end: 279.23, t: 'Nie znacie się już na żartach?', en: 'Can\'t yall take a joke anymore?' },
  { s: 'rico', start: 279.23, end: 280.42, t: 'Co chcesz powiedzieć?', en: 'What do you want to say?', emotion: 'sarcastic' },
  { s: 'mylo', start: 280.52, end: 281.73, t: '(Stłumiony krzyk)', en: '*Muffled yelling*', emotion: 'panic', note: 'Knebel' },
  { s: 'rico', start: 282.17, end: 284.78, t: 'Dobra, dobra, dobra...', en: 'Fine, fine fine....' },
  { s: 'mylo', start: 285.28, end: 285.78, t: 'AŁA!', en: 'OW!', emotion: 'panic' },
  { s: 'mylo', start: 286.27, end: 288.03, t: 'Co wy ze mną zrobicie?!', en: 'What are you going to do with me!?', emotion: 'panic' },
  { s: 'rico', start: 288.03, end: 292.27, t: 'Ja?! Nic. Po prostu sobie siedzimy, poznajemy się.', en: 'Me!? Nothing. We\'re just hanging out, getting to know each other.', emotion: 'sarcastic' },
  { s: 'mylo', start: 292.27, end: 294.03, t: 'Jeśli chodzi o kasę, którą wiszę... Przysięgam,', en: 'If this is about money I owe. I swear.', emotion: 'panic' },
  { s: 'mylo', start: 294.03, end: 296.35, t: 'załatwię to. Potrzebuję tylko trochę...', en: 'I\'m on it. Just I need a little-', emotion: 'panic' },
  { s: 'rico', start: 298.52, end: 299.84, t: 'Za bardzo się pocisz.', en: 'You sweat too much.', emotion: 'sarcastic' },
  { s: 'rico', start: 299.88, end: 303.76, t: 'Tu wcale nie o to chodzi... zostałeś obdarowany.', en: 'This isn\'t about any of that... you\'ve been gifted.', emotion: 'serious' },
  { s: 'mylo', start: 304.19, end: 304.69, t: 'Obdarowany?', en: 'Gifted?', emotion: 'shock' },
  { s: 'rico', start: 305.23, end: 308.38, t: 'Tak, tak... Dobrotliwy Pan Howl', en: 'Yes, yes.. the kind Mr. Howl' },
  { s: 'rico', start: 308.38, end: 314.23, t: 'podarował ci szansę na odkupienie, żeby cię ocalić!', en: 'Has gifted you an opportunity of redemption to save you!' },
  { s: 'mylo', start: 314.79, end: 317.55, t: 'Ocalić mnie? Przed czym niby?', en: 'Save me? Save me from what?', emotion: 'panic' },
  { s: 'rico', start: 317.59, end: 320.39, t: 'Oj, daj spokój. Przed samym sobą, kolego!', en: 'Oh, come on now. From yourself, Buddy!', emotion: 'sarcastic' },
  { s: 'mylo', start: 320.58, end: 322.67, t: 'Nie wiem, o czym ty mówisz...', en: 'I don\'t know what you\'re talking about...' },
  { s: 'rico', start: 322.67, end: 327.11, t: 'Heh, nieważne. Wyrobisz się w swoim czasie.', en: 'heh- Whatever. You\'ll shape up in due time.' },
  { s: 'rico', start: 327.11, end: 330.27, t: 'O! Mam do ciebie jedno pytanie.', en: 'Oh! I have one question for you though.' },
  { s: 'rico', start: 331.47, end: 333.67, t: 'Wierzysz, że każdego da się odkupić?', en: 'Do you believe anyone can be redeemed?', emotion: 'serious' },
  { s: 'rico', start: 334.27, end: 339.83, t: 'Że odpowiednim poświęceniem można zmyć swoje grzechy?! Czy... czy', en: 'With enough sacrifice you should be able to wipe your sins clean! Or or.' },
  { s: 'rico', start: 340.51, end: 342.87, t: 'uważasz, że zostają z tobą na zawsze?!', en: 'Do you think they should stay with you forever!?', emotion: 'serious' },
  { s: 'rico', start: 342.87, end: 345.75, t: 'Prześladują cię bez względu na wszystko?!', en: 'Haunting you no matter what!', emotion: 'angry' },
  { s: 'mylo', start: 346.43, end: 347.47, t: 'Nie wiem.', en: 'I don\'t know.', emotion: 'whisper' },
  { s: 'rico', start: 347.47, end: 350.15, t: 'Cóż, chcesz wiedzieć, co ja myślę?', en: 'Well, want to know what I think?' },
  { s: 'rico', start: 350.15, end: 352.83, t: 'Myślę, że ludzie po prostu rodzą się tacy, jacy są.', en: 'I think people are just born the way they are.' },
  { s: 'rico', start: 352.95, end: 359.64, t: 'Nieważne, jak bardzo próbujemy się zmienić, zawsze dzieli nas jeden krok od pokazania prawdziwego siebie.', en: 'No matter how much we try to change, We\'re always one tick away from bringing out the true us.' },
  { s: 'rico', start: 360.55, end: 361.63, t: 'Więc czemu tego nie zaakceptować?', en: 'So why not embrace it?', emotion: 'sarcastic' },
  { s: 'rico', start: 362.27, end: 367.59, t: 'Ale, eee... ej, nie nakabluj na mnie, że tak powiedziałem, okej?', en: 'But uh- hey, don\'t tattle on me for saying that, Ok?', emotion: 'whisper' },
  { s: 'rico', start: 367.59, end: 371.27, t: 'Uff, Pan Howl by mnie... zabił.', en: 'Phew, Mr Howl would.. kill me.', emotion: 'laugh' },
  { s: 'rico', start: 373.88, end: 379.08, t: 'O, ale hej, odpocznij sobie, będziemy się widywać znacznie częściej.', en: 'Oh, but hey, rest up, we will be seeing a lot more of each other.', emotion: 'sarcastic' },
  { s: 'mylo', start: 379.40, end: 381.29, t: 'Czekaj, nie, nie, nie, NIE!', en: 'Wait, no, no, no, NO!', emotion: 'panic' },
  { s: 'mylo', start: 389.46, end: 390.82, t: 'AAH! Odejdź ode mnie!', en: 'AH! Get away from me!', emotion: 'panic' },
  { s: 'ivy', start: 391.54, end: 394.62, t: 'Przepraszam, przepraszam. Nie chciałam cię wystraszyć.', en: 'Sorry. Sorry. I didn\'t mean to scare you.', emotion: 'panic' },
  { s: 'sonya', start: 394.66, end: 397.74, t: 'Jezu. W końcu się obudził, co?', en: 'Jesus. He finally woke up huh?', emotion: 'sarcastic' },
  { s: 'sonya', start: 397.74, end: 400.90, t: 'Myślałam, że Rico tym razem naprawdę kogoś zabił.', en: 'I thought Rico actually just killed one this time.' },
  { s: 'mylo', start: 401.26, end: 403.74, t: 'Co się dzieje? Gdzie ja jestem?', en: 'What\'s happening? Where am I?', emotion: 'panic' },
  { s: 'ivy', start: 404.22, end: 406.62, t: 'Nie martw się. Nie skrzywdzimy cię.', en: 'Don\'t worry. We\'re not going to hurt you.' },
  { s: 'ivy', start: 406.66, end: 410.47, t: 'Słuchaj. Wiem, na twoim miejscu też byłam skołowana.', en: 'Listen. I know I was confused in your position too.' },
  { s: 'ivy', start: 411.40, end: 415.48, t: 'Jesteś, cóż... w miejscu, które nazywamy domem.', en: 'You\'re well in what we call home.' },
  { s: 'mylo', start: 415.48, end: 416.99, t: 'Domem?', en: 'Home?', emotion: 'shock' },
  { s: 'mylo', start: 416.99, end: 418.83, t: 'To nie jest mój dom...', en: 'This is not my home...' },
  { s: 'ivy', start: 419.19, end: 420.23, t: 'Cóż, teraz już jest.', en: 'Well, it is now.', emotion: 'serious' },
  { s: 'mylo', start: 421.11, end: 423.83, t: 'Dlaczego? Nic nie rozumiem.', en: 'Why? I don\'t understand.' },
  { s: 'sonya', start: 423.87, end: 429.75, t: 'Jesteś Grzesznikiem, staruszku, i trafiłeś tu, żeby dostąpić odkupienia albo', en: 'You\'re a Sinner, old man, and you got brought here to be redeemed or' },
  { s: 'sonya', start: 429.79, end: 431.87, t: 'czegoś w tym stylu. Albo najpewniej zginąć.', en: 'whatever. Or most likely killed.', emotion: 'sarcastic' },
  { s: 'mylo', start: 432.27, end: 432.77, t: 'Zginąć?!', en: 'Killed!', emotion: 'shock' },
  { s: 'ivy', start: 433.11, end: 434.43, t: 'Nie! Nie zginąć.', en: 'No! not killed.', emotion: 'panic' },
  { s: 'ivy', start: 434.83, end: 436.59, t: 'No, może...', en: 'Well, maybe...', emotion: 'sarcastic' },
  { s: 'ivy', start: 437.91, end: 444.55, t: 'Słuchaj, wszyscy... cóż, nasz szef, Pan Howl, uważa, że wyrządziliśmy światu krzywdę,', en: 'Look we all uh well- the higher up Mr Howl Believes we\'ve done the world wrong,' },
  { s: 'ivy', start: 444.95, end: 447.74, t: 'więc poddaje nas próbom, żeby sprawdzić, czy zasługujemy na odkupienie.', en: 'so we\'re being tested to see if we can be redeemed' },
  { s: 'mylo', start: 447.74, end: 450.87, t: 'Odkupienie?! Nie powinno mnie tu być...', en: 'Redeemed!? I shouldn\'t be here...', emotion: 'panic' },
  { s: 'ivy', start: 450.87, end: 452.19, t: 'Wiem, że trudno to przetrawić, ale...', en: 'I know it\'s a lot to take in but-' },
  { s: 'howl', start: 452.19, end: 458.80, t: 'Pobudka, kociaki. Jak pewnie zauważyliście, mamy dziś nowego przyjaciela,', en: 'Rise and shine cats. As you may have noticed, we have a new friend with us today' },
  { s: 'howl', start: 458.80, end: 462.27, t: 'więc żeby uczcić tę okazję... Przeprowadzimy test.', en: 'to celebrate the occasion. We will be running a test.' },
  { s: 'howl', start: 463.19, end: 467.56, t: 'Liczę na to, że wszyscy pomożecie mu przywyknąć do naszego świata.', en: 'I trust you all to help him adjust to our world.' },
  { s: 'howl', start: 468.23, end: 472.31, t: 'Uczestnikami dzisiejszych prób będą:', en: 'The subjects for today\'s tests will be as follows.' },
  { s: 'howl', start: 472.91, end: 477.08, t: 'Mylo, Ivy, Mal oraz Sox.', en: 'Mylo, Ivy, Mal and Sox' },
  { s: 'ivy', start: 477.08, end: 480.22, t: 'Sox? Cholera...', en: 'Sox? Shoot..', emotion: 'shock' },
  { s: 'ivy', start: 487.00, end: 487.92, t: 'Sox?', en: 'Sox?', emotion: 'sad' },
  { s: 'sox', start: 488.00, end: 493.20, t: 'W porządku. I tak w końcu by mnie wybrali, ale ostatnim razem...', en: 'It\'s fine. I was going to be chosen eventually, but last time...', emotion: 'sad' },
  { s: 'sox', start: 493.20, end: 496.91, t: 'Przysięgam... nie pozwolę, żeby to się powtórzyło.', en: 'I swear... I\'m not gonna let that happen again.', emotion: 'serious' },
  { s: 'mylo', start: 497.47, end: 499.51, t: 'Ej, uciekłaś beze mnie!', en: 'Hey, you ran off without me!' },
  { s: 'ivy', start: 499.71, end: 501.39, t: 'Och, przepraszam. To było ważne.', en: 'Oh, sorry. This was important.' },
  { s: 'ivy', start: 501.67, end: 505.37, t: 'I, ech... szkoda, że nie ma więcej czasu, żeby to wszystko wyjaśnić...', en: 'And guh- I wish there was more time to explain all of this...' },
  { s: 'ivy', start: 505.37, end: 508.03, t: 'Dobra, dobra, przedstawmy się.', en: 'OK, OK, let\'s do introductions.', emotion: 'happy' },
  { s: 'ivy', start: 508.03, end: 510.91, t: 'Jestem Ivy, a to jest Sox! A ty?', en: 'I\'m Ivy, and this is Sox! and you?', emotion: 'happy' },
  { s: 'mylo', start: 511.35, end: 512.19, t: 'Mylo...', en: 'Mylo..' },
  { s: 'ivy', start: 512.19, end: 514.51, t: 'Mylo! Super! Dobra, dobra,', en: 'Mylo! Cool! OK. OK,', emotion: 'happy' },
  { s: 'ivy', start: 514.51, end: 520.27, t: 'więc tak: czekamy na pociąg, wsiadamy, robimy parę zadań czy coś i wracamy tutaj.', en: 'so we\'re just going to wait for a train, then we get on, we do some tasks or whatever, and then we can get back here.' },
  { s: 'ivy', start: 520.27, end: 521.03, t: 'Bułka z masłem.', en: 'Easy peasy.', emotion: 'happy' },
  { s: 'sox', start: 521.23, end: 524.51, t: 'Daj spokój, Ivy, wiesz, że to bagatelizujesz.', en: 'Come on Ivy You know you\'re down playing it.', emotion: 'sad' },
  { s: 'sox', start: 524.99, end: 526.51, t: 'A co, jeśli znowu ktoś zginie?', en: 'What if someone dies again?', emotion: 'panic' },
  { s: 'ivy', start: 526.51, end: 530.27, t: 'To się nie stanie, Sox. Plan się nie zmienia.', en: 'That\'s not going to happen Sox The plan doesn\'t change.', emotion: 'serious' },
  { s: 'ivy', start: 530.27, end: 533.87, t: 'Przejdziemy te testy i pojedziemy na moje ranczo, tak jak obiecałam.', en: 'We\'re going to beat these tests and go out to my ranch like I promised' },
  { s: 'sox', start: 533.87, end: 535.45, t: 'Z końmi?', en: 'With the horses?', emotion: 'happy' },
  { s: 'ivy', start: 535.45, end: 537.39, t: 'Tak! Możesz nawet jednego nazwać.', en: 'Yes! You can even name one.', emotion: 'happy' },
  { s: 'sox', start: 537.99, end: 540.39, t: 'Ja... potrzebuję chwili.', en: 'I-I need a second.' },
  { s: 'mylo', start: 542.22, end: 543.15, t: 'Ranczo?', en: 'A ranch?', emotion: 'shock' },
  { s: 'ivy', start: 543.47, end: 545.07, t: 'To chłopak z miasta.', en: 'He\'s a city boy.' },
  { s: 'ivy', start: 545.71, end: 550.27, t: 'Nigdy nie był na takiej wsi, na jakiej ja dorastałam.', en: 'He\'s never been out in the country type area where I grew up.', emotion: 'sarcastic' },
  { s: 'mylo', start: 550.75, end: 553.11, t: 'O, o co chodzi z tym posągiem?', en: 'Oh, what\'s with the statue?' },
  { s: 'ivy', start: 553.11, end: 555.45, t: 'O, to jest, eee...', en: 'Oh, that\'s uh-' },
  { s: 'malachi', start: 556.57, end: 557.23, t: 'Siema.', en: 'yo', emotion: 'sarcastic' },
  { s: 'ivy', start: 557.23, end: 559.60, t: 'O mój Boże, ostrzegaj następnym razem!', en: 'Oh my God, give a warning next time!?', emotion: 'shock' },
  { s: 'malachi', start: 559.60, end: 563.04, t: 'Co ten ministrant tam wyprawia? Pociąg nam ucieknie.', en: 'What\'s church boy doing over there? We got a train to catch.', emotion: 'angry' },
  { s: 'ivy', start: 563.36, end: 565.16, t: 'Daj mu chwilę.', en: 'Just give him a minute.' },
  { s: 'malachi', start: 566.20, end: 567.04, t: 'Nieważne.', en: 'Whatever.' },
  { s: 'malachi', start: 567.36, end: 570.56, t: 'Wsiadajcie już do tego pociągu. Chcę wrócić do czytania.', en: 'Just get on the train already. I want to get back to reading.', emotion: 'angry' },
  { s: 'ivy', start: 570.64, end: 572.44, t: 'Dla nas to nie takie proste.', en: 'It\'s not as easy for us.' },
  { s: 'ivy', start: 573.95, end: 577.96, t: 'Ale ma rację. Musimy wsiąść do tego pociągu. Chodź, Sox.', en: 'He\'s right though. We got to get to that train. Come on Sox', emotion: 'serious' },
  { s: 'mylo', start: 582.65, end: 585.49, t: 'Więc dokąd nas to dokładnie zabierze?', en: 'So where exactly is this taking us?' },
  { s: 'malachi', start: 585.53, end: 589.01, t: 'Ej, wyluzuj, dziadku. Powie nam, jak dojedziemy.', en: 'Hey chill old man It will tell us when it arrives.', emotion: 'sarcastic' },
  { s: 'ivy', start: 589.33, end: 591.41, t: 'Mal, daj spokój, jest nowy.', en: 'Mal come on, he\'s new' },
  { s: 'malachi', start: 591.41, end: 594.65, t: 'Masz rację. Więc nie bądź kulą u nogi, dobra?', en: 'You\'re right. So don\'t be dead weight will ya?' },
  { s: 'malachi', start: 594.65, end: 596.45, t: 'Mamy już w drużynie tego tutaj.', en: 'We already have this one on our team.', emotion: 'sarcastic' },
  { s: 'ivy', start: 596.49, end: 599.01, t: 'Ej! Pilnuj własnego nosa, Mal!', en: 'Hey! Just keep to yourself, Mal!', emotion: 'angry' },
  { s: 'malachi', start: 599.01, end: 600.53, t: 'Uwierz mi, taki mam plan.', en: 'Trust me. That\'s the plan.', emotion: 'sarcastic' },
  { s: 'announcer', start: 604.50, end: 606.29, t: 'Następny przystanek: sierociniec.', en: 'Next stop the orphanage.', emotion: 'neutral', note: 'Głośnik' },
  { s: 'ivy', start: 609.15, end: 611.03, t: 'Daj spokój, sam nas poganiałeś.', en: 'Come on, you were the one rushing us.', emotion: 'sarcastic' },
  { s: 'malachi', start: 611.03, end: 612.34, t: 'Ta... ta...', en: 'yeah.. yeah..' },
  { s: 'announcer', start: 627.27, end: 629.95, t: 'Witamy w Sierocińcu Brownsdale.', en: 'Welcome to the Brownsdale Orphanage', emotion: 'neutral', note: 'Głośnik' },
  { s: 'ivy', start: 630.27, end: 632.83, t: 'Brownsdale. Mówi ci to coś?', en: 'Brownsdale. Ring a bell?' },
  { s: 'malachi', start: 634.83, end: 637.11, t: 'Nie. W ogóle.', en: 'No. Not at all.' },
  { s: 'howl', start: 647.18, end: 650.78, t: 'Święta to czas pełen cudów i radości.', en: 'Christmas is a time filled with wonder and joy.', emotion: 'serious' },
  { s: 'howl', start: 651.34, end: 659.46, t: 'Jednak nie każde dziecko może świętować takie chwile, a już na pewno nie dzieci z Brownsdale.', en: 'However, not every child gets to celebrate such occasions, especially not the children of Brownsdale.' },
  { s: 'howl', start: 660.30, end: 665.22, t: 'Dajcie tej trójce dzieci wybrany przez was prezent, a uznamy sprawę za załatwioną.', en: 'Give these three children a gift of your choosing and we will call it a day.' },
  { s: 'mylo', start: 665.87, end: 667.31, t: 'Co to do cholery jest?', en: 'What the hell are those?', emotion: 'shock' },
  { s: 'ivy', start: 667.31, end: 669.79, t: 'Aww, są urocze~', en: 'Aww they\'re adorable~', emotion: 'happy' },
  { s: 'sox', start: 669.79, end: 671.19, t: 'I bezduszne...', en: 'And soulless...', emotion: 'sarcastic' },
  { s: 'mylo', start: 671.63, end: 673.67, t: 'Czy te rzeczy żyją?', en: 'Are those things alive?', emotion: 'shock' },
  { s: 'ivy', start: 673.75, end: 675.71, t: 'Ta, jakimś cudem.', en: 'Yeah, somehow.' },
  { s: 'sox', start: 676.43, end: 679.47, t: 'Więc co właściwie zalicza się jako prezent?', en: 'So what classifies as a present again?' },
  { s: 'ivy', start: 679.75, end: 682.23, t: 'Cóż, eee... zgaduję, że cokolwiek zechcemy?', en: 'Well I uh- guess anything we want?' },
  { s: 'ivy', start: 683.07, end: 685.13, t: 'Czekaj, Mal, dokąd idziesz?', en: 'Wait Mal, where are you going?', emotion: 'shock' },
  { s: 'malachi', start: 685.13, end: 686.31, t: 'Zrobić ten test.', en: 'to do the test' },
  { s: 'ivy', start: 686.47, end: 690.27, t: 'Mal, mamy się trzymać razem! Te testy są niebezpieczne.', en: 'Mal, we\'re supposed to stick together. These tests are dangerous.', emotion: 'angry' },
  { s: 'malachi', start: 690.27, end: 691.17, t: 'Nie słyszę cię!', en: 'Can\'t hear you.', emotion: 'sarcastic' },
  { s: 'ivy', start: 692.76, end: 694.48, t: 'Czemu tak trudno z nim współpracować?', en: 'Why is he so hard to work with?', emotion: 'angry' },
  { s: 'ivy', start: 694.88, end: 697.52, t: 'Po prostu robi, co chce, ta.', en: 'He just does whatever he wants, yeah.' },
  { s: 'sox', start: 698.67, end: 703.87, t: 'Jest taki zdystansowany i tajemniczy, czyli, eee... totalnie w twoim typie~', en: 'He\'s just so distant and mysterious, which is uh totally your type~', emotion: 'sarcastic' },
  { s: 'ivy', start: 704.07, end: 704.57, t: 'Ej!', en: 'Hey!', emotion: 'angry' },
  { s: 'ivy', start: 704.91, end: 705.99, t: 'Wolałabym umrzeć!', en: 'I\'d rather die!', emotion: 'angry' },
  { s: 'mylo', start: 706.11, end: 710.91, t: 'Ej, eee, Ivy? Nie mogłem nie usłyszeć... Niebezpieczne?', en: 'Hey uh Ivy? I couldn\'t help but overhear... Dangerous?', emotion: 'shock' },
  { s: 'ivy', start: 711.30, end: 712.47, t: 'Och... ta.', en: 'Oh.. yeah.' },
  { s: 'ivy', start: 712.47, end: 716.79, t: 'Skoro mamy chwilę oddechu, pewnie masz parę pytań.', en: 'I guess now that we have a moment to breathe, you probably have some questions.' },
  { s: 'sox', start: 717.11, end: 720.29, t: 'Mam... poszukać prezentów, póki rozmawiacie?', en: 'Should I... look for some presents while you two talk?' },
  { s: 'ivy', start: 720.29, end: 724.83, t: 'E-e, nie ma mowy, kolego! Nie spuszczę cię z oka. Sadzaj tyłek na miejscu.', en: 'Uh no Mister! You\'re not getting out of my sight. You sit your butt down.', emotion: 'angry' },
  { s: 'ivy', start: 726.42, end: 732.82, t: 'Mówiąc najprościej, dla Pana Howla to wszystko to tylko jakaś gra, co znaczy, że nie jesteśmy tu sami.', en: 'So to put it simply, this is all just some game to Mr. Howl meaning we\'re not really alone.', emotion: 'serious' },
  { s: 'ivy', start: 733.35, end: 735.95, t: 'Zakładam, że poznałeś już jego pomagiera, Rico.', en: 'I\'m assuming you\'ve already met his henchman Rico.' },
  { s: 'mylo', start: 736.51, end: 737.63, t: 'Tego szopa?', en: 'The raccoon?', emotion: 'shock' },
  { s: 'ivy', start: 737.63, end: 738.27, t: 'Tak.', en: 'yes.' },
  { s: 'ivy', start: 738.27, end: 741.80, t: 'Więc ta nasza mała przystań, w której byłeś, to bezpieczna strefa.', en: 'So our little haven you were just in is our safe zone' },
  { s: 'ivy', start: 741.80, end: 746.07, t: 'Jednak gdy tylko wsiadamy do pociągu, trafiamy na tak zwane Pustkowia.', en: 'However, once we get on that train, we\'re now in what we call the Outlands.' },
  { s: 'ivy', start: 746.08, end: 747.95, t: 'To teren łowiecki Rico.', en: 'It\'s Rico\'s hunting ground.', emotion: 'serious' },
  { s: 'mylo', start: 748.35, end: 751.83, t: 'To czemu po prostu mnie nie zabił, gdy byłem związany?', en: 'So why didn\'t he just kill me when I was tied up?' },
  { s: 'ivy', start: 752.11, end: 755.03, t: 'Bo Pan Howl jeszcze mu na to nie pozwala.', en: 'Because Mr. Howl, won\'t let him yet.' },
  { s: 'ivy', start: 755.35, end: 759.19, t: 'Jest szalony, ale w gruncie rzeczy to tylko marionetka.', en: 'He\'s insane but, he\'s still a puppet at the end of the day.' },
  { s: 'mylo', start: 759.83, end: 761.35, t: 'A jak mogę stąd wyjść?', en: 'And how can I leave?' },
  { s: 'ivy', start: 761.47, end: 765.56, t: 'W oczach Pana Howla... musisz odkupić winy za to, co zrobiłeś.', en: 'In Mr Howl\'s eyes... you need to be redeemed for whatever it is you did.' },
  { s: 'ivy', start: 765.56, end: 767.71, t: 'Tylko tak cię wypuści.', en: 'That\'s the only way he lets you out,' },
  { s: 'sox', start: 767.93, end: 769.14, t: 'Nie tylko tak!', en: 'Not the only way!', emotion: 'angry' },
  { s: 'ivy', start: 769.14, end: 770.71, t: 'Sox, nie...', en: 'Sox don\'t...', emotion: 'sad' },
  { s: 'sox', start: 770.71, end: 771.63, t: 'To jest Shiloh.', en: 'This is Shiloh.' },
  { s: 'sox', start: 771.91, end: 775.03, t: 'Był pierwszą i jedyną osobą, która dostąpiła odkupienia i... opuściła placówkę.', en: 'He was the first and only person to be redeemed and- leave the facility.' },
  { s: 'sox', start: 775.03, end: 779.95, t: 'Nie ma go już od jakiegoś czasu... Ale jestem pewien, że wróci po nas lada dzień.', en: 'He\'s been gone for a while... But I\'m sure he\'s coming back for us any day now.', emotion: 'happy' },
  { s: 'ivy', start: 779.95, end: 784.63, t: 'Ale to tylko pobożne życzenia. Nie wiemy, czy naprawdę wróci.', en: 'But it\'s just wishful thinking. We don\'t know if he\'s actually coming back.', emotion: 'sad' },
  { s: 'sox', start: 784.63, end: 785.62, t: 'Wróci.', en: 'He will', emotion: 'serious' },
  { s: 'malachi', start: 794.23, end: 797.08, t: 'Co to za chory żart, Howl?', en: 'What kind of sick joke is this Howl?', emotion: 'angry' },
  { s: 'malachi', start: 802.61, end: 804.77, t: 'Wszystko jest dokładnie tak, jak to zostawiłem...', en: 'This is exactly how I left it too...', emotion: 'shock' },
  { s: 'malachi', start: 805.19, end: 806.83, t: 'Co tu się do cholery dzieje?!', en: 'What the hell is going on!?', emotion: 'panic' },
  { s: 'malachi', start: 810.58, end: 812.18, t: 'Nawet ulubiona zabawka Shiloha...', en: 'Even Shiloh\'s favorite toy...', emotion: 'sad' },
  { s: 'malachi', start: 814.23, end: 814.91, t: 'Skąd oni...', en: 'How did they...', emotion: 'whisper' },
  { s: 'shiloh', start: 814.91, end: 815.79, t: 'Hej, Malachi.', en: 'Hey, Malachi.', emotion: 'whisper' },
  { s: 'sox', start: 818.10, end: 819.50, t: 'A co z tym samolotem?', en: 'What about this airplane?' },
  { s: 'ivy', start: 820.23, end: 822.22, t: 'Serio, samolot?', en: 'Really, an airplane?', emotion: 'sarcastic' },
  { s: 'sox', start: 822.51, end: 825.23, t: 'Co? Jako dziecko miałem różowy samolocik.', en: 'What? I used to have a pink airplane as a kid.' },
  { s: 'sox', start: 825.95, end: 828.95, t: 'Ale mój tata go wyrzucił, bo uznał, że jestem zbyt dziewczęcy...', en: 'But my dad threw it out because I was too girly..', emotion: 'sad' },
  { s: 'ivy', start: 828.95, end: 830.71, t: 'No i spójrz, jak skończyłeś.', en: 'And look how you ended up.', emotion: 'sarcastic' },
  { s: 'sox', start: 830.86, end: 833.23, t: 'Hej, wezmę to za komplement.', en: 'Hey, I\'ll take that as a compliment.', emotion: 'happy' },
  { s: 'mylo', start: 833.27, end: 835.19, t: 'Czemu ty się w ogóle tak ubierasz?', en: 'Why do you dress like that anyway?' },
  { s: 'sox', start: 836.23, end: 837.11, t: 'O co ci chodzi?', en: 'What do you mean?' },
  { s: 'mylo', start: 837.11, end: 841.53, t: 'No, w te wszystkie babskie ciuchy? To jest dla dziewczyn, nie?', en: 'Like with all the feminine clothing? It\'s for girls isn\'t it?' },
  { s: 'ivy', start: 841.53, end: 842.55, t: 'Mylo!', en: 'Mylo!', emotion: 'angry' },
  { s: 'sox', start: 845.04, end: 847.80, t: 'Muszę zaczerpnąć powietrza.', en: 'I need some air.', emotion: 'sad' },
  { s: 'ivy', start: 848.51, end: 851.67, t: 'Ej, trzymaj się blisko, okej?', en: 'Hey, you stay close, Okay?', emotion: 'sad' },
  { s: 'sox', start: 852.79, end: 853.51, t: 'Nieważne.', en: 'Whatever.', emotion: 'sad' },
  { s: 'ivy', start: 855.23, end: 856.55, t: 'Czemu to powiedziałeś?!', en: 'Why did you say that!?', emotion: 'angry' },
  { s: 'mylo', start: 856.67, end: 858.04, t: 'Nie wolno było tego mówić?', en: 'Was that not OK to say?', emotion: 'shock' },
  { s: 'ivy', start: 858.26, end: 863.71, t: 'Nie! Wiesz, jak trudno jest już teraz ciągać go po tych testach tak, żeby samej nie zginąć?', en: 'No! Do you know how hard it is already to drag him around these tests without getting myself killed?', emotion: 'angry' },
  { s: 'mylo', start: 865.52, end: 868.67, t: 'Przepraszam. Przepraszam...', en: 'I\'m sorry. Sorry...', emotion: 'sad' },
  { s: 'ivy', start: 869.11, end: 876.42, t: 'Nie chciałam wybuchnąć. Po prostu... bardzo zależy mi na Soxie i...', en: 'I didn\'t mean to lash out. It\'s just- I care a lot about Sox and-', emotion: 'sad' },
  { s: 'mylo', start: 878.11, end: 880.23, t: 'Ojej, hej, co się stało?', en: 'Whoa, hey- what\'s wrong?', emotion: 'shock' },
  { s: 'ivy', start: 880.23, end: 884.72, t: 'Po prostu... miałam nadzieję, że tak nie odejdzie i że pogadamy...', en: 'I just- Hoped he wouldn\'t walk away like that and just talk..', emotion: 'sad' },
  { s: 'ivy', start: 884.72, end: 887.39, t: 'Nie mogę go tak ciągle chronić.', en: 'I can\'t keep protecting him like that.', emotion: 'sad' },
  { s: 'ivy', start: 888.19, end: 892.31, t: 'Chciałabym, żeby takie sytuacje zdarzały się rzadko, ale... tak nie jest.', en: 'I wish this kind of thing was a rare occurrence, but I- It\'s not.', emotion: 'sad' },
  { s: 'ivy', start: 894.04, end: 897.14, t: 'Chcę, żeby się otworzył, ale nie czuję, żebym wystarczała.', en: 'I I want him to open up but I don\'t think I\'m enough', emotion: 'sad' },
  { s: 'ivy', start: 897.14, end: 899.12, t: 'Nie wiem, jak się nim zająć.', en: 'I don\'t know how to take care of him.', emotion: 'sad' },
  { s: 'mylo', start: 900.88, end: 905.48, t: 'Ja, eee... sam kiedyś byłem ojcem, opiekowałem się córką.', en: 'I uh- I used to be a dad myself, taking care of my daughter.', emotion: 'sad' },
  { s: 'mylo', start: 905.56, end: 910.95, t: 'Ale, cóż, sam fakt, że jestem w placówce odkupienia, mówi sam za siebie.', en: 'But, well, I think the fact that I\'m in a redemption facility says enough.', emotion: 'sad' },
  { s: 'ivy', start: 911.47, end: 912.75, t: 'Co zrobiłeś?', en: 'What did you do?', emotion: 'whisper' },
  { s: 'mylo', start: 913.79, end: 916.19, t: 'Coś, z czym nie jestem jeszcze gotowy się zmierzyć.', en: 'Something I\'m not ready to confront yet.', emotion: 'sad' },
  { s: 'ivy', start: 918.64, end: 922.83, t: 'Mylo... nie wiem, jak to miejsce wygląda teraz z twojej perspektywy,', en: 'Mylo.. I\'m not sure what this place looks like to you right now' },
  { s: 'ivy', start: 923.51, end: 928.19, t: 'ale tu jest, cóż... mówiąc krótko, istne piekło.', en: 'but this place is, well, H-E double hockey sticks, to put it short.', emotion: 'sad' },
  { s: 'ivy', start: 929.03, end: 932.03, t: 'Jesteśmy tu z Soxem uwięzieni od około roku.', en: 'Me and Sox have been trapped down here for about a year.' },
  { s: 'ivy', start: 932.37, end: 933.83, t: 'Walczymy o życie.', en: 'Fighting for our lives.', emotion: 'serious' },
  { s: 'ivy', start: 934.31, end: 939.32, t: 'Na początku wszystko wygląda niewinnie. Jak teraz, gdy zbieramy prezenty dla dzieciaków!', en: 'It all looks innocent at first. Like right now we\'re collecting presents for some kids!' },
  { s: 'ivy', start: 939.32, end: 941.39, t: 'Brzmi miło.', en: 'It sounds nice.' },
  { s: 'ivy', start: 941.39, end: 945.88, t: 'Ale koniec końców to tylko pretekst, żeby wyprowadzić nas na teren łowiecki.', en: 'But at the end of the day, it\'s just an excuse to bring us out to the hunting grounds.', emotion: 'serious' },
  { s: 'mylo', start: 946.70, end: 949.15, t: 'Cóż, może niedługo uda wam się wyjść.', en: 'Well maybe you\'ll get to leave soon.' },
  { s: 'ivy', start: 949.15, end: 952.03, t: 'Naszą największą szansą jest powrót Shiloha.', en: 'The best chance we have is Shiloh coming back.' },
  { s: 'ivy', start: 952.47, end: 954.35, t: 'Sox naprawdę wierzy, że on wróci.', en: 'Sox really believes he will.' },
  { s: 'ivy', start: 954.82, end: 958.23, t: 'Ale my nawet nie wiemy, czy on w ogóle stąd wyszedł.', en: 'But we don\'t even know if he ever actually left.', emotion: 'sad' },
  { s: 'ivy', start: 959.03, end: 962.55, t: 'Nawet jeśli tak, nie winiłabym go, gdyby się za siebie nie obejrzał.', en: 'Even if he did, I wouldn\'t blame him for not looking back.', emotion: 'sad' },
  { s: 'ivy', start: 963.51, end: 965.63, t: 'Po prostu... boję się...', en: 'I\'m just- Afraid...', emotion: 'whisper' },
  { s: 'ivy', start: 966.39, end: 968.35, t: 'I szczerze mówiąc, mniej o siebie.', en: 'And honestly, less for me.', emotion: 'sad' },
  { s: 'ivy', start: 969.07, end: 973.87, t: 'Sox jest dla mnie jak młodszy brat, ale jak mam go tu chronić?', en: 'Sox is like a little brother to me, but how can I protect him down here?', emotion: 'sad' },
  { s: 'ivy', start: 974.23, end: 979.59, t: 'Pewnego dnia może trafić na test, w którym mnie nie będzie, i nikt nie potrzyma go za rękę tak jak ja.', en: 'One day he might be selected for a test I\'m not a part of, and no one is going to hold his hand like I do.', emotion: 'sad' },
  { s: 'ivy', start: 982.53, end: 986.75, t: 'Przepraszam, przepraszam... Nie powinnam zrzucać tego wszystkiego na ciebie...', en: 'I\'m sorry, I\'m sorry.. I. Shouldn\'t put all this on you...', emotion: 'sad' },
  { s: 'mylo', start: 986.75, end: 988.99, t: 'Nie, nie, w porządku.', en: 'no, no, it\'s ok.' },
  { s: 'mylo', start: 988.99, end: 991.22, t: 'Żałuję tylko, że nie mam odpowiedzi, której mógłbym ci udzielić.', en: 'I just wish there was an answer I could give you.', emotion: 'sad' },
  { s: 'malachi', start: 991.22, end: 992.47, t: '(Krzyk Mala w oddali)', en: '*Mal screams in the distance*', emotion: 'panic', note: 'W tle' },
  { s: 'ivy', start: 992.47, end: 993.07, t: 'To Mal!', en: 'That\'s Mal!', emotion: 'panic' },
  { s: 'ivy', start: 993.55, end: 997.23, t: 'P-powinnam to sprawdzić. Przypilnuj Soxa, proszę...', en: 'I-I should check that out. Watch over Sox please...', emotion: 'panic' },
  { s: 'shiloh', start: 998.87, end: 1000.19, t: 'Czemu mnie zostawiłeś, Malachi...', en: 'Why did you leave me Malachi..', emotion: 'whisper' },
  { s: 'malachi', start: 1000.19, end: 1002.19, t: 'Nie zostawiłem cię!', en: 'I didn\'t leave you-', emotion: 'panic' },
  { s: 'shiloh', start: 1002.19, end: 1003.91, t: 'Zostawiłeś mnie!', en: 'You left me!', emotion: 'angry' },
  { s: 'shiloh', start: 1004.27, end: 1009.56, t: 'Myślisz, że po tym wszystkim, co zrobili? Tak po prostu... pozwoliliby mi odejść?', en: 'You think after everything they\'ve done? They would just.. let me leave?', emotion: 'sad' },
  { s: 'shiloh', start: 1011.43, end: 1013.41, t: 'Wciąż tu jestem, Malachi...', en: 'I\'m still here Malachi..', emotion: 'whisper' },
  { s: 'shiloh', start: 1014.07, end: 1016.91, t: 'Tu jest tak... z-zimno...', en: 'It\'s so... c-cold down here...', emotion: 'sad' },
  { s: 'shiloh', start: 1018.03, end: 1019.67, t: 'J-ja chcę do domu...', en: 'I-I wanna go home..', emotion: 'sad' },
  { s: 'ivy', start: 1020.35, end: 1021.83, t: 'Mal! Nic ci nie jest?', en: 'Mal! Are you OK?', emotion: 'panic' },
  { s: 'malachi', start: 1021.83, end: 1025.07, t: 'Nie! To coś podszywa się pod Shiloha!', en: 'No! This thing is impersonating Shiloh!', emotion: 'panic' },
  { s: 'shiloh', start: 1025.27, end: 1027.53, t: 'Proszę... pomóż mi...', en: 'Please... help me..', emotion: 'sad' },
  { s: 'shiloh', start: 1027.53, end: 1028.81, t: 'Mal...', en: 'Mal...', emotion: 'whisper' },
  { s: 'ivy', start: 1028.81, end: 1031.59, t: 'To... nie jest Shiloh.', en: 'That\'s- not Shiloh.', emotion: 'panic' },
  { s: 'mylo', start: 1035.33, end: 1036.05, t: 'Hej, Sox.', en: 'Hey Sox' },
  { s: 'sox', start: 1036.75, end: 1037.31, t: 'Hej...', en: 'Hey..' },
  { s: 'mylo', start: 1037.67, end: 1040.55, t: 'Słuchaj, przepraszam za to, co powiedziałem.', en: 'listen, I\'m sorry about what I said.', emotion: 'sad' },
  { s: 'mylo', start: 1041.31, end: 1042.51, t: 'Nie miałem tego na myśli w ten sposób.', en: 'I didn\'t mean it like that.' },
  { s: 'sox', start: 1043.03, end: 1045.99, t: 'W porządku... słyszałem o wiele gorsze rzeczy od ojca.', en: 'it\'s fine.. I\'ve heard way worse from my dad.', emotion: 'sad' },
  { s: 'sox', start: 1046.67, end: 1049.86, t: 'Chyba po prostu muszę być w tym wszystkim trochę bardziej pewny siebie.', en: 'I guess I just need to be a bit more confident about it' },
  { s: 'mylo', start: 1050.71, end: 1052.63, t: 'Powinieneś czuć się swobodnie, będąc sobą.', en: 'And you should be comfortable being you.' },
  { s: 'sox', start: 1052.63, end: 1054.43, t: 'Chciałbym, żeby to było takie proste.', en: 'I wish it was that easy.', emotion: 'sad' },
  { s: 'sox', start: 1055.59, end: 1058.95, t: 'Powinniśmy, eee... poszukać innych prezentów.', en: 'We should um- look for other presents.' },
  { s: 'mylo', start: 1058.95, end: 1059.67, t: 'Dobry pomysł.', en: 'Good call.' },
  { s: 'sox', start: 1062.92, end: 1065.73, t: 'Jestem dla niej ciężarem, prawda?', en: 'I\'m weighing her down, aren\'t I?', emotion: 'sad' },
  { s: 'mylo', start: 1066.12, end: 1067.56, t: 'Słyszałeś to wszystko?', en: 'You overheard all that?', emotion: 'shock' },
  { s: 'sox', start: 1067.92, end: 1069.16, t: 'Trudno było nie usłyszeć...', en: 'It was hard not to-' },
  { s: 'sox', start: 1070.02, end: 1071.70, t: 'Nigdy nie słyszałem, żeby Ivy płakała.', en: 'I\'ve never heard Ivy cry.', emotion: 'sad' },
  { s: 'mylo', start: 1072.23, end: 1073.43, t: 'To nie twoja wina.', en: 'It\'s not you.' },
  { s: 'mylo', start: 1074.23, end: 1078.27, t: 'To miejsce ma nas złamać. Jak to niby miałaby być twoja wina?', en: 'This place is designed to break us. How could it be your fault?', emotion: 'serious' },
  { s: 'sox', start: 1078.43, end: 1081.34, t: 'Brzmiała, jakby bardziej martwiła się o moje życie niż o własne...', en: 'She sounded more concerned about my life than her own-', emotion: 'sad' },
  { s: 'sox', start: 1081.34, end: 1083.71, t: 'Jak mam się z tym czuć?', en: 'How am I supposed to feel about that?', emotion: 'sad' },
  { s: 'mylo', start: 1084.59, end: 1086.51, t: 'Moja córka była podobna.', en: 'My daughter was similar.' },
  { s: 'mylo', start: 1087.11, end: 1090.79, t: 'Jej poczucie własnej wartości zależało od tego, co myśleli o niej inni.', en: 'Her self worth was very much tied to what others thought of her.' },
  { s: 'sox', start: 1091.63, end: 1095.74, t: 'Chyba nie najlepiej okazywałem jej swoją wdzięczność...', en: 'I guess. I haven\'t been the best at showing my gratitude towards her..', emotion: 'sad' },
  { s: 'mylo', start: 1096.59, end: 1099.31, t: 'Więc może o tym powinniście porozmawiać, jak to się skończy.', en: 'Then maybe that\'s a talk you should have after this.' },
  { s: 'sox', start: 1100.00, end: 1105.79, t: 'Ta, mówiła, że chciałaby, żebym więcej rozmawiał. Więc to chyba dobry początek.', en: 'Yeah, she did say she wanted me to talk more. So I guess that\'s a good start.' },
  { s: 'sox', start: 1106.63, end: 1107.47, t: 'Jezu...', en: 'Jesus...', emotion: 'whisper' },
  { s: 'mylo', start: 1108.71, end: 1110.19, t: 'Co tu się stało?', en: 'What happened in here?', emotion: 'shock' },
  { s: 'sox', start: 1110.31, end: 1114.71, t: 'Na środku leży lalka. To mógłby być dobry prezent.', en: 'There\'s a doll in the middle. That could be a good present.' },
  { s: 'mylo', start: 1115.03, end: 1117.51, t: 'Nie wiem, czy mam ochotę to brać.', en: 'I\'m not sure how I feel about taking that.', emotion: 'sad' },
  { s: 'sox', start: 1118.23, end: 1122.31, t: 'Dobra, dam radę. Chyba...', en: 'OK, I can do it. I guess..' },
  { s: 'mylo', start: 1131.56, end: 1133.06, t: 'SOX, UWAŻAJ!', en: 'SOX LOOKOUT!', emotion: 'panic' },
  { s: 'sox', start: 1134.44, end: 1135.00, t: 'ZDEJMIJCIE GO ZE MNIE!', en: 'GET HIM OFF ME!', emotion: 'panic' },
  { s: 'sox', start: 1138.24, end: 1140.28, t: 'PROSZĘ! ZDEJMIJCIE GO!', en: 'PLEASE! GET HIM OFF!', emotion: 'panic' },
  { s: 'mylo', start: 1143.33, end: 1144.48, t: 'NIE RUSZAJ SIĘ!', en: 'HOLD STILL!', emotion: 'panic' },
  { s: 'sox', start: 1147.90, end: 1151.98, t: 'Ty... naprawdę mnie uratowałeś.', en: 'You actually saved me.', emotion: 'shock' },
  { s: 'mylo', start: 1153.11, end: 1156.28, t: 'Prawie sobie przy tym kręgosłup wyrwałem, ale tak...', en: 'I almost pulled my back out doing it, but yeah..', emotion: 'sarcastic' },
  { s: 'sox', start: 1156.28, end: 1159.67, t: 'Ja... eee, zazwyczaj spodziewam się, że ludzie po prostu uciekną.', en: 'I- uh I usually just expect people to run away.', emotion: 'sad' },
  { s: 'mylo', start: 1160.73, end: 1164.73, t: 'Cóż, może Ivy nie musi być jedyną osobą, która ma na ciebie oko.', en: 'Well, maybe Ivy doesn\'t need to be the only one looking out for you.' },
  { s: 'malachi', start: 1166.25, end: 1167.73, t: 'Co to znaczy, że to nie Shiloh?', en: 'What do you mean that\'s not Shiloh?', emotion: 'panic' },
  { s: 'malachi', start: 1168.67, end: 1170.03, t: 'ON TU JEST! NIE WIDZISZ GO?!', en: 'HE\'S RIGHT THERE! CAN\'T YOU SEE HIM!?', emotion: 'panic' },
  { s: 'malachi', start: 1170.35, end: 1170.85, t: 'Ja...', en: 'I...', emotion: 'shock' },
  { s: 'shiloh', start: 1171.71, end: 1173.53, t: 'Nie patrz na nią, Malachi...', en: 'Don\'t look at her Malachi...', emotion: 'whisper' },
  { s: 'shiloh', start: 1174.03, end: 1177.67, t: 'Spójrz. Na. Mnie...', en: 'Look, At, Me...', emotion: 'whisper' },
  { s: 'shiloh', start: 1177.67, end: 1181.75, t: 'Spójrz, kogo zostawiłeś za sobą, bo po prostu nie chciałeś wydobrzeć.', en: 'Look at who you left behind because you simply refused to get better.', emotion: 'sad' },
  { s: 'shiloh', start: 1182.35, end: 1187.15, t: 'A teraz jestem zupełnie sam... Tutaj na dole...', en: 'And now I\'m all alone... Down here...', emotion: 'sad' },
  { s: 'rico', start: 1188.23, end: 1190.31, t: 'Z szopem...', en: 'With a raccoon....', emotion: 'whisper' },
  { s: 'rico', start: 1190.31, end: 1192.08, t: '(złowieszczy śmiech)', en: '*evil laughing*', emotion: 'laugh' },
  { s: 'malachi', start: 1192.08, end: 1192.99, t: 'T-ty jesteś...', en: 'Y-you\'re...', emotion: 'panic' },
  { s: 'rico', start: 1195.00, end: 1196.88, t: 'SIEMA, SIEROTO!', en: 'HIYYA ORPHAN BOY!', emotion: 'happy' },
  { s: 'ivy', start: 1197.14, end: 1197.75, t: '(odległy krzyk)', en: '*distant scream*', emotion: 'panic', note: 'W tle' },
  { s: 'sox', start: 1198.11, end: 1200.39, t: 'To Ivy! Musimy jej pomóc!', en: 'That\'s Ivy! We need to help her!', emotion: 'panic' },
  { s: 'sox', start: 1215.64, end: 1216.14, t: 'IVY!!!', en: 'IVY!!!', emotion: 'panic' },
  { s: 'howl', start: 1217.87, end: 1221.63, t: 'Wszystkie prezenty zostały dostarczone. Proszę wrócić do pociągu.', en: 'All presents have been received- Please return to the train.', emotion: 'neutral', note: 'Głośnik' },
  { s: 'rico', start: 1221.63, end: 1225.58, t: 'Słyszycie to, zwierzaczki? Czas się zawijaaaać!', en: 'You hear that critters? it\'s time to gooooo.', emotion: 'sarcastic' },
  { s: 'rico', start: 1225.93, end: 1231.52, t: 'Może zostawicie mnie i małą Ivy sam na sam z naszymi sprawami... hm?', en: 'Why don\'t you leave me a little Ivy here to our business.. hm?', emotion: 'sarcastic' },
  { s: 'ivy', start: 1232.91, end: 1234.53, t: 'Po prostu idźcie.', en: 'Just go.', emotion: 'sad' },
  { s: 'sox', start: 1238.77, end: 1240.25, t: 'Pu-puść ją.', en: 'Let-let her go.', emotion: 'panic' },
  { s: 'ivy', start: 1240.29, end: 1241.71, t: 'Sox... proszę...', en: 'Sox.. please...', emotion: 'sad' },
  { s: 'rico', start: 1242.19, end: 1248.53, t: 'O, cóż to? Mały chłopczyk Sox naprawdę myśli, że w końcu się postawi i uratuje przyjaciół?', en: 'Oh. what\'s this? Little Sox boy really thinks they can finally- stand up and save his friends?', emotion: 'sarcastic' },
  { s: 'rico', start: 1249.01, end: 1251.52, t: 'No dalej... UDERZ MNIE!', en: 'Go on then.. HIT ME!', emotion: 'angry' },
  { s: 'ivy', start: 1251.52, end: 1254.01, t: 'Sox, proszę... Po prostu idź...', en: 'Sox please... Just go...', emotion: 'sad' },
  { s: 'ivy', start: 1254.25, end: 1255.45, t: 'Nie warto...', en: 'It\'s not worth it...', emotion: 'sad' },
  { s: 'sox', start: 1255.45, end: 1259.43, t: 'Jak możesz tak mówić?! Mieliśmy wyjść stąd razem!', en: 'How can you say that!? We\'re supposed to leave together!', emotion: 'panic' },
  { s: 'sox', start: 1259.79, end: 1260.75, t: 'NA RANCZO!', en: 'TO THE RANCH!', emotion: 'panic' },
  { s: 'ivy', start: 1261.31, end: 1263.34, t: 'To teraz nieważne, Sox...', en: 'That\'s not important right now Sox...', emotion: 'sad' },
  { s: 'sox', start: 1263.96, end: 1265.27, t: 'Ważne...', en: 'Yes it is..', emotion: 'sad' },
  { s: 'sox', start: 1266.67, end: 1268.78, t: 'Nie mogę znowu zostać sam.', en: 'I can\'t be left alone again.', emotion: 'sad' },
  { s: 'mylo', start: 1269.18, end: 1269.94, t: 'Sox...', en: 'Sox...', emotion: 'sad' },
  { s: 'rico', start: 1271.47, end: 1274.79, t: '(złowieszczy śmiech)', en: '*evil laughter*', emotion: 'laugh' },
  { s: 'rico', start: 1274.79, end: 1278.22, t: 'M-mm... mm... mo-może potrzebujesz trochę więcej motywacji.', en: 'M-mm..mm..ma Maybe you need some more motivation.', emotion: 'sarcastic' },
  { s: 'rico', start: 1278.43, end: 1281.71, t: 'Policzę do trzech...', en: 'I\'ll give you till the count of 3...', emotion: 'sarcastic' },
  { s: 'rico', start: 1281.71, end: 1283.21, t: 'Raz!', en: '1', emotion: 'angry' },
  { s: 'sox', start: 1284.16, end: 1285.09, t: 'Zrobię to...', en: 'I\'ll do it...', emotion: 'panic' },
  { s: 'ivy', start: 1285.30, end: 1286.84, t: 'Sox! Nie!', en: 'Sox! Don\'t-', emotion: 'panic' },
  { s: 'rico', start: 1286.84, end: 1287.86, t: 'Dwa!!!', en: '2!!!', emotion: 'angry' },
  { s: 'mylo', start: 1288.17, end: 1289.18, t: 'Sox, myślę, że lepiej będzie, jak...', en: 'Sox I think it\'s best if we-', emotion: 'panic' },
  { s: 'sox', start: 1289.18, end: 1290.00, t: 'AAAAARGH!!!', en: 'ARGHHHHH!!!', emotion: 'panic' },
  { s: 'rico', start: 1291.70, end: 1293.42, t: 'Zły wybór, koleżko.', en: 'Bad choice, bucko.', emotion: 'sarcastic' },
  { s: 'ivy', start: 1294.35, end: 1295.06, t: 'SOX!', en: 'SOX!', emotion: 'panic' },
  { s: 'ivy', start: 1295.52, end: 1299.25, t: 'N-nie... N-nieeee...', en: 'N-no.... N-nooo....', emotion: 'sad' },
  { s: 'ivy', start: 1303.66, end: 1307.94, t: 'Jesteś dokładnie taki sam jak my wszyscy. Jego marionetka.', en: 'You\'re just the same as all of us. His puppet.', emotion: 'angry' },
  { s: 'rico', start: 1315.71, end: 1316.73, t: 'Trzy!!', en: '3!!', emotion: 'angry' },
  { s: 'sox', start: 1324.01, end: 1326.24, t: 'Ivy...', en: 'Ivy...', emotion: 'shock' },
  { s: 'mylo', start: 1328.77, end: 1330.21, t: 'MAL! Pomóż mi złapać Soxa!', en: 'MAL! Help me grab Sox!', emotion: 'panic' },
  { s: 'mylo', start: 1330.21, end: 1331.09, t: 'Wychodzimy.', en: 'we\'re leaving.', emotion: 'serious' },
  { s: 'mylo', start: 1334.43, end: 1336.67, t: 'Mal! O CHOLERA JASNA!', en: 'Mal! OH GOD DAMN IT!', emotion: 'angry' },
  { s: 'sox', start: 1339.42, end: 1341.10, t: 'Nie możemy jej zostawić...', en: 'we can\'t leave her...', emotion: 'sad' },
  { s: 'mylo', start: 1341.34, end: 1342.54, t: 'Nie żyje.', en: 'she\'s gone.', emotion: 'serious' },
  { s: 'mylo', start: 1342.54, end: 1343.06, t: 'Przepraszam...', en: 'I\'m sorry...', emotion: 'sad' },
  { s: 'rico', start: 1343.44, end: 1350.55, t: 'Biedny, biedny Mylo, och, łe, łe, łe... Zostawiony sam, gdy najbardziej potrzebuje pomocy.', en: 'Poor, poor Mylo oh, wa wa wa left alone when he needs help the most.', emotion: 'sarcastic' },
  { s: 'rico', start: 1352.94, end: 1354.33, t: 'Coś mi to przypomina...', en: 'This reminds me of something...', emotion: 'sarcastic' },
  { s: 'mylo', start: 1354.33, end: 1355.08, t: 'ZAMKNIJ SIĘ!', en: 'SHUT UP!', emotion: 'angry' },
  { s: 'rico', start: 1355.08, end: 1357.33, t: 'Aww... trafiłem w czuły punkt?', en: 'Aww.. did I strike a nerve?', emotion: 'sarcastic' },
  { s: 'rico', start: 1357.82, end: 1360.92, t: 'Nie lubisz rozmawiać o swojej rodzinie, co, Mylo?', en: 'You don\'t like talking about your family, do you, Mylo?', emotion: 'sarcastic' },
  { s: 'rico', start: 1361.50, end: 1366.07, t: 'Nie musimy rozmawiać. Bo na szczęście nie tylko głowie Ivy potrafię zrobić...', en: 'We don\'t need to talk. Because luckily, it\'s not only Ivy\'s head I can make...', emotion: 'sarcastic' },
  { s: 'rico', start: 1366.07, end: 1366.80, t: 'PYK!', en: 'POP!', emotion: 'happy' },
  { s: 'howl', start: 1368.42, end: 1369.50, t: 'Wstrzymaj się.', en: 'Hold back.', emotion: 'serious' },
  { s: 'rico', start: 1371.00, end: 1372.68, t: 'Heh... heh...', en: 'heh.. heh..', emotion: 'laugh' },
  { s: 'rico', start: 1373.17, end: 1374.41, t: 'Uratowany przez gong.', en: 'Saved by the bell.', emotion: 'sarcastic' },
  { s: 'rico', start: 1375.18, end: 1377.49, t: 'Do zobaczenia wkrótce, Mylo...', en: 'I\'ll be seeing you again soon Mylo...', emotion: 'sarcastic' },
  { s: 'rico', start: 1383.03, end: 1384.80, t: 'Haloooo!', en: 'Hellloooooo', emotion: 'sarcastic' },
  { s: 'howl', start: 1385.39, end: 1387.47, t: 'Mówiłem ci, żebyś obchodził się z nimi łagodnie.', en: 'I told you to go easy on them.', emotion: 'serious' },
  { s: 'rico', start: 1387.97, end: 1392.79, t: 'Co? Muszę dać nowemu przedsmak tego, jak wygląda ten świat!', en: 'What? I have to give the new guy some kind of taste of what this world is like!', emotion: 'angry' },
  { s: 'howl', start: 1393.03, end: 1398.26, t: 'To nie jest rzeźnia. To szansa.', en: 'This is not a bloodbath. This is an opportunity.', emotion: 'serious' },
  { s: 'rico', start: 1399.14, end: 1403.78, t: 'Dałeś mi robotę... Nie mogę się czasem trochę zabawić?', en: 'You gave me a job.. Can\'t I have a little fun every now and again?', emotion: 'sarcastic' },
  { s: 'howl', start: 1404.02, end: 1405.92, t: 'Pamiętaj o swojej przysiędze.', en: 'Remember your oath.', emotion: 'serious' },
  { s: 'howl', start: 1406.50, end: 1410.02, t: 'Trzymaj się jej, albo będziesz pływać z resztą.', en: 'Stick to it or you\'ll be swimming with the rest.', emotion: 'serious' },
  { s: 'rico', start: 1412.83, end: 1414.15, t: 'Nie jestem marionetką.', en: 'I\'m not a puppet.', emotion: 'angry' },
  { s: 'malachi', start: 1433.80, end: 1434.72, t: 'Wszystko z nim w porządku?', en: 'Is he all right?', emotion: 'sad' },
  { s: 'mylo', start: 1435.08, end: 1438.00, t: 'Nie dzięki tobie! Zostawiłeś go na pewną śmierć!', en: 'No thanks to you! You left him for dead!', emotion: 'angry' },
  { s: 'malachi', start: 1438.08, end: 1441.08, t: 'Myślisz, że chciałem?! MUSIAŁEM! ZAGONIŁ NAS W RÓG!', en: 'You think I wanted to? I HAD TO! HE WAS CORNERING US!', emotion: 'angry' },
  { s: 'mylo', start: 1441.28, end: 1442.68, t: 'A ja jakoś wróciłem cały i zdrowy.', en: 'And I made it back just fine.', emotion: 'sarcastic' },
  { s: 'malachi', start: 1442.68, end: 1448.76, t: 'I ile razy jeszcze tak będzie, co?! Żyjesz tylko dlatego, że on tego chce!', en: 'And How many times is that going to happen, huh!? You\'re only alive because he wants you to be!', emotion: 'angry' },
  { s: 'malachi', start: 1449.50, end: 1452.26, t: 'Okej? Nie ma innego wyjścia...', en: 'OK? there\'s no other way...', emotion: 'sad' },
  { s: 'malachi', start: 1452.26, end: 1454.70, t: 'RICO NIE ZABIŁBY CIĘ NA MIEJSCU!', en: 'RICO WOULDN\'T HAVE KILLED YOU ON THE SPOT!', emotion: 'angry' },
  { s: 'mylo', start: 1454.74, end: 1457.62, t: 'I CO Z TEGO?! MIAŁEM PO PROSTU POZWOLIĆ MU UMRZEĆ?!', en: 'SO WHAT!? I WAS JUST SUPPOSED TO LET HIM DIE!?', emotion: 'angry' },
  { s: 'malachi', start: 1458.74, end: 1461.02, t: 'Ludzie nie żyją tu długo.', en: 'People don\'t last long here.', emotion: 'serious' },
  { s: 'malachi', start: 1462.10, end: 1466.78, t: 'Najlepsze, co możesz dla siebie zrobić... To się nie przywiązywać.', en: 'The best thing you can do for yourself- Is not get attached.', emotion: 'sad' },
  { s: 'malachi', start: 1468.73, end: 1472.56, t: 'Bo inaczej... tak to się kończy.', en: 'Or- That\'s what happens to ya.', emotion: 'sad' },
  { s: 'howl', start: 1474.62, end: 1477.46, t: 'Ból jest najlepszym motywatorem, jaki mamy.', en: 'Pain is the best motivator we have.', emotion: 'serious' },
  { s: 'howl', start: 1478.10, end: 1483.02, t: 'Bez zrozumienia bólu nie potrafisz docenić wartości życia.', en: 'Without understanding pain, you can\'t appreciate the value of life.', emotion: 'serious' },
  { s: 'howl', start: 1483.50, end: 1485.94, t: 'Nawet dzisiaj uważam, że widzieliśmy rozwój.', en: 'Even today, I think we\'ve seen growth.', emotion: 'serious' },
  { s: 'howl', start: 1486.90, end: 1494.30, t: 'Możecie postrzegać moje metody odkupienia jako barbarzyńskie albo... nieludzkie, ale prosta prawda jest taka, że...', en: 'You can see my ways of redemption as barbaric or- inhumane, but the simple truth is.', emotion: 'serious' },
  { s: 'howl', start: 1495.38, end: 1496.54, t: 'działają.', en: 'It works.', emotion: 'whisper' },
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
    demoPitchHz: c.demoPitchHz,
    muted: false,
    solo: false,
    volume: 1,
    pan: 0,
    armed: false,
    updatedAt: now,
  }));

  const cues: DubCue[] = SYNCED_PILOT_CUES.map((ln, idx) => {
    const startSec = Number(ln.start.toFixed(2));
    const durationSec = Number(Math.max(0.45, ln.end - ln.start).toFixed(2));
    return {
      id: `pop-cue-${idx + 1}`,
      characterId: SLUG_TO_ID[ln.s],
      text: ln.t,
      textAlt: ln.en,
      startSec,
      durationSec,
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
      updatedAt: now,
    };
  });

  // Final overlap guarantee per character: trim previous clip tail slightly rather than
  // pushing the next cue's exact SRT startSec forward.
  const lastCueByChar = new Map<string, DubCue>();
  for (const cue of cues) {
    const prev = lastCueByChar.get(cue.characterId);
    if (prev) {
      const prevEnd = prev.startSec + prev.durationSec;
      if (cue.startSec < prevEnd + 0.02) {
        const maxPrevDur = cue.startSec - 0.02 - prev.startSec;
        if (maxPrevDur >= 0.35) {
          prev.durationSec = Number(maxPrevDur.toFixed(2));
        } else {
          cue.startSec = Number((prevEnd + 0.02).toFixed(2));
        }
      }
    }
    lastCueByChar.set(cue.characterId, cue);
  }

  const markers: TimelineMarker[] = PAWS_PILOT_CHAPTERS.map((m) => ({ ...m }));
  return { characters, cues, markers, durationSec: 1538 };
}

/**
 * Detects an untouched Paws of Purity Pilot project (local MP4 + bare "Postać 1" + no cues).
 */
export function shouldAutoLoadPawsPilot(project: DubbingProject): boolean {
  if (project.cues.length > 0) return false;
  const fileMatch =
    /paws\s*of\s*purity.*pilot/i.test(project.video.fileName ?? '') ||
    /paws.*pilot/i.test(project.video.fileName ?? '');
  if (!fileMatch) return false;
  const onlyDefaultChar =
    project.characters.length === 0 ||
    (project.characters.length === 1 && /^postać\s*1$/i.test(project.characters[0].name.trim()));
  return onlyDefaultChar;
}

/**
 * Detects an older, approximate pre-SRT auto-loaded Paws of Purity Pilot project
 * with zero recorded takes so we can safely upgrade its timings & textAlt to the
 * exact 593-block YouTube SRT sync without ever touching user recordings.
 */
export function shouldAutoUpgradePawsPilotTiming(project: DubbingProject): boolean {
  if (project.cues.length < 200) return false;
  const allPopCues = project.cues.every((c) => /^pop-cue-\d+$/.test(c.id));
  if (!allPopCues) return false;
  const hasAnyTake = project.cues.some((c) => c.takes.length > 0);
  if (hasAnyTake) return false;
  const firstCue = project.cues[0];
  const alreadySynced =
    Math.abs(firstCue.startSec - 16.97) < 0.05 &&
    Boolean(firstCue.textAlt) &&
    project.cues.length === SYNCED_PILOT_CUES.length;
  return !alreadySynced;
}

/**
 * Applies the complete SRT-synced Polish Paws of Purity Pilot script into an existing project
 * while preserving the user's locally uploaded MP4 video, thumbnails, and original audio.
 */
export function applyPawsOfPurityPilotScript(project: DubbingProject): DubbingProject {
  const data = buildPawsOfPurityPilotData();
  const nextDuration = Math.max(project.durationSec, project.video.durationSec ?? 0, data.durationSec);
  return {
    ...project,
    seriesId: 'paws-of-purity',
    title: project.title === 'Nowy projekt' ? 'Łapy Oczyszczenia — Pilot (PL)' : project.title,
    durationSec: nextDuration,
    characters: data.characters,
    cues: data.cues,
    markers: data.markers,
    updatedAt: Date.now(),
  };
}

/** Lines (numbers from the cue ids) that older copies of the script gave to somebody else. */
const WRONG_SPEAKERS: Partial<Record<SpeakerSlug, number[]>> = {
  announcer: [333],
  howl: [15, 16, 17, 18, 21, 22, 24, 25, 26, 28, 29, 30, 32, 33, 381],
  ivy: [101, 102, 111, 112, 128, 152, 154, 176, 237, 319, 320, 348, 356, 357],
  malachi: [20, 282, 361, 365, 368, 390, 392],
  mylo: [144, 151, 179, 291, 303, 305, 363, 367, 389, 391, 393, 394],
  shiloh: [326],
  sox: [100, 104, 114, 116, 117, 119, 129, 153, 175, 186, 292, 304, 309, 360],
};

/** Gives the lines in a saved Pilot to the right characters. Lines the crew moved by themselves stay as they are. */
export function fixPilotSpeakers(project: DubbingProject): DubbingProject {
  if (!project.cues.some((c) => c.id.startsWith('pop-cue-'))) return project;
  const data = buildPawsOfPurityPilotData();
  const right = new Map(data.cues.map((c) => [c.id, c]));
  const wrong = new Map<string, string>(
    Object.entries(WRONG_SPEAKERS).flatMap(([slug, lines]) => lines.map((n) => [`pop-cue-${n}`, SLUG_TO_ID[slug as SpeakerSlug]] as const))
  );
  const now = Date.now();
  let changed = false;
  const cues = project.cues.map((cue) => {
    const line = right.get(cue.id);
    if (!line || cue.textAlt !== line.textAlt || wrong.get(cue.id) !== cue.characterId) return cue;
    changed = true;
    const text = cue.text === 'Przepraszam, przepraszam. Nie chciałem cię wystraszyć.' ? line.text : cue.text;
    return { ...cue, characterId: line.characterId, text, updatedAt: now };
  });
  if (!changed) return project;
  const missing = data.characters.filter((c) => cues.some((q) => q.characterId === c.id) && !project.characters.some((p) => p.id === c.id));
  return { ...project, cues, characters: [...project.characters, ...missing], updatedAt: now };
}

import type { VoicePresetId } from '../types/dubbing';

export interface CharacterTemplate {
  key: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  avatarUrl?: string;
  voiceArchetype: string;
  auditionLinePl: string;
  defaultVoicePreset: VoicePresetId;
  expectedF0Hz: [number, number]; // Rough guess, used only to name speakers found by Auto-Dub
}

export const CASTING_SERIES_OPTIONS = [
  { id: 'paws-of-purity', label: 'Łapy Oczyszczenia (Paws of Purity)' },
  { id: 'helluva-boss', label: 'Piekielny Szef (Helluva Boss)' },
] as const;

export const HELLUVA_ROSTER: CharacterTemplate[] = [
  {
    key: 'blitzo',
    name: 'Blitzø',
    role: 'Szef I.M.P. · Główny bohater',
    color: '#e35b64',
    avatarEmoji: '🦎',
    voiceArchetype: 'Zadziorny, szybki, sarkastyczny tenor-baryton z dużą energią',
    auditionLinePl: 'Dobra, ekipa! Plan jest banalny: wchodzimy głośno, kończymy szybko i nikt nie pyta!',
    defaultVoicePreset: 'buddy',
    expectedF0Hz: [132, 215],
  },
  {
    key: 'moxxie',
    name: 'Moxxie',
    role: 'Specjalista od broni · Analityk I.M.P.',
    color: '#f06595',
    avatarEmoji: '🎯',
    voiceArchetype: 'Wyraźny, lekko nerwowy, inteligentny tenor',
    auditionLinePl: 'To jest całkowicie niezgodne z planem! Czy możemy choć raz zachować odrobinę klasy?',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [155, 240],
  },
  {
    key: 'millie',
    name: 'Millie',
    role: 'Wojowniczka I.M.P. · Serce zespołu',
    color: '#ff8787',
    avatarEmoji: '🪓',
    voiceArchetype: 'Ciepły, żywiołowy, zadziorny mezzo-sopran',
    auditionLinePl: 'Nie martw się, kochanie! Jak trzeba będzie, to sama to wszystko pozamiatam!',
    defaultVoicePreset: 'studio_pro',
    expectedF0Hz: [195, 290],
  },
  {
    key: 'loona',
    name: 'Loona',
    role: 'Recepcjonistka I.M.P. · Hellhound',
    color: '#b197fc',
    avatarEmoji: '🐺',
    voiceArchetype: 'Znudzony, chłodny, lekko matowy alt z pazurem',
    auditionLinePl: 'Serio? Musisz mi zawracać głowę akurat teraz? Zostaw to na biurku i wyjdź.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [165, 240],
  },
  {
    key: 'stolas',
    name: 'Stolas',
    role: 'Książę Goetia · Ojciec Octavii',
    color: '#74c0fc',
    avatarEmoji: '🦉',
    voiceArchetype: 'Arystokratyczny, miękki, śpiewny i teatralny baryton',
    auditionLinePl: 'Och, kochanie… gwiazdy dziś śpiewają wyjątkowo wyraźnie, nie uważasz?',
    defaultVoicePreset: 'studio_pro',
    expectedF0Hz: [118, 192],
  },
  {
    key: 'octavia',
    name: 'Octavia',
    role: 'Córka Stolasa',
    color: '#d0bfff',
    avatarEmoji: '🌙',
    voiceArchetype: 'Spokojny, lekko melancholijny, naturalny mezzo-alt',
    auditionLinePl: 'Po prostu chcę wrócić do czasów, kiedy wszystko było trochę ciszej.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [185, 268],
  },
  {
    key: 'fizzarolli',
    name: 'Fizzarolli',
    role: 'Gwiazda estrady · Przyjaciel Blitzø',
    color: '#63e6be',
    avatarEmoji: '🤡',
    voiceArchetype: 'Ekspresyjny, bardzo giętki, estradowy tenor komediowy',
    auditionLinePl: 'Panie i panowie, światła na mnie! Ten numer rozgrzeje cały krąg!',
    defaultVoicePreset: 'buddy',
    expectedF0Hz: [168, 268],
  },
  {
    key: 'verosika',
    name: 'Verosika Mayday',
    role: 'Gwiazda pop · Rywalka Blitzø',
    color: '#faa2c1',
    avatarEmoji: '💋',
    voiceArchetype: 'Pewny siebie, aksamitny, lekko zadziorny mezzo-sopran',
    auditionLinePl: 'Nie schlebiaj sobie, skarbie. Przyszłam tu tylko dlatego, że scena mnie potrzebuje.',
    defaultVoicePreset: 'studio_pro',
    expectedF0Hz: [190, 285],
  },
  {
    key: 'striker',
    name: 'Striker',
    role: 'Najemnik · Kowboj',
    color: '#ffa94d',
    avatarEmoji: '🐍',
    voiceArchetype: 'Niski, szorstki, powolny westernowy baryton-bas',
    auditionLinePl: 'W tym mieście nie liczy się, kto krzyczy głośniej. Liczy się, kto trafia pierwszy.',
    defaultVoicePreset: 'boss',
    expectedF0Hz: [90, 148],
  },
  {
    key: 'stella',
    name: 'Stella',
    role: 'Żona Stolasa · Arystokratka Goetia',
    color: '#f8f0fc',
    avatarEmoji: '🦢',
    voiceArchetype: 'Ostry, wyniosły, głośny sopran o chłodnej barwie',
    auditionLinePl: 'Jak śmiesz w ogóle pojawiać się w tym salonie po tym, co zrobiłeś?!',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [210, 320],
  },
  {
    key: 'asmodeus',
    name: 'Asmodeus (Ozzie)',
    role: 'Władca Kręgu Pożądania',
    color: '#a5d8ff',
    avatarEmoji: '🔥',
    voiceArchetype: 'Głęboki, rezonujący, soulowo-charyzmatyczny bas-baryton',
    auditionLinePl: 'Hej, hej — w moim klubie każdy ma mieć styl i pełne wyczucie rytmu!',
    defaultVoicePreset: 'boss',
    expectedF0Hz: [82, 138],
  },
];

export const PAWS_ROSTER: CharacterTemplate[] = [
  {
    key: 'mylo',
    name: 'Mylo Weathers',
    role: 'Uczestnik programu Clean Slate',
    color: '#e35b64',
    avatarEmoji: '🐱',
    voiceArchetype: 'Naturalny, wrażliwy, lekko niepewny młody tenor',
    auditionLinePl: 'Nie wiem, czy naprawdę dam radę zacząć od nowa… ale muszę spróbować.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [160, 245],
  },
  {
    key: 'sox',
    name: 'Sox',
    role: 'Uczestnik programu Clean Slate',
    color: '#ffa94d',
    avatarEmoji: '🧦',
    voiceArchetype: 'Żywiołowy, żartobliwy, ciepły głos z humorem',
    auditionLinePl: 'Dobra, nie panikuj! Jeśli coś pójdzie źle, zawsze mamy plan B — chyba!',
    defaultVoicePreset: 'buddy',
    expectedF0Hz: [152, 238],
  },
  {
    key: 'ivy',
    name: 'Ivy Evergreen',
    role: 'Uczestniczka programu Clean Slate',
    color: '#63e6be',
    avatarEmoji: '🌿',
    voiceArchetype: 'Jasny, życzliwy, łagodny sopran / mezzo',
    auditionLinePl: 'Spokojnie, trzymaj się blisko. Razem znajdziemy wyjście z tego miejsca.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [210, 305],
  },
  {
    key: 'malachi',
    name: 'Malachi (Mal)',
    role: 'Jeden z pierwszych · Szuka Shiloh',
    color: '#74c0fc',
    avatarEmoji: '🐾',
    voiceArchetype: 'Zdeterminowany, spokojny, lekko zszarzały baryton-tenor',
    auditionLinePl: 'Nie wyjdę stąd, dopóki nie dowiem się, co naprawdę stało się z Shiloh.',
    defaultVoicePreset: 'studio_pro',
    expectedF0Hz: [130, 198],
  },
  {
    key: 'shiloh',
    name: 'Shiloh',
    role: 'Zaginiony przyjaciel Malachiego',
    color: '#d0bfff',
    avatarEmoji: '✨',
    voiceArchetype: 'Łagodny, delikatny, młodzieńczy mezzo / tenor',
    auditionLinePl: 'Obiecałeś, że jak zrobi się ciemno, to jeszcze do siebie wrócimy.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [178, 265],
  },
  {
    key: 'sonya',
    name: 'Sonya',
    role: 'Postać w placówce',
    color: '#faa2c1',
    avatarEmoji: '🎀',
    voiceArchetype: 'Ciepły, skupiony, wyrazisty mezzo-sopran',
    auditionLinePl: 'Uważaj na to, co mówisz na korytarzu. Ściany mają tu naprawdę długie uszy.',
    defaultVoicePreset: 'clean',
    expectedF0Hz: [195, 285],
  },
  {
    key: 'rico',
    name: 'Rico',
    role: 'Antagonista · Prawa ręka Mr. Howla',
    color: '#ff6b6b',
    avatarEmoji: '🦝',
    voiceArchetype: 'Cwaniacki, lekko chropowaty, ostry baryton z pazurem',
    auditionLinePl: 'Nie kombinuj. W tym budynku zasady są proste — i ja je kontroluję.',
    defaultVoicePreset: 'radio',
    expectedF0Hz: [122, 192],
  },
  {
    key: 'mr-howl',
    name: 'Pan Howl (Mr. Howl)',
    role: 'Nadzorca programu Clean Slate',
    color: '#d8c0c3',
    avatarEmoji: '👁️',
    voiceArchetype: 'Chłodny, autorytatywny, ciężki bas o spokojnej dykcji',
    auditionLinePl: 'Witajcie w programie Clean Slate. Wszystko, co było wcześniej… przestaje mieć znaczenie.',
    defaultVoicePreset: 'boss',
    expectedF0Hz: [82, 136],
  },
];

export function getCastingRosterForSeries(seriesId: string | null | undefined): CharacterTemplate[] {
  return seriesId === 'helluva-boss' ? HELLUVA_ROSTER : PAWS_ROSTER;
}

export const GENERAL_AUDITION_LINES_PL = [
  'Nie wierzę własnym oczom — to miejsce naprawdę ma duszę, tylko jeszcze trochę chaosu!',
  'Posłuchaj mnie spokojnie. Wszystko się ułoży, jeśli nie zrobimy dzisiaj kolejnego błędu.',
  'Ha! Myślisz, że mnie tym zatrzymasz? Dopiero zaczynam drugi akt!',
  'Czy ktoś mógłby mi łaskawie wyjaśnić, co tu się właśnie wydarzyło?',
];

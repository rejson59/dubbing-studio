export interface CharacterTemplate {
  key: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  avatarUrl?: string;
  voiceArchetype: string;
  auditionLinePl: string;
  expectedF0Hz: [number, number]; // Rough guess, used only to name speakers found by Auto-Dub
}

export const CASTING_SERIES_OPTIONS = [
  { id: 'paws-of-purity', label: 'Łapy Oczyszczenia (Paws of Purity)' },
  { id: 'calling-all-villains', label: 'Wzywam wszystkich złoczyńców (Calling All Villains)' },
] as const;

export const PAWS_ROSTER: CharacterTemplate[] = [
  {
    key: 'mylo',
    name: 'Mylo Weathers',
    role: 'Uczestnik programu Clean Slate',
    color: '#e35b64',
    avatarEmoji: '🐱',
    voiceArchetype: 'Naturalny, wrażliwy, lekko niepewny młody tenor',
    auditionLinePl: 'Nie wiem, czy naprawdę dam radę zacząć od nowa… ale muszę spróbować.',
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
    expectedF0Hz: [82, 136],
  },
];

export const CAV_ROSTER: CharacterTemplate[] = [
  {
    key: 'puzzles',
    name: 'Mr. Puzzles',
    role: 'Batch Z · szuka, kim ma być',
    color: '#fb7185',
    avatarEmoji: '📺',
    voiceArchetype: 'Teatralny, nerwowy showman, średni tenor',
    auditionLinePl: 'To showtime! Kim ja właściwie jestem — złoczyńcą, czy kimś więcej?',
    expectedF0Hz: [160, 240],
  },
  {
    key: 'wpnz',
    name: 'Mr. WPNZ',
    role: 'Batch Z · prawa ręka Puzzlesa',
    color: '#94a3b8',
    avatarEmoji: '🔫',
    voiceArchetype: 'Chrypliwy, twardy baryton',
    auditionLinePl: 'Spokojnie. Ja Cię wyciągnę, nawet jeśli cały wszechświat się sypie.',
    expectedF0Hz: [95, 155],
  },
  {
    key: 'pink-thing',
    name: 'The Pink Thing',
    role: 'Batch Z',
    color: '#f9a8d4',
    avatarEmoji: '🩷',
    voiceArchetype: 'Jasny, żywiołowy, trochę obłąkany sopran',
    auditionLinePl: 'O, nowa zabawka! Powiedz, co jest Twoim dealem?',
    expectedF0Hz: [210, 320],
  },
  {
    key: 'lord-general',
    name: 'Lord General',
    role: 'Batch Z',
    color: '#86efac',
    avatarEmoji: '🪖',
    voiceArchetype: 'Sztywny, honorowy baryton z pęknięciem',
    auditionLinePl: 'Rozkaz jest rozkazem. Nie znaczy to, że muszę go lubić.',
    expectedF0Hz: [110, 170],
  },
  {
    key: 'lady-killer',
    name: 'Lady Killer',
    role: 'Batch Z',
    color: '#fda4af',
    avatarEmoji: '🗡️',
    voiceArchetype: 'Cichy, ostry alt',
    auditionLinePl: 'Nie pytaj, skąd przychodzę. Pytaj, czy zdążysz uciec.',
    expectedF0Hz: [175, 260],
  },
  {
    key: 'big-bad',
    name: 'The Big Bad',
    role: 'Gospodarz turnieju · szuka następcy',
    color: '#e7e5e4',
    avatarEmoji: '💀',
    voiceArchetype: 'Stary, teatralny bas',
    auditionLinePl: 'Złoczyńcy wszechświata! Możecie zająć moje miejsce. Jeśli przeżyjecie.',
    expectedF0Hz: [70, 120],
  },
];

export function getCastingRosterForSeries(seriesId: string | null | undefined): CharacterTemplate[] {
  if (seriesId === 'calling-all-villains') return CAV_ROSTER;
  return !seriesId || seriesId === 'paws-of-purity' ? PAWS_ROSTER : [];
}

export const GENERAL_AUDITION_LINES_PL = [
  'Nie wierzę własnym oczom — to miejsce naprawdę ma duszę, tylko jeszcze trochę chaosu!',
  'Posłuchaj mnie spokojnie. Wszystko się ułoży, jeśli nie zrobimy dzisiaj kolejnego błędu.',
  'Ha! Myślisz, że mnie tym zatrzymasz? Dopiero zaczynam drugi akt!',
  'Czy ktoś mógłby mi łaskawie wyjaśnić, co tu się właśnie wydarzyło?',
];

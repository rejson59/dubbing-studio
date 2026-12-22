const CUSTOM_AVATAR_STORAGE_KEY = 'haraka_character_avatars_v1';

const NAME_TO_KEY_ALIASES: Record<string, string> = {
  'charlie morningstar': 'charlie',
  'charlie': 'charlie',
  'vaggie': 'vaggie',
  'angel dust': 'angel-dust',
  'angel': 'angel-dust',
  'alastor': 'alastor',
  'husk': 'husk',
  'niffty': 'niffty',
  'sir pentious': 'sir-pentious',
  'cherri bomb': 'cherri-bomb',
  'lucifer morningstar': 'lucifer',
  'lucifer': 'lucifer',
  'vox': 'vox',
  'velvette': 'velvette',
  'valentino': 'valentino',
  'adam': 'adam',
  'lute': 'lute',
  'carmilla carmine': 'carmilla',
  'carmilla': 'carmilla',
  'rosie': 'rosie',
  'blitzø': 'blitzo',
  'blitzo': 'blitzo',
  'blitz': 'blitzo',
  'moxxie': 'moxxie',
  'millie': 'millie',
  'loona': 'loona',
  'stolas': 'stolas',
  'octavia': 'octavia',
  'fizzarolli': 'fizzarolli',
  'fizz': 'fizzarolli',
  'verosika mayday': 'verosika',
  'verosika': 'verosika',
  'striker': 'striker',
  'stella': 'stella',
  'asmodeus (ozzie)': 'asmodeus',
  'asmodeus': 'asmodeus',
  'ozzie': 'asmodeus',
  'mylo weathers': 'mylo',
  'mylo': 'mylo',
  'sox': 'sox',
  'ivy evergreen': 'ivy',
  'ivy': 'ivy',
  'malachi (mal)': 'malachi',
  'malachi': 'malachi',
  'shiloh moore': 'shiloh',
  'shiloh': 'shiloh',
  'sonya': 'sonya',
  'rico': 'rico',
  'mr. howl': 'mr-howl',
  'mr howl': 'mr-howl',
};

export function inferCharacterKey(nameOrKey: string | null | undefined): string {
  if (!nameOrKey) return '';
  const cleaned = nameOrKey.trim().toLowerCase();
  if (NAME_TO_KEY_ALIASES[cleaned]) return NAME_TO_KEY_ALIASES[cleaned];
  const slug = cleaned
    .replace(/ø/g, 'o')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return NAME_TO_KEY_ALIASES[slug] ?? slug;
}

/**
 * Official character portrait thumbnails sourced from Paws of Purity Wiki &
 * The Dubbing Database (Fandom). Loaded remotely with `referrerPolicy="no-referrer"`
 * and graceful fallback to Haraka Noir monograms if offline/blocked.
 */
const PAWS_WIKI_PORTRAITS: Record<string, string> = {
  mylo: 'https://static.wikia.nocookie.net/paws-of-purity/images/d/da/Mylo_cropped.png/revision/latest/scale-to-width-down/512?cb=20261018183249',
  sox: 'https://static.wikia.nocookie.net/international-entertainment-project/images/3/3a/Sox_%28Paws_of_Purity%29.jpg/revision/latest/scale-to-width-down/512?cb=20261109214640',
  ivy: 'https://static.wikia.nocookie.net/paws-of-purity/images/4/4d/Ivy_trailer-cropped.png/revision/latest/scale-to-width-down/512?cb=20260903002328',
  malachi: 'https://static.wikia.nocookie.net/international-entertainment-project/images/d/db/Malachi_%28Paws_of_Purity%29.jpg/revision/latest/scale-to-width-down/512?cb=20261109214733',
  shiloh: 'https://static.wikia.nocookie.net/paws-of-purity/images/5/5d/Shiloh_Pilot.png/revision/latest/scale-to-width-down/512?cb=20261126012035',
  sonya: 'https://static.wikia.nocookie.net/paws-of-purity/images/b/b3/Sonya_trailer.png/revision/latest/scale-to-width-down/512?cb=20261102202959',
  rico: 'https://static.wikia.nocookie.net/paws-of-purity/images/6/61/Meet-rico-cropped.png/revision/latest/scale-to-width-down/512?cb=20261117063112',
  'mr-howl': 'https://static.wikia.nocookie.net/paws-of-purity/images/2/20/Meet_mal_headphone_announcement.png/revision/latest/scale-to-width-down/512?cb=20261111114721',
};

export function getBuiltinCharacterPortraitUrl(keyOrName: string | null | undefined): string | undefined {
  const key = inferCharacterKey(keyOrName);
  if (!key) return undefined;
  return PAWS_WIKI_PORTRAITS[key];
}

export function loadCustomAvatarMap(): Record<string, string> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_AVATAR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveCustomAvatar(characterKey: string, dataUrl: string): Record<string, string> {
  const key = inferCharacterKey(characterKey);
  const next = { ...loadCustomAvatarMap(), [key]: dataUrl };
  try {
    window.localStorage.setItem(CUSTOM_AVATAR_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues cleanly
  }
  return next;
}

export function removeCustomAvatar(characterKey: string): Record<string, string> {
  const key = inferCharacterKey(characterKey);
  const next = { ...loadCustomAvatarMap() };
  delete next[key];
  try {
    window.localStorage.setItem(CUSTOM_AVATAR_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function isValidAvatarUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const s = raw.trim();
  if (!s) return false;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s) && s.length < 180_000) {
    return true;
  }
  try {
    const u = new URL(s);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildCloudAvatarMap(
  castBindings: Record<string, Record<string, { avatarUrl?: string }>> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!castBindings) return out;
  for (const seriesMap of Object.values(castBindings)) {
    for (const [charKey, binding] of Object.entries(seriesMap)) {
      if (binding?.avatarUrl && isValidAvatarUrl(binding.avatarUrl)) {
        out[inferCharacterKey(charKey)] = binding.avatarUrl;
      }
    }
  }
  return out;
}

export function resolveCharacterAvatarUrl(
  characterKeyOrName: string | null | undefined,
  explicitUrl?: string,
  customMap?: Record<string, string>,
): string | undefined {
  const key = inferCharacterKey(characterKeyOrName);
  if (key) {
    const map = customMap ?? loadCustomAvatarMap();
    if (map[key]) return map[key];
  }
  if (explicitUrl) return explicitUrl;
  return getBuiltinCharacterPortraitUrl(key);
}

export async function compressAvatarFileToDataUrl(file: File, size = 192): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Brak kontekstu Canvas 2D do skalowania obrazu.');
  const ratio = Math.max(size / bitmap.width, size / bitmap.height);
  const drawW = bitmap.width * ratio;
  const drawH = bitmap.height * ratio;
  const dx = (size - drawW) / 2;
  const dy = (size - drawH) / 2;
  ctx.drawImage(bitmap, dx, dy, drawW, drawH);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.84);
}

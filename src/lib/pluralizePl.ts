/**
 * Poprawna odmiana polskich rzeczowników po liczbie (inspirowane ODLOTek Studio).
 */

export interface PluralForms {
  one: string;
  few: string;
  many: string;
}

export function pluralizePl(count: number, forms: PluralForms): string {
  const n = Math.abs(Math.trunc(Number.isFinite(count) ? count : 0));
  const lastTwo = n % 100;
  if (lastTwo >= 12 && lastTwo <= 14) return forms.many;
  const last = n % 10;
  if (last === 1) return forms.one;
  if (last >= 2 && last <= 4) return forms.few;
  return forms.many;
}

export const PLURAL = {
  kwestia: { one: 'kwestia', few: 'kwestie', many: 'kwestii' },
  nagranie: { one: 'nagranie', few: 'nagrania', many: 'nagrań' },
  dubel: { one: 'dubel', few: 'duble', many: 'dubli' },
  postac: { one: 'postać', few: 'postacie', many: 'postaci' },
  efekt: { one: 'efekt', few: 'efekty', many: 'efektów' },
  projekt: { one: 'projekt', few: 'projekty', many: 'projektów' },
  proba: { one: 'próba', few: 'próby', many: 'prób' },
  uwaga: { one: 'uwaga', few: 'uwagi', many: 'uwag' },
  znacznik: { one: 'znacznik', few: 'znaczniki', many: 'znaczników' },
  migawka: { one: 'migawka', few: 'migawki', many: 'migawek' },
} as const;

export function withCountPl(count: number, forms: PluralForms): string {
  return `${count}\u00a0${pluralizePl(count, forms)}`;
}

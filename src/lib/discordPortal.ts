/** Discord hits this Vercel route; it answers PING and forwards the rest to Supabase. */
export const DISCORD_INTERACTIONS_URL = 'https://harakastudio.vercel.app/api/discord-interactions';

/** Public application id from Discord Developer Portal (Haraka Bot). */
export const DISCORD_APP_ID_KNOWN = '1586057651446349976';

/**
 * Bot permissions: view, send, embed, files, history, reactions, external emoji,
 * manage roles, use app commands.
 */
export const DISCORD_BOT_PERMISSIONS = 2416299072;

export const DISCORD_PORTAL_NAME = 'Haraka Bot';

/** Discord Developer Portal → Informacje ogólne → Opis (max 400). */
export const DISCORD_PORTAL_DESCRIPTION =
  'Oficjalny bot Haraka Studio. Wita nową osobę, prowadzi na kanał weryfikacji i po kliknięciu „Zweryfikuj” daje rolę ✅ — od tego momentu widać czaty ekipy.';

export const DISCORD_PORTAL_TAGS = ['dubbing', 'studio', 'polski', 'weryfikacja', 'fandub'] as const;

/** Discord rejects ToS/privacy URLs that 404 or look like placeholders — leave empty. */
export const DISCORD_TERMS_URL = '';
export const DISCORD_PRIVACY_URL = '';

export interface DiscordPortalField {
  id: string;
  label: string;
  value: string;
  hint: string;
  copyable: boolean;
}

/** Exact labels from the Polish Discord Developer Portal form. */
export function getDiscordPortalFields(): DiscordPortalField[] {
  return [
    {
      id: 'name',
      label: 'Nazwa',
      value: DISCORD_PORTAL_NAME,
      hint: 'Zamiast „Haraka Bort”.',
      copyable: true,
    },
    {
      id: 'description',
      label: 'Opis',
      value: DISCORD_PORTAL_DESCRIPTION,
      hint: 'Maksymalnie 400 znaków. Wklej w całości.',
      copyable: true,
    },
    {
      id: 'tags',
      label: 'Tagi',
      value: DISCORD_PORTAL_TAGS.join(', '),
      hint: 'Dodaj te 5 tagów, po jednym.',
      copyable: true,
    },
    {
      id: 'interactions',
      label: 'Końcowy adres URL interakcji',
      value: DISCORD_INTERACTIONS_URL,
      hint: 'Wklej dokładnie ten adres i kliknij Zapisz zmiany. Discord wyśle PING — serwer musi odpowiedzieć od razu {type:1}. Warunki i politykę zostaw puste.',
      copyable: true,
    },
    {
      id: 'linked-roles',
      label: 'Adres URL weryfikacji połączonych ról',
      value: '',
      hint: 'Zostaw puste. To NIE jest przycisk Zweryfikuj — to coś innego (Xbox/Steam).',
      copyable: false,
    },
    {
      id: 'terms',
      label: 'Adres URL Warunków korzystania z usługi',
      value: DISCORD_TERMS_URL,
      hint: 'Zostaw puste. Discord odrzuca ten adres, dopóki strona nie jest na żywo.',
      copyable: false,
    },
    {
      id: 'privacy',
      label: 'Adres URL Polityki prywatności',
      value: DISCORD_PRIVACY_URL,
      hint: 'Zostaw puste — tak samo jak regulamin.',
      copyable: false,
    },
    {
      id: 'age',
      label: 'Status ograniczenia wiekowego',
      value: 'Bez ograniczenia wiekowego',
      hint: 'Nic nie zaznaczaj w oznaczeniach poniżej.',
      copyable: false,
    },
  ];
}

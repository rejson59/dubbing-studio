import type { DubbingProject } from '../types/dubbing.ts';
import { DISCORD_APP_ID_KNOWN, DISCORD_BOT_PERMISSIONS } from './discordPortal.ts';
import { buildProjectDiscordSummary } from './discordSummary.ts';
import { PAWS_WARMUP_SHORTS } from './pawsOfPurityTrailerProject.ts';

export const HARAKA_STUDIO_PUBLIC_URL = 'https://harakastudio.vercel.app';
export const HARAKA_DISCORD_INVITE_URL = 'https://discord.gg/qXUQcr44EN';
export const DISCORD_DEVELOPER_APPS_URL = 'https://discord.com/developers/applications';
const DISCORD_APP_ID_STORAGE_KEY = 'haraka_discord_app_id_v1';

export function isDiscordApplicationId(raw: string): boolean {
  return /^\d{17,20}$/.test(raw.trim());
}

export function discordBotInviteUrl(appId: string): string {
  if (!isDiscordApplicationId(appId)) return '';
  return `https://discord.com/oauth2/authorize?client_id=${appId.trim()}&permissions=${DISCORD_BOT_PERMISSIONS}&integration_type=0&scope=bot%20applications.commands`;
}

export function loadDiscordApplicationId(): string {
  try {
    return localStorage.getItem(DISCORD_APP_ID_STORAGE_KEY) ?? DISCORD_APP_ID_KNOWN;
  } catch {
    return '';
  }
}

export function saveDiscordApplicationId(id: string): void {
  try {
    const clean = id.trim();
    if (!clean) localStorage.removeItem(DISCORD_APP_ID_STORAGE_KEY);
    else localStorage.setItem(DISCORD_APP_ID_STORAGE_KEY, clean);
  } catch {
    /* ignore */
  }
}
const DISCORD_WEBHOOK_STORAGE_KEY = 'haraka_discord_webhook_url_v1';

export interface DiscordSlashCommandDef {
  name: string;
  description: string;
  options?: Array<{
    name: string;
    description: string;
    type: 3; // STRING
    required?: boolean;
    choices?: Array<{ name: string; value: string }>;
  }>;
  usage: string;
}

/** Single source of truth for Haraka Studio Discord bot slash commands (used by UI + register script). */
export const DISCORD_SLASH_COMMANDS: readonly DiscordSlashCommandDef[] = [
  {
    name: 'setup',
    description: 'Wkleja powitanie i przycisk Zweryfikuj (tylko prowadzący)',
    usage: '/setup',
  },
  {
    name: 'status',
    description: 'Postęp nagrań projektów w pokoju Haraka Studio (z Supabase)',
    options: [
      {
        name: 'projekt',
        description: 'Fragment nazwy projektu (np. Ivy, Meet Rico, Zwiastun, Pilot)',
        type: 3,
        required: false,
      },
    ],
    usage: '/status [projekt]',
  },
  {
    name: 'obsada',
    description: 'Stała obsada i przypisani aktorzy dla wybranej serii',
    options: [
      {
        name: 'seria',
        description: 'Wybierz serię',
        type: 3,
        required: false,
        choices: [
          { name: 'Łapy Oczyszczenia (Paws of Purity)', value: 'paws-of-purity' },
        ],
      },
    ],
    usage: '/obsada [seria]',
  },
  {
    name: 'rozgrzewka',
    description: 'Krótkie klipy ~1 min (Meet Ivy, Mal, Sox, Rico) do testu dubbingu',
    usage: '/rozgrzewka',
  },
  {
    name: 'casting',
    description: 'Statystyki próbek głosowych v2 (referencje postaci vs aktorzy)',
    usage: '/casting',
  },
  {
    name: 'zgloszenia',
    description: 'Liczba i podgląd nowych zgłoszeń z landing page (prywatnie)',
    usage: '/zgloszenia',
  },
  {
    name: 'link',
    description: 'Szybkie linki do Haraka Studio i testu mikrofonu',
    usage: '/link',
  },
  {
    name: 'help',
    description: 'Lista wszystkich komend bota Haraka Studio',
    usage: '/help',
  },
];

export interface DiscordWebhookPayload {
  username?: string;
  content?: string;
  embeds?: Array<{
    title?: string;
    description?: string;
    color?: number;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footer?: { text: string };
    url?: string;
  }>;
}

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+(?:\?.*)?$/;

export function isValidDiscordWebhookUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return DISCORD_WEBHOOK_RE.test(raw.trim());
}

export function loadDiscordWebhookUrl(): string {
  try {
    return localStorage.getItem(DISCORD_WEBHOOK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveDiscordWebhookUrl(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) {
      localStorage.removeItem(DISCORD_WEBHOOK_STORAGE_KEY);
    } else {
      localStorage.setItem(DISCORD_WEBHOOK_STORAGE_KEY, clean);
    }
  } catch {
    /* ignore storage errors */
  }
}

export function buildTestWebhookPayload(): DiscordWebhookPayload {
  return {
    username: 'Haraka Studio Bot',
    embeds: [
      {
        title: '✅ Połączenie z Haraka Studio działa!',
        description:
          'Ten kanał będzie otrzymywać podsumowania projektów, listy krótkich klipów testowych „Meet …” i alerty z aplikacji.',
        color: 0xe35b64,
        url: `${HARAKA_STUDIO_PUBLIC_URL}/studio`,
        fields: [
          { name: 'Studio', value: `${HARAKA_STUDIO_PUBLIC_URL}/studio`, inline: true },
          { name: 'Priorytet #1', value: 'Łapy Oczyszczenia (Paws of Purity)', inline: true },
        ],
        footer: { text: 'Haraka Studio · Webhook' },
      },
    ],
  };
}

export function buildProjectWebhookPayload(project: DubbingProject): DiscordWebhookPayload {
  const total = project.cues.length;
  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const approved = project.cues.filter((c) => c.reviewStatus === 'approved').length;
  const pctRec = total > 0 ? Math.round((recorded / total) * 100) : 0;

  return {
    username: 'Haraka Studio Bot',
    embeds: [
      {
        title: `🎙️ ${project.title}`,
        description: buildProjectDiscordSummary(project).slice(0, 3800),
        color: project.seriesId === 'paws-of-purity' ? 0x63e6be : 0xe35b64,
        url: `${HARAKA_STUDIO_PUBLIC_URL}/studio`,
        fields: [
          { name: 'Nagrane', value: total > 0 ? `${recorded}/${total} (${pctRec}%)` : '—', inline: true },
          { name: 'Zatwierdzone', value: total > 0 ? `${approved}/${total}` : '—', inline: true },
        ],
        footer: { text: 'Haraka Studio · Status projektu' },
      },
    ],
  };
}

export function buildWarmupWebhookPayload(): DiscordWebhookPayload {
  const lines = PAWS_WARMUP_SHORTS.map(
    (s) =>
      `• **${s.shortLabel}** (${s.runtimeLabel}) — ${s.castHint}${
        s.hasStarterScript ? ' · *gotowe kwestie PL/EN*' : ''
      }\n  https://youtu.be/${s.youtubeId}`,
  );
  return {
    username: 'Haraka Studio Bot',
    embeds: [
      {
        title: '🎬 Rozgrzewka przed pilotem — krótkie klipy SleepyKats (~1 min)',
        description: [
          'Zanim wejdziemy w pełnego 25-minutowego pilota *Łap Oczyszczenia*, przetestujmy dubbing i obsadę na krótkich klipach:',
          '',
          ...lines,
          '',
          `Otwórz je w Haraka Studio → **Projekty → Rozgrzewka przed pilotem**: ${HARAKA_STUDIO_PUBLIC_URL}/studio`,
        ].join('\n'),
        color: 0x63e6be,
        url: `${HARAKA_STUDIO_PUBLIC_URL}/studio`,
        footer: { text: 'Haraka Studio · SleepyKats / Paws of Purity' },
      },
    ],
  };
}

export async function sendDiscordWebhookMessage(
  webhookUrl: string,
  payload: DiscordWebhookPayload,
): Promise<void> {
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    throw new Error('Nieprawidłowy adres Discord Webhook (wymagany https://discord.com/api/webhooks/…).');
  }
  const res = await fetch(webhookUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Discord zwrócił błąd HTTP ${res.status}.`);
  }
}

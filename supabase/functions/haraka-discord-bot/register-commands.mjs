// One-shot slash command registration script for the Haraka Studio Discord bot.
// Works on any Node.js 18+ with zero extra flags or dependencies.
//
// Usage (global — up to ~1h propagation):
//   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node supabase/functions/haraka-discord-bot/register-commands.mjs
// Usage (instant on your server):
//   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... DISCORD_GUILD_ID=... node supabase/functions/haraka-discord-bot/register-commands.mjs

const COMMANDS = [
  {
    name: 'setup',
    description: 'Wkleja powitanie i przycisk Zweryfikuj (tylko prowadzący)',
    default_member_permissions: '32',
    contexts: [0],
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
  },
  {
    name: 'rozgrzewka',
    description: 'Krótkie klipy ~1 min (Meet Ivy, Mal, Sox, Rico) do testu dubbingu',
  },
  {
    name: 'casting',
    description: 'Statystyki próbek głosowych v2 (referencje postaci vs aktorzy)',
  },
  {
    name: 'zgloszenia',
    description: 'Liczba i podgląd nowych zgłoszeń z landing page (prywatnie)',
    default_member_permissions: '32', // Manage Server; the function checks it again
    contexts: [0], // servers only, no DMs
  },
  {
    name: 'link',
    description: 'Szybkie linki do Haraka Studio i testu mikrofonu',
  },
  {
    name: 'help',
    description: 'Lista wszystkich komend bota Haraka Studio',
  },
];

const appId = process.env.DISCORD_APP_ID?.trim();
const token = process.env.DISCORD_BOT_TOKEN?.trim();
const guildId = process.env.DISCORD_GUILD_ID?.trim();

if (!appId || !token) {
  console.error('Missing DISCORD_APP_ID or DISCORD_BOT_TOKEN env vars.');
  process.exit(1);
}

const url = guildId
  ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
  : `https://discord.com/api/v10/applications/${appId}/commands`;

const res = await fetch(url, {
  method: 'PUT',
  headers: {
    Authorization: `Bot ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(COMMANDS),
});

const text = await res.text();
if (!res.ok) {
  console.error(`Discord API error HTTP ${res.status}:`, text);
  process.exit(1);
}

console.log(`Registered ${COMMANDS.length} Haraka Studio slash commands (${guildId ? `guild ${guildId}` : 'global'}).`);

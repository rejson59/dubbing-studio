// Haraka Studio Discord Interactions Bot (Supabase Edge Function, zero external deps).
// Verifies Discord Ed25519 signatures via Web Crypto and reads live data for room HARUKA-STUDIO.
//
// Required secrets (Supabase -> Edge Functions -> Secrets):
//   DISCORD_PUBLIC_KEY  (Developer Portal -> General Information -> Public Key)
//   DISCORD_BOT_TOKEN   (Developer Portal -> Bot -> Token) — needed to greet + give ✅
//   DISCORD_GUILD_ID    (optional; without it /zgloszenia is refused)
// Automatically injected by Supabase:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'jsr:@supabase/supabase-js@2';

const PRIMARY_ROOM_ID = 'HARUKA-STUDIO';
const STUDIO_URL = 'https://harakastudio.vercel.app/studio';
const LANDING_URL = 'https://harakastudio.vercel.app/';
const DISCORD_INVITE = 'https://discord.gg/qXUQcr44EN';
const DISCORD_API = 'https://discord.com/api/v10';
const VERIFY_CUSTOM_ID = 'haraka_verify';
const VERIFIED_ROLE_NAME = '✅';

const WARMUP_CLIPS = [
  { label: 'Meet Ivy... (~1 min)', cast: 'Ivy Evergreen + Pan Howl', yt: 'https://youtu.be/CoR7eEG5EUg', script: true },
  { label: 'Meet Mal... (~1 min)', cast: 'Malachi (Mal)', yt: 'https://youtu.be/cB9ZIQB3QNs', script: false },
  { label: 'Meet Sox! (~1 min)', cast: 'Sox', yt: 'https://youtu.be/U6z_6Totfps', script: false },
  { label: 'Meet Rico (~1 min)', cast: 'Rico + Mylo Weathers', yt: 'https://youtu.be/RPJgTE521w0', script: true },
  { label: 'Broadcast of Nov 2nd, 2014', cast: 'Spiker NCS', yt: 'https://youtu.be/RM95fUuOVic', script: false },
  { label: 'The Interrogation', cast: 'Rico + Mylo', yt: 'https://youtu.be/P3NqwaP9l-0', script: true },
];

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error('Invalid hex string');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function verifyDiscordSignature(
  body: string,
  signatureHex: string | null,
  timestamp: string | null,
  publicKeyHex: string,
): Promise<boolean> {
  if (!signatureHex || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      hexToBytes(publicKeyHex),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const message = new TextEncoder().encode(timestamp + body);
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      hexToBytes(signatureHex),
      message,
    );
  } catch {
    return false;
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function replyEmbed(
  title: string,
  description: string,
  opts: {
    color?: number;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    ephemeral?: boolean;
    url?: string;
    components?: unknown[];
  } = {},
): Response {
  return jsonResponse({
    type: 4, // CHANNEL_MESSAGE_WITH_SOURCE
    data: {
      flags: opts.ephemeral ? 64 : 0,
      embeds: [
        {
          title,
          description: description.slice(0, 3900),
          color: opts.color ?? 0xe35b64,
          url: opts.url ?? STUDIO_URL,
          ...(opts.fields?.length ? { fields: opts.fields } : {}),
          footer: { text: 'Haraka Studio Bot' },
        },
      ],
      ...(opts.components?.length ? { components: opts.components } : {}),
    },
  });
}

function replyText(content: string, ephemeral = true): Response {
  return jsonResponse({
    type: 4,
    data: { content: content.slice(0, 1900), flags: ephemeral ? 64 : 0 },
  });
}

const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

function canManageServer(interaction: Interaction): boolean {
  try {
    const permissions = BigInt(interaction.member?.permissions ?? '0');
    return (permissions & (ADMINISTRATOR | MANAGE_GUILD)) !== 0n;
  } catch {
    return false;
  }
}

/**
 * Applications contain personal data. Being an admin is not enough on its own: anyone can add
 * a public bot to a server they own, so the server must be the team's one.
 */
function canReadApplications(interaction: Interaction): boolean {
  const teamGuildId = Deno.env.get('DISCORD_GUILD_ID')?.trim();
  if (!teamGuildId || interaction.guild_id !== teamGuildId) return false;
  return canManageServer(interaction);
}

interface Interaction {
  type?: number;
  guild_id?: string;
  channel_id?: string;
  member?: {
    permissions?: string;
    roles?: string[];
    user?: { id?: string; username?: string };
  };
  user?: { id?: string; username?: string };
  data?: { name?: string; custom_id?: string; options?: CommandOption[] };
}

interface CommandOption {
  name: string;
  value?: string | number | boolean;
}

interface DiscordChannel {
  id: string;
  name?: string;
  type?: number;
}

interface DiscordRole {
  id: string;
  name?: string;
  managed?: boolean;
}

function getStringOption(options: CommandOption[] | undefined, name: string): string {
  const found = options?.find((o) => o.name === name);
  return typeof found?.value === 'string' ? found.value.trim() : '';
}

function memberId(interaction: Interaction): string {
  return interaction.member?.user?.id || interaction.user?.id || '';
}

function memberName(interaction: Interaction): string {
  return interaction.member?.user?.username || interaction.user?.username || 'ktoś nowy';
}

function botToken(): string {
  return Deno.env.get('DISCORD_BOT_TOKEN')?.trim() || '';
}

async function discordApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = botToken();
  if (!token) throw new Error('no_token');
  const res = await fetch(`${DISCORD_API}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const msg =
      json && typeof json === 'object' && json !== null && 'message' in json
        ? String((json as { message?: string }).message)
        : `Discord HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

function channelMatches(name: string, hint: string): boolean {
  return name.toLowerCase().replace(/\|/g, ' ').includes(hint);
}

async function findGuildChannel(guildId: string, hint: string): Promise<DiscordChannel | null> {
  const channels = (await discordApi('GET', `/guilds/${guildId}/channels`)) as DiscordChannel[];
  const textChannels = (channels ?? []).filter((ch) => ch.type === 0 || ch.type === undefined);
  return textChannels.find((ch) => channelMatches(ch.name ?? '', hint)) ?? null;
}

function isVerifiedRoleName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return n === '✅' || n.startsWith('✅') || n.includes('weryfik') || n === 'verified';
}

async function resolveVerifiedRoleId(guildId: string): Promise<string> {
  const fromEnv = Deno.env.get('DISCORD_VERIFIED_ROLE_ID')?.trim();
  if (fromEnv) return fromEnv;
  const roles = (await discordApi('GET', `/guilds/${guildId}/roles`)) as DiscordRole[];
  const found = (roles ?? []).find((r) => !r.managed && isVerifiedRoleName(r.name ?? ''));
  if (found?.id) return found.id;
  const created = (await discordApi('POST', `/guilds/${guildId}/roles`, {
    name: VERIFIED_ROLE_NAME,
    mentionable: true,
    hoist: true,
    color: 0x57f287,
    permissions: '0',
  })) as DiscordRole;
  if (!created?.id) throw new Error('Nie udało się utworzyć roli ✅.');
  return created.id;
}

function verifyButtonRow() {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: 'Zweryfikuj',
          custom_id: VERIFY_CUSTOM_ID,
          emoji: { name: '✅' },
        },
      ],
    },
  ];
}

async function handleSetup(interaction: Interaction): Promise<Response> {
  if (!canManageServer(interaction)) {
    return replyText('Tę komendę może użyć tylko osoba z uprawnieniem **Zarządzanie serwerem**.');
  }
  if (!botToken()) {
    return replyText(
      'Bot nie ma jeszcze tokenu. Wejdź w Discord Developer Portal → **Bot** → **Resetuj token**, skopiuj go i daj prowadzącemu studia (sekret `DISCORD_BOT_TOKEN`).',
    );
  }
  const guildId = interaction.guild_id;
  if (!guildId) return replyText('Uruchom /setup na serwerze, nie w prywatnej wiadomości.');

  try {
    const roleId = await resolveVerifiedRoleId(guildId);
    const welcome = await findGuildChannel(guildId, 'powitania');
    if (welcome?.id) {
      await discordApi('POST', `/channels/${welcome.id}/messages`, {
        embeds: [
          {
            title: 'Witaj w Haraka Studio!',
            description: [
              `Cześć! Miło, że wpadłeś / wpadłaś.`,
              ``,
              `Żeby zobaczyć czaty ekipy, wejdź na kanał **weryfikacja** i kliknij zielony przycisk **Zweryfikuj**.`,
              `Dostaniesz rolę <@&${roleId}> i od razu wejdziesz do reszty serwera.`,
              ``,
              `Studio: ${STUDIO_URL}`,
            ].join('\n'),
            color: 0xe35b64,
            footer: { text: 'Haraka Studio · powitanie' },
          },
        ],
      });
    }

    return jsonResponse({
      type: 4,
      data: {
        embeds: [
          {
            title: 'Weryfikacja — jeden klik',
            description: [
              'Kliknij przycisk poniżej.',
              'Dostaniesz rolę **✅** i odblokujesz czaty ekipy.',
              '',
              'Jak przycisk nic nie zrobi: rola bota musi być **powyżej** roli ✅ na liście ról.',
            ].join('\n'),
            color: 0x57f287,
            footer: { text: 'Haraka Studio · weryfikacja' },
          },
        ],
        components: verifyButtonRow(),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nieznany błąd';
    if (msg === 'no_token') {
      return replyText('Brakuje sekretu DISCORD_BOT_TOKEN w Supabase.');
    }
    return replyText(`Nie udało się przygotować weryfikacji: ${msg}`);
  }
}

async function handleVerifyButton(interaction: Interaction): Promise<Response> {
  if (!botToken()) {
    return replyText('Bot nie jest jeszcze dociągnięty (brak tokenu). Napisz do prowadzącego studia.');
  }
  const guildId = interaction.guild_id;
  const userId = memberId(interaction);
  if (!guildId || !userId) return replyText('Nie widzę Cię na serwerze. Spróbuj jeszcze raz.');

  try {
    const roleId = await resolveVerifiedRoleId(guildId);
    const already = interaction.member?.roles?.includes(roleId);
    if (already) {
      return replyText('Już jesteś zweryfikowany. Witamy ponownie — czaty są otwarte.');
    }

    await discordApi('PUT', `/guilds/${guildId}/members/${userId}/roles/${roleId}`);

    const welcome = await findGuildChannel(guildId, 'powitania');
    if (welcome?.id) {
      try {
        await discordApi('POST', `/channels/${welcome.id}/messages`, {
          content: `👋 **Witamy <@${userId}> w Haraka Studio!** Miło Cię widzieć. Przejrzyj regulamin i wpadnij na czat.`,
        });
      } catch {
        /* welcome is best-effort */
      }
    }

    return replyText(
      `Gotowe, ${memberName(interaction)} — masz rolę ✅. Witamy w Haraka Studio! Czaty ekipy są już otwarte.`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nieznany błąd';
    if (/Missing Permissions|50013/i.test(msg)) {
      return replyText(
        'Bot nie może dać roli ✅. Przeciągnij rolę **Haraka Bot** powyżej roli ✅ w ustawieniach serwera (Role).',
      );
    }
    return replyText(`Nie udało się zweryfikować: ${msg}`);
  }
}

async function runGuildSetup(): Promise<Response> {
  const guildId = Deno.env.get('DISCORD_GUILD_ID')?.trim() || '1583549357679181909';
  if (!botToken()) {
    return jsonResponse({ error: 'DISCORD_BOT_TOKEN is missing' }, 503);
  }

  const guild = (await discordApi('GET', `/guilds/${guildId}`)) as { id?: string; name?: string };
  const channels = (await discordApi('GET', `/guilds/${guildId}/channels`)) as DiscordChannel[];
  const roles = (await discordApi('GET', `/guilds/${guildId}/roles`)) as DiscordRole[];
  const roleId = await resolveVerifiedRoleId(guildId);

  const textChannels = (channels ?? []).filter((ch) => ch.type === 0 || ch.type === undefined);
  let verifyCh =
    textChannels.find((ch) => channelMatches(ch.name ?? '', 'weryfik')) ??
    textChannels.find((ch) => channelMatches(ch.name ?? '', 'verify'));
  if (!verifyCh?.id) {
    verifyCh = (await discordApi('POST', `/guilds/${guildId}/channels`, {
      name: 'weryfikacja',
      type: 0,
      topic: 'Kliknij Zweryfikuj, żeby wejść do reszty serwera Haraka Studio.',
    })) as DiscordChannel;
  }

  const welcomeCh =
    textChannels.find((ch) => channelMatches(ch.name ?? '', 'powitania')) ??
    textChannels.find((ch) => channelMatches(ch.name ?? '', 'welcome'));

  await discordApi('POST', `/channels/${verifyCh.id}/messages`, {
    embeds: [
      {
        title: 'Weryfikacja — jeden klik',
        description: [
          'Cześć! Witamy w **Haraka Studio**.',
          '',
          'Kliknij zielony przycisk **Zweryfikuj**.',
          'Dostaniesz rolę **✅** i odblokujesz czaty ekipy.',
          '',
          `Studio: ${STUDIO_URL}`,
        ].join('\n'),
        color: 0x57f287,
        footer: { text: 'Haraka Studio · weryfikacja' },
      },
    ],
    components: verifyButtonRow(),
  });

  if (welcomeCh?.id) {
    try {
      await discordApi('POST', `/channels/${welcomeCh.id}/messages`, {
        embeds: [
          {
            title: 'Witaj w Haraka Studio!',
            description: [
              'Miło, że wpadłeś / wpadłaś.',
              '',
              'Żeby zobaczyć czaty ekipy, wejdź na **#weryfikacja** i kliknij **Zweryfikuj**.',
              `Dostaniesz rolę <@&${roleId}>.`,
            ].join('\n'),
            color: 0xe35b64,
            footer: { text: 'Haraka Studio · powitanie' },
          },
        ],
      });
    } catch {
      /* welcome channel is best-effort */
    }
  }

  return jsonResponse({
    ok: true,
    action: 'setup',
    guild: { id: guild.id, name: guild.name },
    verifiedRoleId: roleId,
    verifyChannel: { id: verifyCh.id, name: verifyCh.name },
    welcomeChannel: welcomeCh ? { id: welcomeCh.id, name: welcomeCh.name } : null,
    channels: textChannels.map((ch) => ({ id: ch.id, name: ch.name })),
    roles: (roles ?? [])
      .filter((r) => r.name && r.name !== '@everyone')
      .map((r) => ({ id: r.id, name: r.name, managed: r.managed })),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') {
    const setupKey = Deno.env.get('DISCORD_SETUP_KEY')?.trim();
    const asked = new URL(req.url).searchParams.get('setup');
    if (setupKey && asked === setupKey) {
      try {
        return await runGuildSetup();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return jsonResponse({ ok: false, error: msg }, 500);
      }
    }
    return jsonResponse({
      ok: true,
      service: 'haraka-discord-bot',
      room: PRIMARY_ROOM_ID,
      configured: Boolean(Deno.env.get('DISCORD_PUBLIC_KEY')),
      can_assign_roles: Boolean(botToken()),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  const publicKey = Deno.env.get('DISCORD_PUBLIC_KEY')?.trim();
  if (!publicKey) {
    return jsonResponse(
      { error: 'DISCORD_PUBLIC_KEY secret is not configured in Supabase Edge Functions.' },
      503,
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get('X-Signature-Ed25519');
  const timestamp = req.headers.get('X-Signature-Timestamp');
  const valid = await verifyDiscordSignature(rawBody, signature, timestamp, publicKey);
  if (!valid) {
    return new Response('Invalid request signature', { status: 401 });
  }

  let interaction: Interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }

  // Discord endpoint PING verification
  if (interaction.type === 1) {
    return jsonResponse({ type: 1 });
  }

  if (interaction.type === 3) {
    if (interaction.data?.custom_id === VERIFY_CUSTOM_ID) {
      return await handleVerifyButton(interaction);
    }
    return replyText('Nieznany przycisk.');
  }

  if (interaction.type !== 2) {
    return jsonResponse({ type: 4, data: { content: 'Nieobsługiwany typ interakcji.', flags: 64 } });
  }

  const cmd = interaction.data?.name ?? '';
  const options = interaction.data?.options;

  if (cmd === 'setup') {
    return await handleSetup(interaction);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  if (cmd === 'help') {
    return replyEmbed(
      '🤖 Haraka Studio Bot — Komendy',
      [
        '• `/setup` — wkleja powitanie i przycisk **Zweryfikuj** (prowadzący)',
        '• `/status [projekt]` — postęp nagrań projektów w pokoju studia',
        '• `/obsada [seria]` — stała obsada i przypisani aktorzy',
        '• `/rozgrzewka` — krótkie klipy ~1 min (*Meet Ivy, Mal, Sox, Rico*)',
        '• `/casting` — statystyki próbek głosowych v2',
        '• `/zgloszenia` — podgląd zgłoszeń ze strony (tylko zarządzający serwerem)',
        '• `/link` — szybkie linki do Haraka Studio i testu mikrofonu',
      ].join('\n'),
    );
  }

  if (cmd === 'link') {
    return replyEmbed(
      '🎙️ Linki — Haraka Studio',
      [
        `• **Studio dubbingowe:** ${STUDIO_URL}`,
        `• **Strona główna / test mikrofonu:** ${LANDING_URL}`,
        `• **Zaproszenie na Discorda:** ${DISCORD_INVITE}`,
      ].join('\n'),
      { color: 0xe35b64 },
    );
  }

  if (cmd === 'rozgrzewka') {
    const lines = WARMUP_CLIPS.map(
      (c) => `• **${c.label}** — ${c.cast}${c.script ? ' · *gotowy szkic PL/EN*' : ''}\n  ${c.yt}`,
    );
    return replyEmbed(
      '🎬 Rozgrzewka przed pilotem — SleepyKats (~1 min)',
      [
        'Testujemy dubbing i obsadę na krótkich klipach, zanim wejdziemy w pełnego 25-minutowego pilota *Łap Oczyszczenia*:',
        '',
        ...lines,
        '',
        `Otwórz w Haraka Studio → **Projekty → Rozgrzewka przed pilotem** (${STUDIO_URL})`,
      ].join('\n'),
      { color: 0x63e6be },
    );
  }

  if (cmd === 'status') {
    const filter = getStringOption(options, 'projekt').toLowerCase();
    const { data, error } = await supabase
      .from('haraka_room_projects')
      .select('name, episode_code, series_id, progress_recorded, progress_approved, progress_total, updated_at')
      .eq('room_id', PRIMARY_ROOM_ID)
      .order('updated_at', { ascending: false })
      .limit(20);

    if (error) {
      return replyEmbed('⚠️ Błąd bazy danych', error.message, { ephemeral: true });
    }

    const rows = (data ?? []).filter((r) => {
      if (!filter) return true;
      return `${r.name ?? ''} ${r.episode_code ?? ''} ${r.series_id ?? ''}`.toLowerCase().includes(filter);
    });

    if (rows.length === 0) {
      return replyEmbed(
        'Brak pasujących projektów',
        filter ? `Nie znaleziono projektu pasującego do „${filter}”.` : 'Pokój studia nie ma jeszcze żadnych projektów.',
        { ephemeral: true },
      );
    }

    const lines = rows.slice(0, 12).map((r) => {
      const total = Number(r.progress_total ?? 0);
      const rec = Number(r.progress_recorded ?? 0);
      const app = Number(r.progress_approved ?? 0);
      const pct = total > 0 ? Math.round((rec / total) * 100) : 0;
      const badge = r.episode_code ? `\`${r.episode_code}\` ` : '';
      return total > 0
        ? `• ${badge}**${r.name}** — ${rec}/${total} (**${pct}%**) · zatw. ${app}`
        : `• ${badge}**${r.name}** — szablon / bez kwestii`;
    });

    return replyEmbed(
      `📊 Status projektów (${rows.length})`,
      lines.join('\n'),
      { color: 0x63e6be },
    );
  }

  if (cmd === 'obsada') {
    const seriesId = getStringOption(options, 'seria') || 'paws-of-purity';
    const { data, error } = await supabase
      .from('haraka_room_catalog_state')
      .select('cast_bindings_json')
      .eq('room_id', PRIMARY_ROOM_ID)
      .maybeSingle();

    if (error) {
      return replyEmbed('⚠️ Błąd bazy danych', error.message, { ephemeral: true });
    }

    const allBindings = (data?.cast_bindings_json ?? {}) as Record<
      string,
      Record<string, { actorName?: string }>
    >;
    const bindings = allBindings[seriesId] ?? {};
    const entries = Object.entries(bindings)
      .map(([charKey, info]) => ({ charKey, actor: info?.actorName?.trim() }))
      .filter((x): x is { charKey: string; actor: string } => Boolean(x.actor));

    if (entries.length === 0) {
      return replyEmbed(
        `🎭 Obsada: ${seriesId}`,
        'Nie przypisano jeszcze stałych aktorów w zakładce **Casting → Auto-obsada**.',
        { color: 0xe35b64 },
      );
    }

    return replyEmbed(
      `🎭 Stała obsada: ${seriesId}`,
      entries.map((e) => `• **${e.charKey}** → ${e.actor}`).join('\n'),
      { color: seriesId === 'paws-of-purity' ? 0x63e6be : 0xe35b64 },
    );
  }

  if (cmd === 'casting') {
    const { data, error } = await supabase
      .from('haraka_voice_samples')
      .select('kind, subject_name, character_key, features_json')
      .eq('room_id', PRIMARY_ROOM_ID);

    if (error) {
      return replyEmbed('⚠️ Błąd bazy danych', error.message, { ephemeral: true });
    }

    const rows = data ?? [];
    const refs = rows.filter((r) => r.kind === 'character_ref');
    const cands = rows.filter((r) => r.kind !== 'character_ref');
    const v2Count = rows.filter(
      (r) => (r.features_json as { version?: number } | null)?.version === 2,
    ).length;

    return replyEmbed(
      '🎧 Casting & Próbki głosowe',
      [
        `• Referencje postaci: **${refs.length}**`,
        `• Próbki aktorów: **${cands.length}**`,
        `• Przeliczone silnikiem **v2**: **${v2Count}/${rows.length}**`,
        '',
        'Otwórz zakładkę **Casting** w studiu, aby użyć „Wytnij głosy z MP4” lub „Przelicz v1→v2”.',
      ].join('\n'),
      { color: 0x63e6be },
    );
  }

  if (cmd === 'zgloszenia') {
    if (!canReadApplications(interaction)) {
      return replyEmbed(
        '🔒 Brak dostępu',
        'Zgłoszenia widzą tylko osoby z uprawnieniem **Zarządzanie serwerem** na serwerze ekipy.',
        { ephemeral: true },
      );
    }
    const { data, error } = await supabase
      .from('haraka_contact_messages')
      .select('nickname, role, status, created_at')
      .order('created_at', { ascending: false })
      .limit(15);

    if (error) {
      return replyEmbed('⚠️ Błąd bazy danych', error.message, { ephemeral: true });
    }

    const rows = data ?? [];
    const fresh = rows.filter((r) => r.status === 'new').length;
    const lines = rows.slice(0, 8).map(
      (r) => `• **${r.nickname}** · ${r.role || '—'} · *${r.status}*`,
    );

    return replyEmbed(
      `📬 Zgłoszenia (nowych: ${fresh})`,
      rows.length > 0
        ? [
            ...lines,
            '',
            'Dane kontaktowe zobaczysz wyłącznie w **Skrzynce zgłoszeń** wewnątrz Haraka Studio (dla pokoju zespołu).',
          ].join('\n')
        : 'Brak zgłoszeń.',
      { ephemeral: true, color: 0xe35b64 },
    );
  }

  return replyEmbed('Nieznana komenda', 'Użyj `/help`, aby zobaczyć listę komend.', { ephemeral: true });
});

// Haraka Studio Discord Interactions Bot (Supabase Edge Function, zero external deps).
// Verifies Discord Ed25519 signatures via Web Crypto and reads live data for room HARUKA-STUDIO.
//
// Required secrets (Supabase -> Edge Functions -> Secrets):
//   DISCORD_PUBLIC_KEY  (from Discord Developer Portal -> General Information -> Public Key)
//   DISCORD_GUILD_ID    (the team's server; without it /zgloszenia is refused)
// Automatically injected by Supabase:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'jsr:@supabase/supabase-js@2';

const PRIMARY_ROOM_ID = 'HARUKA-STUDIO';
const STUDIO_URL = 'https://harakastudio.vercel.app/studio';
const LANDING_URL = 'https://harakastudio.vercel.app/';
const DISCORD_INVITE = 'https://discord.gg/qXUQcr44EN';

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
          footer: { text: 'Haraka Studio Bot · na żywo z Supabase' },
        },
      ],
    },
  });
}

const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

/**
 * Applications contain personal data. Being an admin is not enough on its own: anyone can add
 * a public bot to a server they own, so the server must be the team's one.
 */
function canReadApplications(interaction: Interaction): boolean {
  const teamGuildId = Deno.env.get('DISCORD_GUILD_ID')?.trim();
  if (!teamGuildId || interaction.guild_id !== teamGuildId) return false;
  try {
    const permissions = BigInt(interaction.member?.permissions ?? '0');
    return (permissions & (ADMINISTRATOR | MANAGE_GUILD)) !== 0n;
  } catch {
    return false;
  }
}

interface Interaction {
  type?: number;
  guild_id?: string;
  member?: { permissions?: string };
  data?: { name?: string; options?: CommandOption[] };
}

interface CommandOption {
  name: string;
  value?: string | number | boolean;
}

function getStringOption(options: CommandOption[] | undefined, name: string): string {
  const found = options?.find((o) => o.name === name);
  return typeof found?.value === 'string' ? found.value.trim() : '';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') {
    return jsonResponse({
      ok: true,
      service: 'haraka-discord-bot',
      room: PRIMARY_ROOM_ID,
      configured: Boolean(Deno.env.get('DISCORD_PUBLIC_KEY')),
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

  if (interaction.type !== 2) {
    return jsonResponse({ type: 4, data: { content: 'Nieobsługiwany typ interakcji.', flags: 64 } });
  }

  const cmd = interaction.data?.name ?? '';
  const options = interaction.data?.options;

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  if (cmd === 'help') {
    return replyEmbed(
      '🤖 Haraka Studio Bot — Komendy',
      [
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
    // Always ephemeral so contact/recruiting info is not leaked to public channels.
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

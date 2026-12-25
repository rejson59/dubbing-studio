/** Discord REST helpers for Haraka Bot (Node). Token stays in env — never commit it. */
export const DISCORD_API = 'https://discord.com/api/v10';
export const VERIFY_CUSTOM_ID = 'haraka_verify';
export const DEFAULT_GUILD_ID = '1583549357679181909';
export const STUDIO_URL = 'https://harakastudio.vercel.app/studio';

export function botToken() {
  try {
    return typeof process !== 'undefined' && process.env?.DISCORD_BOT_TOKEN
      ? String(process.env.DISCORD_BOT_TOKEN).trim()
      : '';
  } catch {
    return '';
  }
}

export function guildId() {
  try {
    const value =
      typeof process !== 'undefined' && process.env?.DISCORD_GUILD_ID
        ? String(process.env.DISCORD_GUILD_ID).trim()
        : '';
    return value || DEFAULT_GUILD_ID;
  } catch {
    return DEFAULT_GUILD_ID;
  }
}

export async function discordApi(method, path, body) {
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
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const msg =
      json && typeof json === 'object' && json !== null && 'message' in json
        ? String(json.message)
        : `Discord HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

function channelMatches(name, hint) {
  return name.toLowerCase().replace(/\|/g, ' ').includes(hint);
}

function isVerifiedRoleName(name) {
  const n = String(name).trim().toLowerCase();
  return n === '✅' || n.startsWith('✅') || n.includes('weryfik') || n === 'verified';
}

export function verifyButtonRow() {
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

export async function resolveVerifiedRoleId(id) {
  const roles = (await discordApi('GET', `/guilds/${id}/roles`)) ?? [];
  const found = roles.find((r) => !r.managed && isVerifiedRoleName(r.name ?? ''));
  if (found?.id) return found;
  try {
    const created = await discordApi('POST', `/guilds/${id}/roles`, {
      name: '✅',
      mentionable: true,
      hoist: true,
      color: 0x57f287,
      permissions: '0',
    });
    if (!created?.id) throw new Error('empty');
    return created;
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Nie mogę utworzyć roli ✅ (${why}). Dodaj rolę o nazwie ✅ i przeciągnij Haraka Bot powyżej niej.`,
    );
  }
}

function textChannelsOf(channels) {
  return (channels ?? []).filter((ch) => ch.type === 0 || ch.type === undefined);
}

function preferChannel(textChannels, hints) {
  for (const hint of hints) {
    const found = textChannels.find((ch) => channelMatches(ch.name ?? '', hint));
    if (found?.id) return found;
  }
  return null;
}

async function postToFirstWritableChannel(textChannels, payload) {
  const preferred = preferChannel(textChannels, ['weryfik', 'verify', 'ogólny', 'ogolny', 'general']);
  const ordered = [preferred, ...textChannels].filter(Boolean);
  const seen = new Set();
  let lastErr = new Error('Brak kanału tekstowego, na który bot może pisać.');
  for (const ch of ordered) {
    if (!ch?.id || seen.has(ch.id)) continue;
    seen.add(ch.id);
    try {
      await discordApi('POST', `/channels/${ch.id}/messages`, payload);
      return ch;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr;
}

export async function runGuildSetup() {
  const id = guildId();
  if (!botToken()) throw new Error('no_token');

  const guild = await discordApi('GET', `/guilds/${id}`);
  const channels = (await discordApi('GET', `/guilds/${id}/channels`)) ?? [];
  const roles = (await discordApi('GET', `/guilds/${id}/roles`)) ?? [];
  const verified = await resolveVerifiedRoleId(id);
  const textChannels = textChannelsOf(channels);

  const verifyCh = await postToFirstWritableChannel(textChannels, {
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

  const welcomeCh = preferChannel(textChannels, ['powitania', 'welcome']);
  if (welcomeCh?.id && welcomeCh.id !== verifyCh.id) {
    try {
      await discordApi('POST', `/channels/${welcomeCh.id}/messages`, {
        embeds: [
          {
            title: 'Witaj w Haraka Studio!',
            description: [
              'Miło, że wpadłeś / wpadłaś.',
              '',
              `Żeby zobaczyć czaty ekipy, wejdź na **#${verifyCh.name ?? 'weryfikacja'}** i kliknij **Zweryfikuj**.`,
              `Dostaniesz rolę <@&${verified.id}>.`,
            ].join('\n'),
            color: 0xe35b64,
            footer: { text: 'Haraka Studio · powitanie' },
          },
        ],
      });
    } catch {
      /* welcome is best-effort */
    }
  }

  return {
    ok: true,
    action: 'setup',
    guild: { id: guild.id, name: guild.name },
    verifiedRole: { id: verified.id, name: verified.name },
    verifyChannel: { id: verifyCh.id, name: verifyCh.name },
    welcomeChannel: welcomeCh ? { id: welcomeCh.id, name: welcomeCh.name } : null,
    channels: textChannels.map((ch) => ({ id: ch.id, name: ch.name })),
    roles: roles
      .filter((r) => r.name && r.name !== '@everyone')
      .map((r) => ({ id: r.id, name: r.name, managed: Boolean(r.managed) })),
  };
}

export async function assignVerifiedRole(interaction) {
  const gId = interaction.guild_id;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const username = interaction.member?.user?.username || interaction.user?.username || 'ktoś nowy';
  if (!gId || !userId) {
    return { ok: false, content: 'Nie widzę Cię na serwerze. Spróbuj jeszcze raz.' };
  }
  if (!botToken()) {
    return { ok: false, content: 'Bot nie ma jeszcze tokenu. Napisz do prowadzącego studia.' };
  }

  const verified = await resolveVerifiedRoleId(gId);
  const already = Array.isArray(interaction.member?.roles) && interaction.member.roles.includes(verified.id);
  if (already) {
    return { ok: true, content: 'Już jesteś zweryfikowany. Witamy ponownie — czaty są otwarte.' };
  }

  await discordApi('PUT', `/guilds/${gId}/members/${userId}/roles/${verified.id}`);

  try {
    const channels = (await discordApi('GET', `/guilds/${gId}/channels`)) ?? [];
    const welcome = channels.find(
      (ch) =>
        (ch.type === 0 || ch.type === undefined) &&
        (channelMatches(ch.name ?? '', 'powitania') || channelMatches(ch.name ?? '', 'welcome')),
    );
    if (welcome?.id) {
      await discordApi('POST', `/channels/${welcome.id}/messages`, {
        content: `👋 **Witamy <@${userId}> w Haraka Studio!** Miło Cię widzieć.`,
      });
    }
  } catch {
    /* welcome ping is best-effort */
  }

  return {
    ok: true,
    content: `Gotowe, ${username} — masz rolę ✅. Witamy w Haraka Studio! Czaty ekipy są już otwarte.`,
  };
}

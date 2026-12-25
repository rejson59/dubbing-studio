/** Discord REST helpers for Haraka Bot (Node). Token stays in env — never commit it. */
export const DISCORD_API = 'https://discord.com/api/v10';
export const VERIFY_CUSTOM_ID = 'haraka_verify';
export const DEFAULT_GUILD_ID = '1583549357679181909';
export const STUDIO_URL = 'https://harakastudio.vercel.app/studio';

/** Real #✅┃・weryfikacja — not the extra plain #weryfikacja created when unicode matching failed. */
export const VERIFY_CHANNEL_ID = '1585286520158556411';
export const WELCOME_CHANNEL_ID = '1585274469675569203';
export const RULES_CHANNEL_ID = '1584323248240467988';
export const GENERAL_CHANNEL_ID = '1583549359000391852';
/** Member verification. ☑️ is trusted users (#zaufani), not this. */
export const VERIFIED_ROLE_ID = '1585278254212841473';
export const TRUSTED_ROLE_ID = '1586122883497852958';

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

/** Fancy Discord names (𝒐𝒈𝒐𝒍𝒏𝒚) fold to ASCII via NFKC. */
export function foldDiscordName(name) {
  return String(name || '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

export function channelMatches(name, hint) {
  return foldDiscordName(name).includes(foldDiscordName(hint));
}

export function isVerifiedRoleName(name) {
  const raw = String(name).trim();
  if (raw === '☑️' || raw.startsWith('☑️')) return false;
  const n = foldDiscordName(raw);
  return raw === '✅' || raw.startsWith('✅') || n.includes('weryfik') || n === 'verified';
}

export function mention(channel) {
  return channel?.id ? `<#${channel.id}>` : '';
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
  const byId = roles.find((r) => r.id === VERIFIED_ROLE_ID);
  if (byId?.id) return byId;
  const exact = roles.find((r) => !r.managed && String(r.name ?? '').trim() === '✅');
  if (exact?.id) return exact;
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

export function pickVerifyChannel(textChannels) {
  const list = textChannels ?? [];
  const byId = list.find((ch) => ch.id === VERIFY_CHANNEL_ID);
  if (byId?.id) return byId;
  const matches = list.filter(
    (ch) => channelMatches(ch.name ?? '', 'weryfik') || channelMatches(ch.name ?? '', 'verify'),
  );
  const withMark = matches.find((ch) => String(ch.name ?? '').includes('✅'));
  if (withMark?.id) return withMark;
  return matches[0] ?? null;
}

export function pickWelcomeChannel(textChannels) {
  const list = textChannels ?? [];
  const byId = list.find((ch) => ch.id === WELCOME_CHANNEL_ID);
  if (byId?.id) return byId;
  return preferChannel(list, ['powitania', 'welcome']);
}

export function pickRulesChannel(textChannels) {
  const list = textChannels ?? [];
  const byId = list.find((ch) => ch.id === RULES_CHANNEL_ID);
  if (byId?.id) return byId;
  return preferChannel(list, ['regulamin', 'rules']);
}

export function pickGeneralChannel(textChannels) {
  const list = textChannels ?? [];
  const byId = list.find((ch) => ch.id === GENERAL_CHANNEL_ID);
  if (byId?.id) return byId;
  return preferChannel(list, ['ogolny', 'ogólny', 'general']);
}

export async function runGuildSetup() {
  const id = guildId();
  if (!botToken()) throw new Error('no_token');

  const guild = await discordApi('GET', `/guilds/${id}`);
  const channels = (await discordApi('GET', `/guilds/${id}/channels`)) ?? [];
  const roles = (await discordApi('GET', `/guilds/${id}/roles`)) ?? [];
  const verified = await resolveVerifiedRoleId(id);
  const textChannels = textChannelsOf(channels);
  const verifyCh = pickVerifyChannel(textChannels);
  const welcomeCh = pickWelcomeChannel(textChannels);
  const rulesCh = pickRulesChannel(textChannels);
  const generalCh = pickGeneralChannel(textChannels);

  if (!verifyCh?.id) {
    throw new Error('Nie widzę kanału weryfikacji (✅┃・weryfikacja).');
  }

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
          rulesCh?.id ? `Regulamin: <#${rulesCh.id}>` : '',
          `Studio: ${STUDIO_URL}`,
        ]
          .filter(Boolean)
          .join('\n'),
        color: 0x57f287,
        footer: { text: 'Haraka Studio · weryfikacja' },
      },
    ],
    components: verifyButtonRow(),
  });

  if (welcomeCh?.id && welcomeCh.id !== verifyCh.id) {
    try {
      await discordApi('POST', `/channels/${welcomeCh.id}/messages`, {
        embeds: [
          {
            title: 'Witaj w Haraka Studio!',
            description: [
              'Miło, że wpadłeś / wpadłaś. Tu szybko ogarniesz, gdzie co jest:',
              '',
              rulesCh?.id ? `1. <#${rulesCh.id}> — przeczytaj regulamin.` : '1. Regulamin — przeczytaj zanim klikniesz.',
              `2. <#${verifyCh.id}> — kliknij **Zweryfikuj**, dostaniesz rolę ✅.`,
              generalCh?.id
                ? `3. <#${generalCh.id}> — potem wskakujesz na czat ekipy.`
                : '3. Potem odblokują się czaty ekipy.',
              '',
              'Miłego dubbingu!',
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
    const channels = textChannelsOf((await discordApi('GET', `/guilds/${gId}/channels`)) ?? []);
    const welcome = pickWelcomeChannel(channels);
    const general = pickGeneralChannel(channels);
    if (welcome?.id) {
      const where = general?.id ? ` Czat ekipy: <#${general.id}>.` : '';
      await discordApi('POST', `/channels/${welcome.id}/messages`, {
        content: `👋 **Witamy <@${userId}> w Haraka Studio!** Miło Cię widzieć.${where}`,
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

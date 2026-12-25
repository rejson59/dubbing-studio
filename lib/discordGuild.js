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
export const BOT_USER_ID = '1586057651446349976';
export const BOT_ROLE_ID = '1586146551263268958';
export const ADMIN_ROLE_ID = '1584299033642536980';
export const ADMIN_EK_ROLE_ID = '1584299349884542976';
export const OGARNIACZ_ROLE_ID = '1585256049642831953';
export const DUBBINGER_ROLE_ID = '1584940824351866952';
export const PLAIN_VERIFY_CHANNEL_ID = '1586149371681185893';
export const STAFF_ROLE_IDS = [ADMIN_ROLE_ID, ADMIN_EK_ROLE_ID, OGARNIACZ_ROLE_ID];

export const PERM = {
  REACT: 1n << 6n,
  VIEW: 1n << 10n,
  SEND: 1n << 11n,
  EMBED: 1n << 14n,
  FILES: 1n << 15n,
  HISTORY: 1n << 16n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
};

export function bitString(...flags) {
  return String(flags.reduce((a, b) => a | b, 0n));
}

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * opts.maxRetries / opts.maxWaitMs: the verify button answers Discord within ~3s,
 * so its path must not sleep through long rate-limit waits (that is what made
 * people click again and again).
 */
export async function discordApi(method, path, body, opts = {}) {
  const token = botToken();
  if (!token) throw new Error('no_token');
  const maxRetries = opts.maxRetries ?? 8;
  const maxWaitMs = opts.maxWaitMs ?? 20000;
  let lastErr = new Error('Discord HTTP');
  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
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
    if (res.status === 429) {
      const retry =
        json && typeof json === 'object' && json !== null && 'retry_after' in json
          ? Number(json.retry_after)
          : Number(res.headers.get('retry-after'));
      const waitMs = Math.min(Math.max((Number.isFinite(retry) ? retry : 1) * 1000, 250), maxWaitMs);
      lastErr = new Error('You are being rate limited.');
      if (attempt + 1 >= maxRetries) break;
      await sleep(waitMs);
      continue;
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
  throw lastErr;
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

export function textChannelsOf(channels) {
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

const VIEW_READ = () => bitString(PERM.VIEW, PERM.HISTORY, PERM.REACT);
const TEXT_TALK = () => bitString(PERM.VIEW, PERM.SEND, PERM.EMBED, PERM.FILES, PERM.HISTORY, PERM.REACT);
const DENY_VIEW = () => bitString(PERM.VIEW, PERM.CONNECT);
const DENY_SEND = () => bitString(PERM.SEND);

export function classifyChannel(ch) {
  if (!ch) return 'other';
  if (ch.type === 4) return 'category';
  if (ch.id === PLAIN_VERIFY_CHANNEL_ID) return 'duplicate-verify';
  if (ch.id === VERIFY_CHANNEL_ID) return 'verify';
  if (ch.id === WELCOME_CHANNEL_ID) return 'welcome';
  if (ch.id === RULES_CHANNEL_ID) return 'rules';
  const n = foldDiscordName(ch.name ?? '');
  if (n === 'weryfikacja' && ch.id !== VERIFY_CHANNEL_ID) return 'duplicate-verify';
  if (n.includes('weryfik')) return 'verify';
  if (n.includes('powitania') || n.includes('welcome')) return 'welcome';
  if (n.includes('regulamin') || n === 'rules') return 'rules';
  if (n.includes('zaufan')) return 'trusted';
  if (n.includes('admin')) return 'admin';
  return 'member';
}

export function personalJoinContent(userId, { rulesCh, verifyCh } = {}) {
  const rules = rulesCh?.id ? `<#${rulesCh.id}>` : 'regulamin';
  const verify = verifyCh?.id ? `<#${verifyCh.id}>` : 'weryfikacja';
  return [
    `Cześć <@${userId}> — witamy w **Haraka Studio**!`,
    '',
    `1. Najpierw zajrzyj na ${rules}.`,
    `2. Potem wejdź na ${verify} i kliknij **Zweryfikuj** — dostaniesz rolę ✅ i odblokujesz czaty ekipy.`,
    '',
    'Do zobaczenia po drugiej stronie 👋',
  ].join('\n');
}

async function putOverwrite(channelId, roleId, allow, deny, knownRoles) {
  if (knownRoles && !knownRoles.has(roleId)) return;
  try {
    await discordApi('PUT', `/channels/${channelId}/permissions/${roleId}`, {
      type: 0,
      allow,
      deny,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Unknown (Overwrite|Role)/i.test(msg)) return;
    throw err;
  }
}

export async function lockChannelVisibility(channels, roles) {
  const everyone = guildId();
  const known = new Set((roles ?? []).map((r) => r.id).filter(Boolean));
  known.add(everyone);
  const applied = [];
  for (const ch of channels ?? []) {
    const kind = classifyChannel(ch);
    if (kind === 'duplicate-verify' || !ch?.id) continue;
    try {
      await putOverwrite(ch.id, BOT_ROLE_ID, TEXT_TALK(), '0', known);
      if (kind === 'rules' || kind === 'verify' || kind === 'welcome') {
        await putOverwrite(ch.id, everyone, VIEW_READ(), DENY_SEND(), known);
      } else if (kind === 'trusted') {
        await putOverwrite(ch.id, everyone, '0', DENY_VIEW(), known);
        await putOverwrite(ch.id, VERIFIED_ROLE_ID, '0', DENY_VIEW(), known);
        await putOverwrite(ch.id, TRUSTED_ROLE_ID, TEXT_TALK(), '0', known);
        for (const staffId of STAFF_ROLE_IDS) {
          await putOverwrite(ch.id, staffId, TEXT_TALK(), '0', known);
        }
      } else if (kind === 'admin') {
        await putOverwrite(ch.id, everyone, '0', DENY_VIEW(), known);
        await putOverwrite(ch.id, VERIFIED_ROLE_ID, '0', DENY_VIEW(), known);
        for (const staffId of STAFF_ROLE_IDS) {
          await putOverwrite(ch.id, staffId, TEXT_TALK(), '0', known);
        }
      } else {
        await putOverwrite(ch.id, everyone, '0', DENY_VIEW(), known);
        await putOverwrite(ch.id, VERIFIED_ROLE_ID, TEXT_TALK(), '0', known);
        await putOverwrite(ch.id, DUBBINGER_ROLE_ID, TEXT_TALK(), '0', known);
        for (const staffId of STAFF_ROLE_IDS) {
          await putOverwrite(ch.id, staffId, TEXT_TALK(), '0', known);
        }
      }
      applied.push({ id: ch.id, name: ch.name, kind });
    } catch (err) {
      applied.push({
        id: ch.id,
        name: ch.name,
        kind,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return applied;
}

export async function purgeBotMessages(channelId, { genericWelcomeOnly = false, allVisible = false } = {}) {
  if (!channelId) return 0;
  let deleted = 0;
  let before;
  for (let page = 0; page < 8; page += 1) {
    const q = before ? `?limit=100&before=${before}` : '?limit=100';
    const msgs = (await discordApi('GET', `/channels/${channelId}/messages${q}`)) ?? [];
    if (!Array.isArray(msgs) || msgs.length === 0) break;
    before = msgs[msgs.length - 1]?.id;
    const targets = [];
    for (const m of msgs) {
      if (allVisible) {
        targets.push(m.id);
        continue;
      }
      if (m.author?.id !== BOT_USER_ID) continue;
      if (genericWelcomeOnly) {
        const footer = m.embeds?.[0]?.footer?.text || '';
        const isGeneric = footer.includes('powitanie') || footer.includes('weryfikacja');
        const mentionsSomeone = /<@!?\d+>/.test(m.content || '');
        if (!isGeneric && mentionsSomeone) continue;
        if (!isGeneric && !footer) continue;
      }
      targets.push(m.id);
    }
    if (allVisible && targets.length >= 2) {
      try {
        await discordApi('POST', `/channels/${channelId}/messages/bulk-delete`, { messages: targets.slice(0, 100) });
        deleted += Math.min(targets.length, 100);
        if (msgs.length < 100) break;
        continue;
      } catch {
        /* fall back to one-by-one, own messages only */
      }
    }
    for (const id of targets) {
      try {
        await discordApi('DELETE', `/channels/${channelId}/messages/${id}`);
        deleted += 1;
      } catch {
        /* missing manage-messages or already gone */
      }
    }
    if (msgs.length < 100) break;
  }
  return deleted;
}

export async function deleteDuplicateVerifyChannel(channels) {
  const extras = (channels ?? []).filter((ch) => classifyChannel(ch) === 'duplicate-verify');
  const removed = [];
  for (const ch of extras) {
    try {
      await discordApi('DELETE', `/channels/${ch.id}`);
      removed.push({ id: ch.id, name: ch.name });
    } catch (err) {
      removed.push({
        id: ch.id,
        name: ch.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return removed;
}

function mentionedUserIds(messages, botId) {
  const ids = new Set();
  for (const m of messages ?? []) {
    if (m.author?.id !== botId) continue;
    for (const u of m.mentions ?? []) {
      if (u?.id) ids.add(u.id);
    }
    const re = /<@!?(\d+)>/g;
    let hit;
    const text = String(m.content || '');
    while ((hit = re.exec(text))) ids.add(hit[1]);
  }
  return ids;
}

export async function greetRecentJoins() {
  const id = guildId();
  const channels = (await discordApi('GET', `/guilds/${id}/channels`)) ?? [];
  const textChannels = textChannelsOf(channels);
  const welcomeCh = pickWelcomeChannel(textChannels);
  const rulesCh = pickRulesChannel(textChannels);
  const verifyCh = pickVerifyChannel(textChannels);
  if (!welcomeCh?.id) return { greeted: [] };

  try {
    await discordApi('PATCH', `/guilds/${id}`, {
      system_channel_id: welcomeCh.id,
      system_channel_flags: 0,
    });
  } catch {
    /* MANAGE_GUILD may be missing */
  }

  const msgs = (await discordApi('GET', `/channels/${welcomeCh.id}/messages?limit=100`)) ?? [];
  const already = mentionedUserIds(msgs, BOT_USER_ID);
  const pending = new Set();
  for (const m of msgs) {
    if (m.type === 7 && m.author?.id && m.author.id !== BOT_USER_ID) {
      const ts = Date.parse(m.timestamp || '');
      if (!ts || ts >= Date.now() - 24 * 60 * 60 * 1000) pending.add(m.author.id);
    }
  }
  try {
    const members = (await discordApi('GET', `/guilds/${id}/members?limit=1000`)) ?? [];
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const mem of members) {
      if (mem.user?.bot || !mem.user?.id) continue;
      const joined = Date.parse(mem.joined_at || '');
      if (joined && joined >= cutoff) pending.add(mem.user.id);
    }
  } catch {
    /* needs Server Members Intent */
  }

  const greeted = [];
  for (const userId of pending) {
    if (already.has(userId)) continue;
    await discordApi('POST', `/channels/${welcomeCh.id}/messages`, {
      content: personalJoinContent(userId, { rulesCh, verifyCh }),
      allowed_mentions: { parse: [], users: [userId] },
    });
    greeted.push(userId);
  }
  return { greeted, welcomeChannel: { id: welcomeCh.id, name: welcomeCh.name } };
}

/** Bot messages that carry the Zweryfikuj button (custom_id haraka_verify). */
function verifyButtonMessages(msgs) {
  return (msgs ?? []).filter(
    (m) =>
      m?.author?.id === BOT_USER_ID &&
      (m.components ?? []).some((row) => (row.components ?? []).some((c) => c.custom_id === VERIFY_CUSTOM_ID)),
  );
}

/**
 * Guild setup. Default (no force) is READ-ONLY: it only reports what it sees.
 * With force, it is idempotent: an existing verify button is kept (never purged
 * and reposted); only extra duplicate button messages are removed.
 */
export async function runGuildSetup({ force = false } = {}) {
  const id = guildId();
  if (!botToken()) throw new Error('no_token');

  const guild = await discordApi('GET', `/guilds/${id}`);
  const channels = (await discordApi('GET', `/guilds/${id}/channels`)) ?? [];
  const roles = (await discordApi('GET', `/guilds/${id}/roles`)) ?? [];
  const textChannels = textChannelsOf(channels);
  const verifyCh = pickVerifyChannel(textChannels);
  const welcomeCh = pickWelcomeChannel(textChannels);
  const rulesCh = pickRulesChannel(textChannels);
  const verifiedRoleSeen = roles.find((r) => r.id === VERIFIED_ROLE_ID) ?? null;

  if (!verifyCh?.id) {
    throw new Error('Nie widzę kanału weryfikacji (✅┃・weryfikacja).');
  }

  const verifyMsgs = (await discordApi('GET', `/channels/${verifyCh.id}/messages?limit=100`)) ?? [];
  const buttons = verifyButtonMessages(verifyMsgs);

  if (!force) {
    return {
      ok: true,
      action: 'setup-readonly',
      note: 'Nic nie zmieniono. Pełny setup tylko z parametrem force=1.',
      guild: { id: guild.id, name: guild.name },
      verifiedRole: verifiedRoleSeen ? { id: verifiedRoleSeen.id, name: verifiedRoleSeen.name } : null,
      verifyChannel: { id: verifyCh.id, name: verifyCh.name },
      welcomeChannel: welcomeCh ? { id: welcomeCh.id, name: welcomeCh.name } : null,
      verifyButtonMessages: buttons.map((m) => m.id),
    channels: textChannels.map((ch) => ({ id: ch.id, name: ch.name })),
    roles: roles
      .filter((r) => r.name && r.name !== '@everyone')
      .map((r) => ({ id: r.id, name: r.name, managed: Boolean(r.managed) })),
    };
  }

  const verified = await resolveVerifiedRoleId(id);
  const deletedDup = await deleteDuplicateVerifyChannel(channels);
  const remaining = channels.filter((ch) => !deletedDup.some((d) => d.id === ch.id && !d.error));
  const locks = await lockChannelVisibility(remaining, roles);

  // Keep the first (newest) button message; delete the rest.
  const [keep, ...extraButtons] = buttons;
  let deletedExtra = 0;
  for (const m of extraButtons) {
    try {
      await discordApi('DELETE', `/channels/${verifyCh.id}/messages/${m.id}`);
      deletedExtra += 1;
    } catch {
      /* already gone */
    }
  }

  let postedVerify = false;
  if (!keep) {
    await discordApi('POST', `/channels/${verifyCh.id}/messages`, {
      embeds: [
        {
          title: 'Weryfikacja — jeden klik',
          description: [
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
    postedVerify = true;
  }

  const joins = await greetRecentJoins();

  return {
    ok: true,
    action: 'setup',
    guild: { id: guild.id, name: guild.name },
    verifiedRole: { id: verified.id, name: verified.name },
    verifyChannel: { id: verifyCh.id, name: verifyCh.name },
    welcomeChannel: welcomeCh ? { id: welcomeCh.id, name: welcomeCh.name } : null,
    verifyButton: { kept: keep?.id ?? null, posted: postedVerify, deletedExtra },
    deletedChannels: deletedDup,
    locks,
    greeted: joins.greeted,
    channels: textChannels.map((ch) => ({ id: ch.id, name: ch.name })),
    roles: roles
      .filter((r) => r.name && r.name !== '@everyone')
      .map((r) => ({ id: r.id, name: r.name, managed: Boolean(r.managed) })),
  };
}

/** Fast path for the verify button: only the role grant blocks the reply. */
const INTERACTION_API = { maxRetries: 2, maxWaitMs: 1500 };

/** True when the welcome ping for this member was already posted recently (double clicks). */
async function welcomeAlreadyPosted(channelId, userId) {
  const msgs = (await discordApi('GET', `/channels/${channelId}/messages?limit=50`, undefined, INTERACTION_API)) ?? [];
  const cutoff = Date.now() - 15 * 60 * 1000;
  return msgs.some(
    (m) =>
      m?.author?.id === BOT_USER_ID &&
      String(m.content ?? '').includes(`<@${userId}>`) &&
      String(m.content ?? '').includes('Witamy') &&
      Date.parse(m.timestamp ?? '') >= cutoff,
  );
}

/** Welcome ping after verify. Runs in the background so the button reply is not delayed. */
export async function announceVerified(gId, userId) {
  try {
    const channels = textChannelsOf((await discordApi('GET', `/guilds/${gId}/channels`)) ?? []);
    const welcome = pickWelcomeChannel(channels);
    const general = pickGeneralChannel(channels);
    if (!welcome?.id) return { posted: false, reason: 'no-welcome-channel' };
    if (await welcomeAlreadyPosted(welcome.id, userId)) return { posted: false, reason: 'duplicate' };
    const where = general?.id ? ` Czat ekipy: <#${general.id}>.` : '';
    await discordApi('POST', `/channels/${welcome.id}/messages`, {
      content: `👋 **Witamy <@${userId}> w Haraka Studio!** Miło Cię widzieć.${where}`,
    });
    return { posted: true };
  } catch (err) {
    return { posted: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Verify button. Grants ✅ with one fast PUT and returns the ephemeral reply.
 * The public welcome ping is handed to `background` (waitUntil on Vercel) so the
 * reply goes out inside Discord's 3s window.
 */
export async function assignVerifiedRole(interaction, background = (p) => p.catch(() => {})) {
  const gId = interaction.guild_id;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const username = interaction.member?.user?.username || interaction.user?.username || 'ktoś nowy';
  if (!gId || !userId) {
    return { ok: false, content: 'Nie widzę Cię na serwerze. Spróbuj jeszcze raz.' };
  }
  if (!botToken()) {
    return { ok: false, content: 'Bot nie ma jeszcze tokenu. Napisz do prowadzącego studia.' };
  }

  const alreadyRoles = Array.isArray(interaction.member?.roles) ? interaction.member.roles : [];
  if (alreadyRoles.includes(VERIFIED_ROLE_ID)) {
    return { ok: true, content: 'Już jesteś zweryfikowany. Witamy ponownie — czaty są otwarte.' };
  }

  try {
    await discordApi('PUT', `/guilds/${gId}/members/${userId}/roles/${VERIFIED_ROLE_ID}`, undefined, INTERACTION_API);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/Unknown Role/i.test(msg)) throw err;
    const verified = await resolveVerifiedRoleId(gId);
    await discordApi('PUT', `/guilds/${gId}/members/${userId}/roles/${verified.id}`, undefined, INTERACTION_API);
  }

  background(announceVerified(gId, userId));

  return {
    ok: true,
    content: `Gotowe, ${username} — masz rolę ✅. Witamy w Haraka Studio! Czaty ekipy są już otwarte.`,
  };
}

/** All messages the bot wrote in one channel (paged, newest first). */
export async function listBotMessages(channelId) {
  const out = [];
  let before;
  for (let page = 0; page < 30; page += 1) {
    const q = before ? `?limit=100&before=${before}` : '?limit=100';
    const msgs = (await discordApi('GET', `/channels/${channelId}/messages${q}`)) ?? [];
    if (!Array.isArray(msgs) || msgs.length === 0) break;
    before = msgs[msgs.length - 1].id;
    for (const m of msgs) {
      if (m?.author?.id === BOT_USER_ID) out.push(m);
    }
    if (msgs.length < 100) break;
  }
  return out;
}

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

/** Bulk-delete recent messages (Discord allows bulk only < 14 days); delete older ones one by one. */
export async function deleteBotMessages(channelId, msgs) {
  const cutoff = Date.now() - TWO_WEEKS_MS + 60 * 60 * 1000;
  const recent = msgs.filter((m) => Date.parse(m.timestamp || '') > cutoff).map((m) => m.id);
  const recentSet = new Set(recent);
  const older = msgs.map((m) => m.id).filter((id) => !recentSet.has(id));
  let deleted = 0;
  let failed = 0;
  for (let i = 0; i < recent.length; i += 100) {
    const chunk = recent.slice(i, i + 100);
    if (chunk.length >= 2) {
      try {
        await discordApi('POST', `/channels/${channelId}/messages/bulk-delete`, { messages: chunk });
        deleted += chunk.length;
        continue;
      } catch {
        /* fall back to one by one */
      }
    }
    for (const id of chunk) {
      try {
        await discordApi('DELETE', `/channels/${channelId}/messages/${id}`);
        deleted += 1;
      } catch {
        failed += 1;
      }
    }
  }
  for (const id of older) {
    try {
      await discordApi('DELETE', `/channels/${channelId}/messages/${id}`);
      deleted += 1;
    } catch {
      failed += 1;
    }
  }
  return { deleted, failed };
}

/** Does the bot have the Server Members intent? (needed for member list / leave detection) */
export async function probeMembersIntent() {
  try {
    const members = await discordApi('GET', `/guilds/${guildId()}/members?limit=1`);
    return { ok: true, sample: Array.isArray(members) ? members.length : 0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

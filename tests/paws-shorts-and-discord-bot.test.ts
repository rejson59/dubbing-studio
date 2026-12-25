import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SERIES_CATALOG } from '../src/lib/seriesCatalog.ts';
import { PAWS_OF_PURITY_YOUTUBE_PRESETS } from '../src/lib/youtube.ts';
import {
  PAWS_WARMUP_SHORTS,
  createPawsShortProject,
} from '../src/lib/pawsOfPurityTrailerProject.ts';
import {
  DISCORD_SLASH_COMMANDS,
  buildProjectWebhookPayload,
  buildTestWebhookPayload,
  buildWarmupWebhookPayload,
  discordBotInviteUrl,
  isDiscordApplicationId,
  isValidDiscordWebhookUrl,
} from '../src/lib/discordBot.ts';
import {
  DISCORD_APP_ID_KNOWN,
  DISCORD_BOT_PERMISSIONS,
  DISCORD_PORTAL_DESCRIPTION,
  DISCORD_PORTAL_NAME,
  DISCORD_PORTAL_TAGS,
  getDiscordPortalFields,
} from '../src/lib/discordPortal.ts';

describe('SleepyKats short warmup clips (Paws of Purity)', () => {
  it('lists Meet Ivy, Meet Mal, Meet Sox, Meet Rico and teasers in SERIES_CATALOG and YouTube presets', () => {
    const paws = SERIES_CATALOG[0];
    assert.equal(paws.id, 'paws-of-purity');
    const shortsSeason = paws.seasons.find((s) => s.seasonNumber === 99);
    assert.ok(shortsSeason, 'Expected seasonNumber 99 warmup shorts for Paws of Purity');
    assert.ok(shortsSeason!.episodes.length >= 9);

    const codes = shortsSeason!.episodes.map((e) => e.code);
    for (const req of ['MEET-IVY', 'MEET-MAL', 'MEET-SOX', 'MEET-RICO', 'BROADCAST', 'INTERROGATION']) {
      assert.ok(codes.includes(req), `Missing ${req} in Paws of Purity shorts`);
      assert.ok(
        PAWS_OF_PURITY_YOUTUBE_PRESETS.some((p) => p.episodeCode === req),
        `Missing ${req} in PAWS_OF_PURITY_YOUTUBE_PRESETS`,
      );
    }

    // All YouTube IDs are unique 11-char IDs
    const ytIds = shortsSeason!.episodes.map((e) => e.youtubeId);
    assert.equal(new Set(ytIds).size, ytIds.length);
    for (const id of ytIds) {
      assert.match(id ?? '', /^[A-Za-z0-9_-]{11}$/);
    }
  });

  it('creates lightweight muted-YT warmup projects with starter PL/EN scripts for Meet Ivy and Meet Rico', () => {
    assert.equal(PAWS_WARMUP_SHORTS.length, 4);

    const ivy = createPawsShortProject('MEET-IVY');
    assert.equal(ivy.seriesId, 'paws-of-purity');
    assert.equal(ivy.episodeCode, 'MEET-IVY');
    assert.equal(ivy.video.youtubeId, 'CoR7eEG5EUg');
    assert.equal(ivy.video.youtubeMuted, true);
    assert.ok(ivy.cues.length >= 6);
    assert.ok(ivy.cues.some((c) => c.characterId.startsWith('ivy-')));
    assert.ok(ivy.cues.some((c) => c.characterId.startsWith('mr-howl-')));

    const rico = createPawsShortProject('MEET-RICO');
    assert.equal(rico.video.youtubeId, 'RPJgTE521w0');
    assert.ok(rico.cues.length >= 10);
    assert.ok(rico.cues.some((c) => c.characterId.startsWith('rico-')));
    assert.ok(rico.cues.some((c) => c.characterId.startsWith('mylo-')));

    const mal = createPawsShortProject('MEET-MAL');
    assert.equal(mal.video.youtubeId, 'cB9ZIQB3QNs');
    assert.equal(mal.cues.length, 14);

    const sox = createPawsShortProject('MEET-SOX');
    assert.equal(sox.video.youtubeId, 'U6z_6Totfps');
    assert.ok(sox.cues.length >= 15);

    const inter = createPawsShortProject('INTERROGATION');
    assert.equal(inter.video.youtubeId, 'P3NqwaP9l-0');
    assert.equal(inter.cues.length, 0);
  });
});

describe('Haraka Studio Discord Bot helpers', () => {
  it('defines valid Discord slash commands within API limits', () => {
    assert.ok(DISCORD_SLASH_COMMANDS.length >= 7);
    const names = new Set<string>();
    for (const cmd of DISCORD_SLASH_COMMANDS) {
      assert.match(cmd.name, /^[a-z0-9_-]{1,32}$/);
      assert.ok(cmd.description.length > 0 && cmd.description.length <= 100);
      assert.equal(names.has(cmd.name), false, `Duplicate command ${cmd.name}`);
      names.add(cmd.name);
    }
  });

  it('strictly validates Discord webhook URLs and builds safe embed payloads', () => {
    assert.equal(
      isValidDiscordWebhookUrl('https://discord.com/api/webhooks/1234567890/AbCdEf_123-xyz'),
      true,
    );
    assert.equal(
      isValidDiscordWebhookUrl('https://discordapp.com/api/webhooks/999/token_abc'),
      true,
    );
    assert.equal(isValidDiscordWebhookUrl('https://evil.example.com/api/webhooks/123/abc'), false);
    assert.equal(isValidDiscordWebhookUrl('http://discord.com/api/webhooks/123/abc'), false);
    assert.equal(isValidDiscordWebhookUrl(''), false);

    const testPayload = buildTestWebhookPayload();
    assert.ok(testPayload.embeds?.[0]?.title?.includes('Haraka Studio'));

    const warmupPayload = buildWarmupWebhookPayload();
    assert.ok(warmupPayload.embeds?.[0]?.description?.includes('Meet Ivy'));
    assert.ok(warmupPayload.embeds?.[0]?.description?.includes('CoR7eEG5EUg'));
    assert.ok(warmupPayload.embeds?.[0]?.description?.includes('cB9ZIQB3QNs'));

    const ivy = createPawsShortProject('MEET-IVY');
    const projPayload = buildProjectWebhookPayload(ivy);
    assert.ok(projPayload.embeds?.[0]?.title?.includes('Meet Ivy'));
    assert.ok(projPayload.embeds?.[0]?.description?.includes('youtu.be/CoR7eEG5EUg'));
  });

  it('builds an invite link only from a real application id', () => {
    assert.equal(isDiscordApplicationId('123456789012345678'), true);
    assert.equal(isDiscordApplicationId('abc'), false);
    const url = discordBotInviteUrl('123456789012345678');
    assert.match(url, /client_id=123456789012345678/);
    assert.match(url, /applications\.commands/);
    assert.match(url, new RegExp(`permissions=${DISCORD_BOT_PERMISSIONS}`));
    assert.equal(discordBotInviteUrl('nope'), '');
  });

  it('fills the Discord Developer Portal form within Discord limits', () => {
    assert.ok(DISCORD_PORTAL_NAME.length > 0 && DISCORD_PORTAL_NAME.length <= 100);
    assert.ok(DISCORD_PORTAL_DESCRIPTION.length > 0 && DISCORD_PORTAL_DESCRIPTION.length <= 400);
    assert.equal(DISCORD_PORTAL_TAGS.length, 5);
    assert.match(DISCORD_APP_ID_KNOWN, /^\d{17,20}$/);
    const fields = getDiscordPortalFields();
    assert.ok(fields.some((f) => f.id === 'interactions' && f.value.includes('/api/discord-interactions')));
    assert.ok(fields.some((f) => f.id === 'linked-roles' && f.value === ''));
    assert.ok(fields.some((f) => f.id === 'terms' && f.value === ''));
    assert.ok(fields.some((f) => f.id === 'privacy' && f.value === ''));
    assert.ok(DISCORD_SLASH_COMMANDS.some((c) => c.name === 'setup'));
  });
});

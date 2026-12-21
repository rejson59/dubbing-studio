import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { maskApiKeyHint, selectNextPoolKey, type TeamPoolKeyInfo } from '../src/lib/teamAiPool.ts';
import {
  buildGroqSafeAudioFilename,
  normalizeGroqMimeType,
  normalizeGroqWhisperSegments,
} from '../src/lib/groqAutoDub.ts';

describe('Team AI pool fair-share round-robin', () => {
  const baseKeys: TeamPoolKeyInfo[] = [
    {
      id: 'k1',
      ownerName: 'Ala',
      provider: 'groq',
      keyHint: 'gsk_…1111',
      status: 'active',
      usageCount: 3,
      lastUsedAt: '2026-12-20T10:00:00Z',
      cooldownUntil: null,
      lastError: null,
      isMine: true,
    },
    {
      id: 'k2',
      ownerName: 'Marek',
      provider: 'gemini',
      keyHint: 'AIza…2222',
      status: 'active',
      usageCount: 2,
      lastUsedAt: '2026-12-20T10:05:00Z',
      cooldownUntil: null,
      lastError: null,
      isMine: false,
    },
    {
      id: 'k3',
      ownerName: 'Kuba',
      provider: 'groq',
      keyHint: 'gsk_…3333',
      status: 'active',
      usageCount: 2,
      lastUsedAt: '2026-12-20T09:50:00Z',
      cooldownUntil: null,
      lastError: null,
      isMine: false,
    },
  ];

  it('picks least-used then least-recently-used key evenly in turn', () => {
    const picked = selectNextPoolKey(baseKeys, 'auto', Date.parse('2026-12-20T10:10:00Z'));
    assert.equal(picked?.id, 'k3');

    const afterK3 = baseKeys.map((k) =>
      k.id === 'k3' ? { ...k, usageCount: 3, lastUsedAt: '2026-12-20T10:10:00Z' } : k
    );
    const second = selectNextPoolKey(afterK3, 'auto', Date.parse('2026-12-20T10:11:00Z'));
    assert.equal(second?.id, 'k2');
  });

  it('skips rate-limited cooldown and invalid keys, and filters by provider', () => {
    const withStates: TeamPoolKeyInfo[] = [
      { ...baseKeys[0], status: 'invalid' },
      { ...baseKeys[1], cooldownUntil: '2026-12-20T10:15:00Z', status: 'rate_limited' },
      baseKeys[2],
    ];
    const now = Date.parse('2026-12-20T10:10:00Z');
    assert.equal(selectNextPoolKey(withStates, 'auto', now)?.id, 'k3');
    assert.equal(selectNextPoolKey(withStates, 'gemini', now), null);
    assert.equal(selectNextPoolKey(withStates, 'gemini', Date.parse('2026-12-20T10:16:00Z'))?.id, 'k2');
  });

  it('masks API keys safely without exposing middle characters', () => {
    assert.equal(maskApiKeyHint('gsk_abc123def456xyz789'), 'gsk_…z789');
    assert.equal(maskApiKeyHint('short'), '••••');
  });
});

describe('Groq Whisper segment normalization', () => {
  it('maps Groq segments and Polish translations into adapted dubbing cues', () => {
    const res = normalizeGroqWhisperSegments(
      [
        { start: 0.2, end: 2.8, text: 'Wait a minute, are you sure?' },
        { start: 2.7, end: 5.5, text: 'Yeah, let us go now.' },
      ],
      ['Chwileczkę, czy jesteś pewien?', 'Tak, ruszajmy już.'],
      { sourceLang: 'en', autoTranslate: true, adaptLength: true, keepOriginalAlt: true }
    );
    assert.equal(res.sourceLang, 'en');
    assert.equal(res.cues.length, 2);
    assert.equal(res.cues[0].textAlt, 'Wait a minute, are you sure?');
    assert.ok(res.cues[0].end <= res.cues[1].start);
  });

  it('normalizes MIME types and filenames to Groq Whisper allowlist', () => {
    assert.equal(normalizeGroqMimeType('audio/mp3'), 'audio/mpeg');
    assert.equal(normalizeGroqMimeType('audio/x-wav; codecs=1'), 'audio/wav');
    assert.equal(normalizeGroqMimeType('audio/x-m4a'), 'audio/mp4');
    assert.equal(normalizeGroqMimeType('audio/aac'), 'audio/wav');

    // Transcoded video files must lose .mkv / .mov / .avi and match audio/wav payload
    assert.equal(buildGroqSafeAudioFilename('audio/wav', 'Hazbin.Hotel.S01E01.mkv'), 'Hazbin-Hotel-S01E01.wav');
    assert.equal(buildGroqSafeAudioFilename('audio/wav', 'klip z telefonu.mov'), 'klip-z-telefonu.wav');
    assert.equal(buildGroqSafeAudioFilename('audio/mp3', 'voice.mp3'), 'voice.mp3');
    assert.equal(buildGroqSafeAudioFilename('audio/x-m4a', 'sample.m4a'), 'sample.m4a');
    assert.equal(buildGroqSafeAudioFilename('audio/wav', ''), 'audio.wav');
  });
});

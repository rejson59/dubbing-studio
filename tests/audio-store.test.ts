import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { collectProjectMediaIds, formatBytes } from '../src/lib/audioStore.ts';
import type { DubbingProject } from '../src/types/dubbing.ts';

describe('audioStore pure helpers', () => {
  it('formats byte sizes cleanly across units', () => {
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2 kB');
    assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
    assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), '2.50 GB');
  });

  it('collects all media references across video, original audio, music, takes, and custom SFX', () => {
    const mockProject = {
      video: { videoId: 'vid-1', durationSec: 10 },
      originalAudio: { audioId: 'orig-1', volume: 1, muted: false, solo: false, vocalCut: false, duckUnderDub: true, duckAmountDb: 12 },
      music: { id: 'custom', customAudioId: 'bgm-1' },
      cues: [
        {
          takes: [{ audioId: 'take-1' }, { audioId: 'take-2' }],
        },
        {
          takes: [{ audioId: 'take-2' }],
        },
      ],
      sfxClips: [
        { sourceType: 'builtin', builtinId: 'whoosh' },
        { sourceType: 'custom', audioId: 'sfx-1' },
      ],
    } as unknown as DubbingProject;

    const ids = collectProjectMediaIds(mockProject);
    assert.deepEqual([...ids].sort(), ['bg-orig-1', 'bgm-1', 'orig-1', 'sfx-1', 'take-1', 'take-2', 'vid-1']);
  });
});

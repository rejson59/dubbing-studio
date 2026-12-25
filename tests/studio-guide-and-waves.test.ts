import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  boothLineClock,
  calcRemainingBoothTime,
  exportInboxToCsv,
  filterInboxMessages,
  GUIDE_TOUR_STEPS,
  recordRecentCommand,
  TOP_SHORTCUTS_CHEATSHEET,
  WHATS_NEW_GROUPS,
  type InboxMessageLike,
} from '../src/lib/studioGuide.ts';
import { searchCommands, STUDIO_COMMANDS } from '../src/lib/commandPalette.ts';
import type { DubCue } from '../src/types/dubbing.ts';

function cue(partial: Partial<DubCue> & Pick<DubCue, 'id' | 'durationSec'>): DubCue {
  return {
    characterId: 'mylo-1',
    text: 'Test kwestii',
    startSec: 0,
    pauseAfterSec: 0.2,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.02,
    fadeOutSec: 0.04,
    clipGain: 1,
    ...partial,
  };
}

describe('Studio guide & waves helpers', () => {
  it('provides non-empty interactive tour, changelog summary, and shortcut cheatsheet', () => {
    assert.equal(GUIDE_TOUR_STEPS.length, 6);
    assert.ok(WHATS_NEW_GROUPS.length >= 5);
    assert.equal(TOP_SHORTCUTS_CHEATSHEET.length, 10);
    for (const step of GUIDE_TOUR_STEPS) {
      assert.ok(step.title.length > 5);
      assert.ok(step.tips.length >= 2);
      assert.ok(step.actionLabel.length > 3);
    }
    assert.ok(searchCommands(STUDIO_COMMANDS, 'przewodnik').some((c) => c.id === 'help.guide'));
    assert.ok(searchCommands(STUDIO_COMMANDS, 'tutorial').some((c) => c.id === 'help.guide'));
  });

  it('counts down the picture window while the actor is recording', () => {
    const idle = boothLineClock(0, 2.4);
    assert.equal(idle.slotSec, 2.4);
    assert.equal(idle.remainingSec, 2.4);
    assert.equal(idle.over, false);
    const mid = boothLineClock(1.1, 2.4);
    assert.ok(Math.abs(mid.remainingSec - 1.3) < 1e-9);
    assert.equal(mid.over, false);
    const late = boothLineClock(2.6, 2.4);
    assert.equal(late.over, true);
    assert.ok(late.remainingSec < 0);
  });

  it('estimates remaining booth session time across todo and retake lines', () => {
    const cues: DubCue[] = [
      cue({ id: '1', durationSec: 3 }), // todo
      cue({
        id: '2',
        durationSec: 4,
        takes: [{ id: 't1', label: 'T1', audioId: 'a1', durationSec: 4, waveform: [], createdAt: 1, source: 'mic' }],
        activeTakeId: 't1',
        reviewStatus: 'approved',
      }), // done
      cue({
        id: '3',
        durationSec: 5,
        takes: [{ id: 't2', label: 'T2', audioId: 'a2', durationSec: 5, waveform: [], createdAt: 1, source: 'mic' }],
        activeTakeId: 't2',
        reviewStatus: 'retake',
      }), // retake
    ];
    const est = calcRemainingBoothTime(cues);
    assert.equal(est.pendingCount, 2);
    assert.equal(est.todoCount, 1);
    assert.equal(est.retakeCount, 1);
    assert.equal(est.dialogueSec, 8);
    assert.ok(est.estimatedSessionMin >= 1);

    const empty = calcRemainingBoothTime([cues[1]]);
    assert.equal(empty.pendingCount, 0);
    assert.equal(empty.estimatedSessionMin, 0);
  });

  it('filters inbox messages and exports Excel-friendly UTF-8 CSV', () => {
    const rows: InboxMessageLike[] = [
      {
        id: 'm1',
        nickname: 'Ania',
        contact: 'ania#1234',
        role: 'Dubbing / głos',
        message: 'Chcę zagrać Ivy!',
        sample_url: 'https://example.com/demo',
        status: 'new',
        created_at: '2026-12-20T12:00:00.000Z',
      },
      {
        id: 'm2',
        nickname: 'Tomek',
        contact: 'tomek@example.com',
        role: 'Montaż audio / realizacja',
        message: 'Pomogę z miksem.',
        sample_url: null,
        status: 'invited',
        created_at: '2026-12-20T13:00:00.000Z',
      },
    ];

    assert.equal(filterInboxMessages(rows, { status: 'new' }).length, 1);
    assert.equal(filterInboxMessages(rows, { role: 'Montaż audio / realizacja' })[0].nickname, 'Tomek');
    assert.equal(filterInboxMessages(rows, { query: 'ivy' })[0].nickname, 'Ania');

    const csv = exportInboxToCsv(rows);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('Data;Status;Nick;Rola;Kontakt'));
    assert.ok(csv.includes('Ania'));
    assert.ok(csv.includes('Zaproszony'));
  });

  it('tracks most recent palette commands uniquely up to limit', () => {
    let rec: string[] = [];
    rec = recordRecentCommand(rec, 'a', 3);
    rec = recordRecentCommand(rec, 'b', 3);
    rec = recordRecentCommand(rec, 'c', 3);
    rec = recordRecentCommand(rec, 'a', 3);
    rec = recordRecentCommand(rec, 'd', 3);
    assert.deepEqual(rec, ['d', 'a', 'c']);
  });
});

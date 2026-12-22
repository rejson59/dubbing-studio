import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateWavSizeBytes, slugifyPl } from '../src/lib/timecode.ts';
import {
  buildCastDiscordSummary,
  computeScriptStats,
  countWords,
  exportToCsv,
  formatQaReportText,
  formatScriptForDiscord,
  hasWhitespaceIssue,
  isLongSubtitleLine,
  normalizePolishDialogueTypography,
  splitLongCueText,
} from '../src/lib/scriptStats.ts';
import { applySafeQaFixes, runProjectQa } from '../src/lib/qa.ts';
import { buildProjectDiscordSummary } from '../src/lib/discordSummary.ts';
import { filterShortcuts, SHORTCUTS, SHORTCUT_GROUPS } from '../src/lib/shortcuts.ts';
import { searchCommands, STUDIO_COMMANDS } from '../src/lib/commandPalette.ts';
import { createPawsTrailerProject } from '../src/lib/pawsOfPurityTrailerProject.ts';
import { cloneVoicePreset } from '../src/lib/voicePresets.ts';
import type { DubCue, DubbingProject } from '../src/types/dubbing.ts';

function makeCue(partial: Partial<DubCue> & Pick<DubCue, 'id' | 'characterId' | 'text' | 'startSec'>): DubCue {
  return {
    durationSec: 3.0,
    pauseAfterSec: 0.2,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.02,
    fadeOutSec: 0.04,
    clipGain: 1,
    voiceEffects: cloneVoicePreset('clean'),
    ...partial,
  };
}

function makeSampleProject(): DubbingProject {
  const base = createPawsTrailerProject();
  const c1 = base.characters[0];
  const c2 = base.characters[1];
  c1.actorName = 'Kuba';
  return {
    ...base,
    cues: [
      makeCue({
        id: 'cue-1',
        characterId: c1.id,
        text: 'Hej ,  co  tam - sprawdzamy   mikrofon ...',
        startSec: 0,
        durationSec: 3,
        takes: [
          {
            id: 't1',
            label: 'Take 1',
            audioId: 'a1',
            durationSec: 2.5,
            waveform: [],
            createdAt: 1,
            source: 'mic',
          },
        ],
        activeTakeId: 't1',
        reviewStatus: 'approved',
      }),
      makeCue({
        id: 'cue-2',
        characterId: c2.id,
        text: 'To jest naprawdę bardzo długa kwestia dubbingowa, którą zdecydowanie warto podzielić na dwie naturalne linie napisów!',
        startSec: 3.5,
        durationSec: 4,
        emotion: 'shock',
      }),
      makeCue({
        id: 'cue-3',
        characterId: c1.id,
        text: 'Świetny pomysł!',
        startSec: 8,
        durationSec: 2,
        reviewStatus: 'retake',
      }),
    ],
  };
}

describe('Studio 30 upgrades helpers', () => {
  it('slugifies Polish titles cleanly including ł/Ł and diacritics', () => {
    assert.equal(slugifyPl('Łapy Oczyszczenia — Zwiastun (PL)'), 'lapy-oczyszczenia-zwiastun-pl');
    assert.equal(slugifyPl('   ', 'fallback'), 'fallback');
    assert.equal(slugifyPl('Żółć Gęślą Jaźń'), 'zolc-gesla-jazn');
  });

  it('estimates PCM WAV file size accurately', () => {
    // 10s * 48000 Hz * 2 ch * 2 bytes + 44 header = 1_920_044
    assert.equal(estimateWavSizeBytes(10, 48000, 2, 16), 1_920_044);
    assert.equal(estimateWavSizeBytes(0), 44);
  });

  it('cleans Polish dialogue typography safely', () => {
    assert.equal(
      normalizePolishDialogueTypography('Hej ,  co  tam - sprawdzamy   mikrofon ...'),
      'Hej, co tam — sprawdzamy mikrofon…'
    );
    assert.equal(hasWhitespaceIssue('Dobry tekst.'), false);
    assert.equal(hasWhitespaceIssue('Zły  tekst ,'), true);
    assert.equal(countWords('  Raz   dwa trzy  '), 3);
  });

  it('splits long Polish cue lines cleanly near punctuation boundaries', () => {
    assert.equal(isLongSubtitleLine('Krótkie zdanie do napisów.'), false);
    const text = 'Nie możemy tu zostać! Jeśli Rico nas znajdzie, cały plan pójdzie z dymem.';
    assert.equal(isLongSubtitleLine(text), true);
    const parts = splitLongCueText(text);
    assert.ok(parts);
    assert.equal(parts[0], 'Nie możemy tu zostać!');
    assert.equal(parts[1], 'Jeśli Rico nas znajdzie, cały plan pójdzie z dymem.');

    const veryLong =
      'To jest naprawdę bardzo długa kwestia dubbingowa, którą zdecydowanie warto podzielić na dwie naturalne linie napisów!';
    assert.equal(isLongSubtitleLine(veryLong), true);
    const longParts = splitLongCueText(veryLong);
    assert.ok(longParts && longParts[0].length > 10 && longParts[1].length > 10);
  });

  it('computes script stats, CSV export, Discord summaries, and QA report text', () => {
    const project = makeSampleProject();
    const stats = computeScriptStats(project);

    assert.equal(stats.totalCues, 3);
    assert.equal(stats.recordedCues, 1);
    assert.equal(stats.approvedCues, 1);
    assert.equal(stats.retakeCues, 1);
    assert.equal(stats.longLineCount, 1);
    assert.equal(stats.whitespaceIssueCount, 1);
    assert.equal(stats.topCharacter?.characterId, project.characters[0].id);

    const csv = exportToCsv(project);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('Postać;Aktor;Status'));
    assert.ok(csv.includes('Kuba'));
    assert.ok(csv.includes('POPRAWKA'));

    const discordScript = formatScriptForDiscord(project);
    assert.ok(discordScript.includes('Łapy Oczyszczenia — Zwiastun (PL)'));
    assert.ok(discordScript.includes('(SZOK)'));

    const castSummary = buildCastDiscordSummary(project);
    assert.ok(castSummary.includes('Haraka Studio'));
    assert.ok(castSummary.includes('Kuba'));
    assert.ok(castSummary.includes('wolna rola'));

    const projectSummary = buildProjectDiscordSummary(project);
    assert.ok(projectSummary.includes('Haraka Studio'));
    assert.ok(!projectSummary.includes('Haruka'));
  });

  it('flags TOO_LONG_LINE and WHITESPACE_ISSUE in QA and auto-fixes whitespace', () => {
    const project = makeSampleProject();
    const issues = runProjectQa(project);
    assert.ok(issues.some((i) => i.code === 'TOO_LONG_LINE' && i.cueId === 'cue-2'));
    assert.ok(issues.some((i) => i.code === 'WHITESPACE_ISSUE' && i.cueId === 'cue-1'));

    const report = formatQaReportText(project, issues);
    assert.ok(report.includes('RAPORT QA — HARAKA STUDIO'));
    assert.ok(report.includes('TOO_LONG_LINE'));

    const { project: fixed, fixedCount } = applySafeQaFixes(project, issues);
    assert.ok(fixedCount >= 1);
    assert.equal(fixed.cues.find((c) => c.id === 'cue-1')?.text, 'Hej, co tam — sprawdzamy mikrofon…');
  });

  it('supports shortcut filtering across all groups and finds new palette commands', () => {
    assert.ok(SHORTCUT_GROUPS.length >= 4);
    assert.ok(filterShortcuts(SHORTCUTS, 'migawke').some((s) => s.keys.includes('S')));
    assert.ok(filterShortcuts(SHORTCUTS, 'split').length >= 1);

    assert.ok(searchCommands(STUDIO_COMMANDS, 'zwiastun').some((c) => c.id === 'project.openTrailer'));
    assert.ok(searchCommands(STUDIO_COMMANDS, 'interpunkcja').some((c) => c.id === 'script.cleanTypography'));
    assert.ok(searchCommands(STUDIO_COMMANDS, 'inbox').some((c) => c.id === 'collab.inbox'));
  });
});

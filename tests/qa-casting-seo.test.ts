import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applySafeQaFixes, runProjectQa } from '../src/lib/qa.ts';
import { HIGH_CPS_THRESHOLD } from '../src/lib/timecode.ts';
import { isLongSubtitleLine, wrapLongLineInCue } from '../src/lib/scriptStats.ts';
import {
  compareCastingCandidates,
  exportCastingToCsv,
  filterCastingCharacters,
} from '../src/lib/castingTools.ts';
import { createPawsTrailerProject } from '../src/lib/pawsOfPurityTrailerProject.ts';
import { cloneVoicePreset } from '../src/lib/voicePresets.ts';
import type { DubCue, DubbingProject, VoiceMatchScore } from '../src/types/dubbing.ts';

function cue(partial: Partial<DubCue> & Pick<DubCue, 'id' | 'characterId' | 'text' | 'startSec' | 'durationSec'>): DubCue {
  return {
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

function makeScore(overall: number, pitchScore: number, timbreScore: number): VoiceMatchScore {
  return {
    overall,
    pitchScore,
    timbreScore,
    rangeScore: overall,
    energyScore: overall,
    suggestedFx: cloneVoicePreset('clean'),
    mode: 'sample',
    reasons: ['Zgodny rejestr głosowy', 'Podobna jasność barwy'],
    cautions: [],
  };
}

describe('QA threshold alignment & line wrapping auto-fix', () => {
  it('uses HIGH_CPS_THRESHOLD (20) consistently in runProjectQa', () => {
    const base = createPawsTrailerProject();
    const c1 = base.characters[0];

    // 20 chars in 1.0s => CPS 20.0 (OK, at threshold)
    const okProject: DubbingProject = {
      ...base,
      cues: [cue({ id: 'ok-1', characterId: c1.id, text: '12345678901234567890', startSec: 0, durationSec: 1 })],
    };
    assert.equal(
      runProjectQa(okProject).some((i) => i.code === 'FAST_CPS'),
      false
    );

    // 21 chars in 1.0s => CPS 21.0 (> 20, warn)
    const fastProject: DubbingProject = {
      ...base,
      cues: [cue({ id: 'fast-1', characterId: c1.id, text: '123456789012345678901', startSec: 0, durationSec: 1 })],
    };
    const fastIssue = runProjectQa(fastProject).find((i) => i.code === 'FAST_CPS');
    assert.ok(fastIssue);
    assert.ok(fastIssue.message.includes(`≤ ${HIGH_CPS_THRESHOLD}`));
  });

  it('wraps long subtitle lines without dropping words and clears TOO_LONG_LINE idempotently', () => {
    const base = createPawsTrailerProject();
    const c1 = base.characters[0];
    const longText =
      'To jest naprawdę bardzo długa kwestia dubbingowa, którą zdecydowanie warto podzielić na dwie naturalne linie napisów!';

    assert.equal(isLongSubtitleLine(longText), true);
    const wrapped = wrapLongLineInCue(longText);
    assert.ok(wrapped && wrapped.includes('\n'));
    assert.equal(wrapped.replace(/\n/g, ' '), longText);
    assert.equal(isLongSubtitleLine(wrapped), false);
    assert.equal(wrapLongLineInCue(wrapped), null);

    const project: DubbingProject = {
      ...base,
      cues: [cue({ id: 'l1', characterId: c1.id, text: longText, startSec: 0, durationSec: 6 })],
    };
    const issues = runProjectQa(project);
    assert.ok(issues.some((i) => i.code === 'TOO_LONG_LINE'));

    const firstPass = applySafeQaFixes(project, issues);
    assert.equal(firstPass.fixedCount, 1);
    assert.equal(
      runProjectQa(firstPass.project).some((i) => i.code === 'TOO_LONG_LINE'),
      false
    );

    const secondPass = applySafeQaFixes(firstPass.project, runProjectQa(firstPass.project));
    assert.equal(secondPass.fixedCount, 0);
  });
});

describe('Casting tools (filter, CSV export, A/B compare)', () => {
  const roster = [
    { key: 'mylo', name: 'Mylo', role: 'Główny bohater', voiceNote: 'Młody, żywy', expectedF0Hz: [140, 230] as [number, number] },
    { key: 'ivy', name: 'Ivy', role: 'Łowczyni', voiceNote: 'Chłodny alt', expectedF0Hz: [170, 260] as [number, number] },
    { key: 'rico', name: 'Rico', role: 'Antagonista', voiceNote: 'Niski bas', expectedF0Hz: [85, 145] as [number, number] },
  ];

  it('filters casting roster with diacritic-insensitive Polish search and status mode', () => {
    const assigned = new Set(['mylo']);
    assert.equal(filterCastingCharacters(roster, { query: 'lowczyni' }).length, 1);
    assert.equal(filterCastingCharacters(roster, { query: 'lowczyni' })[0].key, 'ivy');
    assert.equal(filterCastingCharacters(roster, { mode: 'assigned', assignedNamesLower: assigned }).length, 1);
    assert.equal(filterCastingCharacters(roster, { mode: 'unassigned', assignedNamesLower: assigned }).length, 2);
  });

  it('exports casting assignments as UTF-8 BOM semicolon CSV', () => {
    const csv = exportCastingToCsv(
      'Łapy Oczyszczenia',
      [{ characterKey: 'ivy', characterName: 'Ivy', collaboratorId: 'c1', collaboratorName: 'Ania', score: makeScore(91, 90, 92) }],
      roster
    );
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('Projekt;Postać;Zakres F0 (Hz);Aktor / Współpracownik;Dopasowanie (%)'));
    assert.ok(csv.includes('Łapy Oczyszczenia'));
    assert.ok(csv.includes('Ivy'));
    assert.ok(csv.includes('170-260'));
    assert.ok(csv.includes('Ania'));
  });

  it('compares two casting candidates cleanly', () => {
    const clear = compareCastingCandidates('Ania', makeScore(91, 88, 94), 'Kasia', makeScore(79, 80, 77));
    assert.equal(clear.winner, 'a');
    assert.equal(clear.overallDelta, 12);
    assert.ok(clear.summary.includes('Ania'));

    const tie = compareCastingCandidates('Ania', makeScore(85, 85, 85), 'Kasia', makeScore(84, 86, 82));
    assert.equal(tie.winner, 'tie');
  });
});

describe('SEO & static fallback assets', () => {
  it('ships robots.txt, sitemap.xml, and custom 404.html', () => {
    const robots = fs.readFileSync('public/robots.txt', 'utf8');
    const sitemap = fs.readFileSync('public/sitemap.xml', 'utf8');
    const notFound = fs.readFileSync('public/404.html', 'utf8');

    assert.ok(robots.includes('Sitemap: https://harakastudio.vercel.app/sitemap.xml'));
    assert.ok(robots.includes('Disallow: /studio'));
    assert.ok(sitemap.includes('https://harakastudio.vercel.app/'));
    assert.ok(notFound.includes('Haraka Studio'));
    assert.ok(notFound.includes('href="/studio"'));
  });
});

import type { DubbingProject, QaIssue } from '../types/dubbing';
import { calcAutoFitSpeed, computeCps, getCueEffectiveDuration, HIGH_CPS_THRESHOLD } from './timecode.ts';
import {
  hasWhitespaceIssue,
  isLongSubtitleLine,
  normalizePolishDialogueTypography,
  wrapLongLineInCue,
} from './scriptStats.ts';

export function runProjectQa(project: DubbingProject): QaIssue[] {
  const issues: QaIssue[] = [];
  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  const sorted = [...project.cues].sort((a, b) => a.startSec - b.startSec);

  if (sorted.length === 0) {
    issues.push({
      id: 'empty-project',
      severity: 'warn',
      code: 'NO_CUES',
      message: 'Projekt nie ma jeszcze żadnych kwestii. Dodaj kwestię lub zaimportuj napisy SRT/VTT.',
    });
    return issues;
  }

  let unrecorded = 0;
  let retakeCount = 0;
  let openCommentsCount = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const cue = sorted[i];
    const ch = charMap.get(cue.characterId);
    const dur = getCueEffectiveDuration(cue);
    const end = cue.startSec + dur;

    if (!cue.text.trim()) {
      issues.push({
        id: `empty-${cue.id}`,
        severity: 'error',
        code: 'EMPTY_TEXT',
        message: `Kwestia #${i + 1} (${ch?.name ?? '?'}) ma pusty tekst.`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    if (cue.takes.length === 0) unrecorded += 1;

    if (cue.reviewStatus === 'retake') {
      retakeCount += 1;
      issues.push({
        id: `retake-${cue.id}`,
        severity: 'warn',
        code: 'RETAKE_NEEDED',
        message: `Kwestia #${i + 1} (${ch?.name ?? '?'}) oznaczona do poprawki (retake).`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    const openComments = (cue.comments ?? []).filter((c) => !c.resolved).length;
    if (openComments > 0) {
      openCommentsCount += openComments;
      issues.push({
        id: `comments-${cue.id}`,
        severity: 'info',
        code: 'OPEN_COMMENTS',
        message: `Kwestia #${i + 1} (${ch?.name ?? '?'}) ma ${openComments} otwart${openComments === 1 ? 'ą uwagę' : 'e uwagi'}.`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    const cps = computeCps(cue.text, dur);
    if (cps > HIGH_CPS_THRESHOLD) {
      issues.push({
        id: `cps-${cue.id}`,
        severity: 'warn',
        code: 'FAST_CPS',
        message: `Za szybkie napisy w kwestii #${i + 1}: ${cps} zn./s (zalecane ≤ ${HIGH_CPS_THRESHOLD}).`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    if (isLongSubtitleLine(cue.text)) {
      issues.push({
        id: `long-${cue.id}`,
        severity: 'warn',
        code: 'TOO_LONG_LINE',
        message: `Kwestia #${i + 1} (${ch?.name ?? '?'}) ma ${cue.text.trim().length} znaków — rozważ podział na dwie krótsze.`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    if (hasWhitespaceIssue(cue.text)) {
      issues.push({
        id: `ws-${cue.id}`,
        severity: 'info',
        code: 'WHITESPACE_ISSUE',
        message: `Kwestia #${i + 1} (${ch?.name ?? '?'}) ma zbędne spacje lub odstęp przed znakiem interpunkcyjnym.`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    if (project.video.durationSec && end > project.video.durationSec + 0.15) {
      issues.push({
        id: `over-${cue.id}`,
        severity: 'warn',
        code: 'PAST_VIDEO',
        message: `Kwestia #${i + 1} wykracza poza długość wideo (${end.toFixed(1)}s > ${project.video.durationSec.toFixed(1)}s).`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    const activeTake = cue.takes.find((t) => t.id === cue.activeTakeId);
    if (activeTake && cue.durationSec > 0.35) {
      const ratio = dur / cue.durationSec;
      if (ratio > 1.25) {
        issues.push({
          id: `drift-${cue.id}`,
          severity: 'warn',
          code: 'LIPSYNC_DRIFT',
          message: `Rozjazd lip-sync w kwestii #${i + 1}: dubel (${dur.toFixed(1)}s) jest o ${Math.round((ratio - 1) * 100)}% dłuższy od okna (${cue.durationSec.toFixed(1)}s) — użyj Auto-Fit.`,
          cueId: cue.id,
          timeSec: cue.startSec,
        });
      }
    }

    if (activeTake?.peakDb !== undefined && activeTake.peakDb > -0.3) {
      issues.push({
        id: `clip-${cue.id}`,
        severity: 'error',
        code: 'CLIPPING',
        message: `Ryzyko przesteru (clipping ${activeTake.peakDb.toFixed(1)} dB) w kwestii #${i + 1}.`,
        cueId: cue.id,
        timeSec: cue.startSec,
      });
    }

    // Check overlap with same speaker
    for (let j = i + 1; j < sorted.length; j += 1) {
      const next = sorted[j];
      if (next.startSec >= end - 0.04) break;
      if (next.characterId === cue.characterId) {
        issues.push({
          id: `ovl-${cue.id}-${next.id}`,
          severity: 'error',
          code: 'OVERLAP_SPEAKER',
          message: `Nakładające się kwestie tej samej postaci (${ch?.name ?? '?'}) około ${next.startSec.toFixed(1)}s.`,
          cueId: next.id,
          timeSec: next.startSec,
        });
      }
    }
  }

  if (unrecorded > 0) {
    issues.push({
      id: 'missing-takes',
      severity: 'info',
      code: 'UNRECORDED',
      message: `${unrecorded} z ${sorted.length} kwestii nie ma jeszcze własnego nagrania (w podglądzie działa głos demo).`,
    });
  }

  if (retakeCount === 0 && openCommentsCount === 0 && unrecorded === 0) {
    issues.push({
      id: 'all-clean',
      severity: 'info',
      code: 'ALL_RECORDED',
      message: 'Wszystkie kwestie są nagrane i nie mają uwag do poprawy.',
    });
  }

  if (project.music.id === 'custom' && !project.music.customAudioId) {
    issues.push({
      id: 'missing-bgm',
      severity: 'warn',
      code: 'MISSING_BGM',
      message: 'Wybrano własny podkład muzyczny, ale nie wgrano pliku audio.',
    });
  }

  return issues;
}

export function applySafeQaFixes(
  project: DubbingProject,
  issues: readonly QaIssue[]
): { project: DubbingProject; fixedCount: number } {
  const driftIds = new Set<string>();
  const clippingIds = new Set<string>();
  const overlapIds = new Set<string>();
  const wsIds = new Set<string>();
  const longIds = new Set<string>();

  for (const issue of issues) {
    if (!issue.cueId) continue;
    if (issue.code === 'LIPSYNC_DRIFT') driftIds.add(issue.cueId);
    else if (issue.code === 'CLIPPING') clippingIds.add(issue.cueId);
    else if (issue.code === 'OVERLAP_SPEAKER') overlapIds.add(issue.cueId);
    else if (issue.code === 'WHITESPACE_ISSUE') wsIds.add(issue.cueId);
    else if (issue.code === 'TOO_LONG_LINE') longIds.add(issue.cueId);
  }

  let fixedCount = 0;
  const now = Date.now();
  const cues = project.cues.map((c) => {
    let next = c;
    if (wsIds.has(c.id)) {
      const cleaned = normalizePolishDialogueTypography(next.text);
      if (cleaned && cleaned !== next.text) {
        next = { ...next, text: cleaned, updatedAt: now };
        fixedCount += 1;
      }
    }
    if (longIds.has(c.id)) {
      const wrapped = wrapLongLineInCue(next.text);
      if (wrapped) {
        next = { ...next, text: wrapped, updatedAt: now };
        fixedCount += 1;
      }
    }
    if (driftIds.has(c.id)) {
      const fit = calcAutoFitSpeed(c);
      if (fit && Math.abs(fit.speed - c.voiceEffects.speed) >= 0.01) {
        next = { ...next, voiceEffects: { ...next.voiceEffects, speed: fit.speed }, updatedAt: now };
        fixedCount += 1;
      }
    }
    if (clippingIds.has(c.id) && (!next.voiceEffects.normalize || !next.voiceEffects.compressor)) {
      next = { ...next, voiceEffects: { ...next.voiceEffects, normalize: true, compressor: true }, updatedAt: now };
      fixedCount += 1;
    }
    return next;
  });

  if (overlapIds.size > 0) {
    const byChar = new Map<string, typeof cues>();
    for (const c of cues) {
      const arr = byChar.get(c.characterId) ?? [];
      arr.push(c);
      byChar.set(c.characterId, arr);
    }
    const startUpdates = new Map<string, number>();
    for (const list of byChar.values()) {
      list.sort((a, b) => a.startSec - b.startSec);
      let prevEnd = -Infinity;
      for (const c of list) {
        if (overlapIds.has(c.id) && c.startSec < prevEnd) {
          const nextStart = Number((prevEnd + 0.1).toFixed(2));
          startUpdates.set(c.id, nextStart);
          prevEnd = nextStart + Math.max(0.3, getCueEffectiveDuration(c));
          fixedCount += 1;
        } else {
          prevEnd = Math.max(prevEnd, c.startSec + Math.max(0.3, getCueEffectiveDuration(c)));
        }
      }
    }
    if (startUpdates.size > 0) {
      for (let i = 0; i < cues.length; i += 1) {
        const nextStart = startUpdates.get(cues[i].id);
        if (nextStart !== undefined) {
          cues[i] = { ...cues[i], startSec: nextStart, updatedAt: now };
        }
      }
    }
  }

  return fixedCount > 0 ? { project: { ...project, cues, updatedAt: now }, fixedCount } : { project, fixedCount: 0 };
}

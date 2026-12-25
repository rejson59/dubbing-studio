export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/** Diacritic-safe Polish filename slugger (handles ł/Ł properly). */
export function slugifyPl(text: string, fallback = 'projekt', maxLen = 48): string {
  const cleaned = (text || '')
    .toLocaleLowerCase('pl-PL')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/, '');
  return cleaned || fallback;
}

/** Estimates uncompressed PCM WAV file size in bytes (including 44-byte header). */
export function estimateWavSizeBytes(
  durationSec: number,
  sampleRate = 48000,
  channels = 2,
  bitDepth = 16
): number {
  const safe = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const bytesPerSample = Math.max(1, Math.round(bitDepth / 8));
  return Math.round(44 + safe * sampleRate * channels * bytesPerSample);
}

export function formatTimecode(sec: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const f = Math.min(fps - 1, Math.floor((safe - Math.floor(safe)) * fps));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}:${p(f)}`;
}

export function formatShortTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatSrtTime(sec: number, separator: ',' | '.' = ','): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safe * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}${separator}${p(ms, 3)}`;
}

export function estimatePolishDuration(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1.2;
  return Math.max(1.0, Math.min(20, Number((words / 2.8 + 0.45).toFixed(2))));
}

/** Consistent CPS warning threshold across timeline, script table, and inspector. */
export const HIGH_CPS_THRESHOLD = 20;

/** Characters per second (CPS) reading speed for subtitles (ideal <= 17, max ~20). */
export function computeCps(text: string, durationSec: number): number {
  const len = text.replace(/\s+/g, ' ').trim().length;
  if (len === 0 || durationSec <= 0.1) return 0;
  return Math.round((len / durationSec) * 10) / 10;
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Get effective duration of the active take (after trim) or fallback slot duration. */
export function getCueEffectiveDuration(cue: {
  durationSec: number;
  activeTakeId?: string;
  takes: Array<{ id: string; durationSec: number; starred?: boolean }>;
  trimStart: number;
  trimEnd: number;
}): number {
  const take = cue.takes.find((t) => t.id === cue.activeTakeId) ?? (cue.takes.length === 1 ? cue.takes[0] : cue.takes.find((t) => t.starred));
  if (take && take.durationSec > 0.05) {
    const start = Math.max(0, cue.trimStart);
    const end = cue.trimEnd > start ? Math.min(take.durationSec, cue.trimEnd) : take.durationSec;
    return Math.max(0.2, end - start);
  }
  return Math.max(0.3, cue.durationSec);
}

/** Makes a take the active one. A take recorded to the picture starts where the picture reached the line. */
export function withTake<C extends { activeTakeId?: string; trimStart: number; trimEnd: number; takes: Array<{ id: string; trimStart?: number; trimEnd?: number }> }>(
  cue: C,
  takeId: string | undefined
): C {
  const take = cue.takes.find((t) => t.id === takeId);
  return { ...cue, activeTakeId: takeId, trimStart: take?.trimStart ?? 0, trimEnd: take?.trimEnd ?? 0 };
}

type PlacedCue = Parameters<typeof getCueEffectiveDuration>[0] & { id: string; characterId: string; startSec: number };

/**
 * Where each recorded take starts in the mix. Takes that are too long for their place would sound at once,
 * so they move apart, each as little as possible (isotonic regression). The rest stay put. Two characters
 * may talk over each other only as much as they do in the script; one person cannot do it at all.
 */
export function placeTakes(cues: readonly PlacedCue[]): Map<string, number> {
  const list = cues.filter((c) => c.takes.some((t) => t.id === (c.activeTakeId ?? (c.takes.length === 1 ? c.takes[0]?.id : c.takes.find((x) => x.starred)?.id)))).sort((a, b) => a.startSec - b.startSec);
  /** How much later the second take has to start than the first. */
  const distance = (a: PlacedCue, b: PlacedCue) => {
    const scripted = a.characterId === b.characterId ? 0 : Math.max(0, a.startSec + a.durationSec - b.startSec);
    return Math.max(0, getCueEffectiveDuration(a) - scripted);
  };
  // Lines in one group follow each other without a break.
  const groups: Array<{ sum: number; items: Array<{ cue: PlacedCue; offset: number }> }> = [];
  let offset = 0;
  list.forEach((cue, i) => {
    if (i > 0) offset += distance(list[i - 1], cue);
    let group = { sum: cue.startSec - offset, items: [{ cue, offset }] };
    while (groups.length > 0) {
      const last = groups[groups.length - 1];
      if (last.sum / last.items.length <= group.sum / group.items.length + 1e-6) break;
      groups.pop();
      group = { sum: last.sum + group.sum, items: [...last.items, ...group.items] };
    }
    groups.push(group);
  });
  const placed: Array<{ cue: PlacedCue; start: number }> = [];
  for (const g of groups) {
    for (const { cue, offset: at } of g.items) {
      let start = Math.max(0, g.sum / g.items.length) + at;
      // A long line may reach past the next one.
      for (const p of placed) start = Math.max(start, p.start + distance(p.cue, cue));
      placed.push({ cue, start });
    }
  }
  return new Map(placed.map((p) => [p.cue.id, p.start]));
}

/** Single unified project duration formula shared between timeline UI, playback and offline export. */
export function calcProjectTotalDuration(project: {
  durationSec?: number;
  video?: { durationSec?: number };
  cues: PlacedCue[];
  sfxClips: Array<{ startSec: number; durationSec: number }>;
}): number {
  const starts = placeTakes(project.cues);
  return Math.max(
    8,
    project.durationSec || 0,
    project.video?.durationSec || 0,
    ...project.cues.map((c) => (starts.get(c.id) ?? c.startSec) + getCueEffectiveDuration(c) + 1.0),
    ...project.sfxClips.map((s) => s.startSec + s.durationSec + 0.5)
  );
}

/** Summarizes dubbing workflow completion across a project's cues. */
export function calcProjectProgress(project: {
  cues: Array<{
    takes: Array<{ id: string }>;
    reviewStatus?: 'todo' | 'review' | 'retake' | 'approved';
    comments?: Array<{ resolved?: boolean }>;
  }>;
}): {
  total: number;
  recorded: number;
  approved: number;
  review: number;
  retake: number;
  todo: number;
  openComments: number;
  pctRecorded: number;
  pctApproved: number;
} {
  const total = project.cues.length;
  let recorded = 0;
  let approved = 0;
  let review = 0;
  let retake = 0;
  let todo = 0;
  let openComments = 0;

  for (const cue of project.cues) {
    if (cue.takes.length > 0) recorded += 1;
    const status = cue.reviewStatus ?? (cue.takes.length > 0 ? 'review' : 'todo');
    if (status === 'approved') approved += 1;
    else if (status === 'retake') retake += 1;
    else if (status === 'review') review += 1;
    else todo += 1;
    if (cue.comments) {
      for (const cm of cue.comments) {
        if (!cm.resolved) openComments += 1;
      }
    }
  }

  return {
    total,
    recorded,
    approved,
    review,
    retake,
    todo,
    openComments,
    pctRecorded: total > 0 ? Math.round((recorded / total) * 100) : 0,
    pctApproved: total > 0 ? Math.round((approved / total) * 100) : 0,
  };
}

export function snapTime(timeSec: number, enabled: boolean, stepSec = 0.1, targets: number[] = [], thresholdSec = 0.14): number {
  if (!enabled) return Math.max(0, timeSec);
  let best = Math.round(timeSec / stepSec) * stepSec;
  let bestDist = Math.abs(best - timeSec);
  for (const t of targets) {
    const d = Math.abs(t - timeSec);
    if (d <= thresholdSec && d < bestDist) {
      best = t;
      bestDist = d;
    }
  }
  return Math.max(0, Math.round(best * 1000) / 1000);
}

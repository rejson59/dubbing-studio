import type { DubbingProject } from '../types/dubbing.ts';
import {
  EPISODE_STAGE_META,
  makeEpisodeMetaKey,
  type CatalogTeamState,
  type SeriesCatalogEntry,
} from './seriesCatalog.ts';

export function buildProjectDiscordSummary(project: DubbingProject): string {
  const total = project.cues.length;
  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const approved = project.cues.filter((c) => c.reviewStatus === 'approved').length;
  const retakes = project.cues.filter((c) => c.reviewStatus === 'retake').length;
  const pctRec = total > 0 ? Math.round((recorded / total) * 100) : 0;
  const pctApp = total > 0 ? Math.round((approved / total) * 100) : 0;

  const lines: string[] = [
    `**🎙️ Haraka Studio — Status projektu: ${project.title}**`,
    total > 0
      ? `• Postęp nagrań: **${recorded}/${total}** (**${pctRec}%**) · Zatwierdzone: **${approved}/${total}** (**${pctApp}%**)`
      : '• Brak kwestii w scenariuszu (pusty szablon lub podgląd YT).',
  ];

  if (retakes > 0) {
    lines.push(`• Do poprawki (retake): **${retakes}**`);
  }

  if (project.video.youtubeId) {
    lines.push(`• Podgląd YouTube: https://youtu.be/${project.video.youtubeId}`);
  }

  const assigned = project.characters.filter((ch) => ch.actorName?.trim());
  if (assigned.length > 0) {
    lines.push('', '**Obsada:**');
    for (const ch of assigned) {
      const chCues = project.cues.filter((c) => c.characterId === ch.id);
      const chRec = chCues.filter((c) => c.takes.length > 0).length;
      const suffix = chCues.length > 0 ? ` (${chRec}/${chCues.length})` : '';
      lines.push(`• **${ch.name}** → ${ch.actorName}${suffix}`);
    }
  }

  return lines.join('\n');
}

export function buildSeriesDiscordSummary(
  series: SeriesCatalogEntry,
  catalogState: CatalogTeamState,
): string {
  const lines: string[] = [`**🎬 ${series.title} — Status dubbingu (Haraka Studio)**`];

  const bindings = catalogState.castBindings[series.id] ?? {};
  const castEntries = series.characters
    .map((ch) => ({ ch, actor: bindings[ch.key]?.actorName?.trim() }))
    .filter((x): x is { ch: typeof series.characters[number]; actor: string } => Boolean(x.actor));

  if (castEntries.length > 0) {
    lines.push('', '**Stała obsada:**');
    for (const { ch, actor } of castEntries) {
      lines.push(`• **${ch.name}** → ${actor}`);
    }
  }

  const activeEpisodes: string[] = [];
  for (const season of series.seasons) {
    for (const ep of season.episodes) {
      const meta = catalogState.episodeMeta[makeEpisodeMetaKey(series.id, ep.code)];
      if (meta && (meta.stage !== 'empty' || meta.assignee?.trim())) {
        const stageLabel = EPISODE_STAGE_META[meta.stage].label;
        const who = meta.assignee?.trim() ? ` — ${meta.assignee.trim()}` : '';
        activeEpisodes.push(`• \`${ep.code}\` **${ep.title}** · *${stageLabel}*${who}`);
      }
    }
  }

  if (activeEpisodes.length > 0) {
    lines.push('', '**Odcinki w trakcie / zarezerwowane:**', ...activeEpisodes);
  } else {
    lines.push('', '*Brak jeszcze zarezerwowanych odcinków — wybierz odcinek w zakładce Seriale.*');
  }

  return lines.join('\n');
}

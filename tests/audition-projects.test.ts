import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  actorNameOf,
  arrangeProjectList,
  auditionProjectId,
  auditionSlug,
  canHostAuditions,
  createAuditionProject,
  hydrateMainFromAttempts,
  parseAuditionId,
  rankAuditions,
  rootAuditionId,
  scoreAudition,
} from '../src/lib/auditionProjects.ts';
import { createMeetProject, matchMeetClip } from '../src/lib/meetClips.ts';
import { createBlankProject } from '../src/lib/demoProject.ts';
import type { ProjectRow } from '../src/lib/projectList.ts';

const ivyClip = matchMeetClip('Meet Ivy.mp4')!;
const ivy = () => createMeetProject(ivyClip);

const row = (id: string, title: string, recorded: number, total: number, extra: Partial<ProjectRow> = {}): ProjectRow => ({
  id,
  title,
  recorded,
  approved: 0,
  total,
  updatedAt: extra.updatedAt ?? 1,
  episodeCode: extra.episodeCode,
  local: extra.local,
  shared: extra.shared ?? false,
});

describe('audition projects', () => {
  it('gives each person a stable id under the same Meet clip', () => {
    assert.equal(auditionSlug('Ania Ł'), 'ania-l');
    assert.equal(auditionProjectId('paws-of-purity-meet-ivy-pl', 'Ania'), 'paws-of-purity-meet-ivy-pl--ania');
    assert.equal(auditionProjectId('paws-of-purity-meet-ivy-pl--kuba', 'Ania'), 'paws-of-purity-meet-ivy-pl--ania');
    assert.deepEqual(parseAuditionId('paws-of-purity-meet-ivy-pl--ania'), { parentId: 'paws-of-purity-meet-ivy-pl', slug: 'ania' });
    assert.equal(rootAuditionId('paws-of-purity-meet-ivy-pl--ania'), 'paws-of-purity-meet-ivy-pl');
    assert.equal(parseAuditionId('paws-of-purity-meet-ivy-pl'), null);
  });

  it('copies the film and lines, but not someone else\'s takes', () => {
    const source = ivy();
    source.cues[0] = { ...source.cues[0]!, takes: [{ id: 't1', label: 'Take 1', audioId: 'a1', durationSec: 1, waveform: [], createdAt: 1, source: 'mic' }], activeTakeId: 't1', reviewStatus: 'review' };
    const attempt = createAuditionProject(source, 'Ania', 1700000000000);
    assert.equal(attempt.id, 'paws-of-purity-meet-ivy-pl--ania');
    assert.equal(attempt.auditionOf, source.id);
    assert.equal(attempt.auditionBy, 'Ania');
    assert.equal(attempt.title, 'Meet Ivy · Ania');
    assert.equal(attempt.video.youtubeId, source.video.youtubeId);
    assert.equal(attempt.cues.length, source.cues.length);
    assert.equal(attempt.cues[0]!.takes.length, 0);
    assert.equal(attempt.cues[0]!.reviewStatus, 'todo');
    assert.equal(attempt.characters.find((c) => c.name.startsWith('Ivy'))?.actorName, 'Ania');
    assert.ok(canHostAuditions({ id: source.id, title: source.title, episodeCode: source.episodeCode, local: source }));
    assert.equal(canHostAuditions({ id: attempt.id, title: attempt.title, local: attempt }), false);
  });

  it('scores a finished close voice above a better voice that barely dubbed', () => {
    const done = scoreAudition(20, 20, 80);
    const little = scoreAudition(2, 20, 95);
    const onlyLines = scoreAudition(20, 20, null);
    assert.equal(done.overall, 80);
    assert.ok(done.overall > little.overall, `${done.overall} vs ${little.overall}`);
    assert.equal(onlyLines.overall, 45);
    assert.ok(onlyLines.overall < done.overall);
  });

  it('ranks the crew and keeps Meet Ivy as one board', () => {
    const parent = ivy();
    const ania = createAuditionProject(parent, 'Ania');
    ania.cues = ania.cues.map((c, i) => (i < 18 ? { ...c, takes: [{ id: `t${i}`, label: 'T', audioId: `a${i}`, durationSec: 1, waveform: [], createdAt: 1, source: 'mic' }] } : c));
    const kuba = createAuditionProject(parent, 'Kuba');
    const parentRow = row(parent.id, parent.title, 0, parent.cues.length, { episodeCode: 'MEET-IVY', local: parent, updatedAt: 10 });
    const aniaRow = row(ania.id, ania.title, 18, ania.cues.length, { local: ania, updatedAt: 30 });
    const kubaRow = row(kuba.id, kuba.title, 1, kuba.cues.length, { local: kuba, updatedAt: 20 });
    const other = row('pilot', 'Pilot', 3, 10, { updatedAt: 5 });
    const ranked = rankAuditions([kubaRow, aniaRow], 'ivy', []);
    assert.equal(ranked[0]!.actorName, 'Ania');
    assert.equal(ranked[0]!.place, 1);
    assert.equal(actorNameOf(aniaRow), 'Ania');
    const list = arrangeProjectList([other, kubaRow, parentRow, aniaRow], []);
    assert.equal(list[0]!.type, 'auditions');
    if (list[0]!.type !== 'auditions') throw new Error('expected board');
    assert.equal(list[0].board.parent.id, parent.id);
    // The main project is ranked next to the attempts (Ania 18/21, Kuba 1/21, main 0/21 here).
    assert.equal(list[0].board.attempts.map((a) => a.actorName).join(','), 'Ania,Kuba,Projekt główny');
    assert.equal(list[0].board.attempts.filter((a) => a.isMain).length, 1);
    assert.equal(list[0].board.attempts.find((a) => a.isMain)?.row.id, parent.id);
    assert.equal(list[1]!.type, 'single');
  });

  it('puts the only (or best) attempt onto the main Meet Ivy project', () => {
    const parent = ivy();
    const nusty = createAuditionProject(parent, 'Nusty');
    nusty.cues = nusty.cues.map((c, i) =>
      i < 6
        ? {
            ...c,
            takes: [{ id: `t${i}`, label: 'T', audioId: `a${i}`, durationSec: 1, waveform: [], createdAt: 1, source: 'mic' as const }],
            activeTakeId: `t${i}`,
          }
        : c
    );
    const main = hydrateMainFromAttempts(parent, [nusty]);
    assert.equal(main.cues.filter((c) => c.takes.length > 0).length, 6);
    assert.equal(main.id, parent.id);
    assert.equal(main.auditionOf, undefined);
    assert.ok(main.cues.every((c) => c.takes.length === 0 || c.activeTakeId));
  });

  it('does not turn a blank project into an audition board', () => {
    const blank = createBlankProject('Notatki');
    const list = arrangeProjectList([row(blank.id, blank.title, 0, 0, { local: blank })], []);
    assert.deepEqual(list.map((e) => e.type), ['single']);
  });
});

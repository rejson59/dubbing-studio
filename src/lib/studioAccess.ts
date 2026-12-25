import { auditionSlug, parseAuditionId } from './auditionProjects.ts';

/** Studio lead (GitHub / nick w pokoju) — pełny dostęp do projektów ekipy. */
export const STUDIO_OWNER_NICKS = ['rejson', 'rejson59'] as const;

export type AccessProject = {
  id: string;
  createdBy?: string | null;
  auditionBy?: string | null;
  auditionOf?: string | null;
};

export type AccessTake = {
  recordedBy?: string | null;
};

export type AccessSample = {
  uploadedBy?: string | null;
};

export function normalizeNick(name?: string | null): string {
  return (name ?? '').trim().toLocaleLowerCase('pl-PL');
}

export function samePerson(a?: string | null, b?: string | null): boolean {
  const left = normalizeNick(a);
  const right = normalizeNick(b);
  return left.length > 0 && left === right;
}

export function isStudioOwner(nickname?: string | null): boolean {
  const n = normalizeNick(nickname);
  return n.length > 0 && STUDIO_OWNER_NICKS.some((owner) => owner === n);
}

/** Shared films of the studio (Paws / CAV / Gameoverse), not a personal audition copy. */
export function isStudioCatalogProject(id?: string | null): boolean {
  const raw = (id ?? '').trim();
  if (!raw || parseAuditionId(raw)) return false;
  return /^(paws-of-purity|calling-all-villains|gameoverse)-/.test(raw);
}

function ownsProject(nickname: string | null | undefined, project: AccessProject): boolean {
  if (isStudioOwner(nickname)) return true;
  if (isStudioCatalogProject(project.id)) return false;
  if (samePerson(nickname, project.createdBy) || samePerson(nickname, project.auditionBy)) return true;
  const parsed = parseAuditionId(project.id);
  return Boolean(parsed && nickname && auditionSlug(nickname) === parsed.slug);
}

/** Delete / rename a project. Local-only copies on this device are yours to drop. */
export function canManageProject(
  nickname: string | null | undefined,
  project: AccessProject,
  shared = false,
): boolean {
  if (ownsProject(nickname, project)) return true;
  if (isStudioCatalogProject(project.id)) return false;
  if (shared) return false;
  return !project.createdBy && !project.auditionBy;
}

export function canDeleteCue(nickname: string | null | undefined, project: AccessProject): boolean {
  return ownsProject(nickname, project);
}

export function canDeleteTake(
  nickname: string | null | undefined,
  project: AccessProject,
  take: AccessTake,
  actorName?: string | null,
): boolean {
  if (ownsProject(nickname, project)) return true;
  if (samePerson(nickname, take.recordedBy)) return true;
  if (!take.recordedBy && samePerson(nickname, actorName)) return true;
  return false;
}

export function canClearCharacterTakes(
  nickname: string | null | undefined,
  project: AccessProject,
): boolean {
  return ownsProject(nickname, project);
}

export function canDeleteSample(nickname: string | null | undefined, sample: AccessSample): boolean {
  if (isStudioOwner(nickname)) return true;
  return samePerson(nickname, sample.uploadedBy);
}

export const ACCESS_DENIED = 'Możesz zmieniać tylko swoje rzeczy. Prowadzący studio ma dostęp do wszystkiego.';

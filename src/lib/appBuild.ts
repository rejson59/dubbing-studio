/** Build id of this copy of the app. Vite replaces it at compile time. */

import { APP_RELEASE } from './appRelease.ts';

export { APP_RELEASE };

export const APP_BUILD_ID =
  typeof __HARAKA_BUILD_ID__ === 'string' && __HARAKA_BUILD_ID__.length > 0 ? __HARAKA_BUILD_ID__ : 'dev';

export type AppVersionInfo = { id: string; release?: number; builtAt?: string };

export function parseAppVersion(raw: unknown): AppVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = (raw as { id?: unknown }).id;
  if (typeof id !== 'string' || id.length < 2) return null;
  const builtAt = (raw as { builtAt?: unknown }).builtAt;
  const release = (raw as { release?: unknown }).release;
  return {
    id,
    builtAt: typeof builtAt === 'string' ? builtAt : undefined,
    release: typeof release === 'number' && Number.isFinite(release) && release > 0 ? Math.floor(release) : undefined,
  };
}

export function isRemoteAppNewer(localId: string, remote: AppVersionInfo | null): boolean {
  return Boolean(remote && remote.id !== localId);
}

/** Label on the rail, e.g. `v1`. */
export function formatAppBuildLabel(_id?: string): string {
  if (APP_BUILD_ID === 'dev') return `v${APP_RELEASE}·dev`;
  return `v${APP_RELEASE}`;
}

export const DISMISSED_BUILD_KEY = 'haraka-dismissed-build';

/** Build id of this copy of the app. Vite replaces it at compile time. */

export const APP_BUILD_ID =
  typeof __HARAKA_BUILD_ID__ === 'string' && __HARAKA_BUILD_ID__.length > 0 ? __HARAKA_BUILD_ID__ : 'dev';

export type AppVersionInfo = { id: string; builtAt?: string };

export function parseAppVersion(raw: unknown): AppVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = (raw as { id?: unknown }).id;
  if (typeof id !== 'string' || id.length < 2) return null;
  const builtAt = (raw as { builtAt?: unknown }).builtAt;
  return { id, builtAt: typeof builtAt === 'string' ? builtAt : undefined };
}

export function isRemoteAppNewer(localId: string, remote: AppVersionInfo | null): boolean {
  return Boolean(remote && remote.id !== localId);
}

/** Short label for the rail, e.g. `k3m9xp`. */
export function formatAppBuildLabel(id: string): string {
  if (!id || id === 'dev') return 'dev';
  return id.length <= 8 ? id : id.slice(-6);
}

export const DISMISSED_BUILD_KEY = 'haraka-dismissed-build';

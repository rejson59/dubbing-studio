/**
 * Lightweight pathname/query/hash router separating the public Haraka Studio
 * landing page (`/`) from the collaborative dubbing app (`/studio`).
 *
 * - On Vercel / custom domains / localhost / preview hosts: `/` shows the landing
 *   page and `/studio` shows the dubbing studio app.
 * - On GitHub Pages (`*.github.io`), where static hosting has no server rewrite
 *   for `/studio`, the root URL continues to open the studio directly unless the
 *   user navigates to `?view=home` / `#/home`.
 */

export type TopLevelView = 'landing' | 'studio' | 'legal';
export type LegalKind = 'terms' | 'privacy';

const LEGAL_PATHS: Record<string, LegalKind> = {
  '/regulamin': 'terms',
  '/terms': 'terms',
  '/prywatnosc': 'privacy',
  '/privacy': 'privacy',
};

export function resolveLegalKind(pathname: string): LegalKind | null {
  return LEGAL_PATHS[pathname.toLowerCase()] ?? null;
}

export function isGitHubPagesHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith('.github.io');
}

export function shouldNormalizeStudioTrailingSlash(pathname: string): boolean {
  return pathname === '/studio/' || (pathname.startsWith('/studio/') && !pathname.includes('.'));
}

export function resolveStudioView(
  pathname: string,
  search = '',
  hash = '',
  hostname = ''
): TopLevelView {
  const cleanPath = pathname.toLowerCase();
  if (resolveLegalKind(cleanPath)) return 'legal';
  const params = new URLSearchParams(search);
  const viewParam = params.get('view')?.toLowerCase();
  const cleanHash = hash.toLowerCase();

  if (
    cleanPath === '/studio' ||
    cleanPath.startsWith('/studio/') ||
    viewParam === 'studio' ||
    params.get('studio') === '1' ||
    cleanHash === '#/studio' ||
    cleanHash === '#studio'
  ) {
    return 'studio';
  }

  if (
    viewParam === 'home' ||
    viewParam === 'landing' ||
    params.get('landing') === '1' ||
    cleanHash === '#/home' ||
    cleanHash === '#home'
  ) {
    return 'landing';
  }

  return isGitHubPagesHost(hostname) ? 'studio' : 'landing';
}

export function getStudioHref(hostname = ''): string {
  return isGitHubPagesHost(hostname) ? './?view=studio' : '/studio';
}

export function getLandingHref(hostname = ''): string {
  return isGitHubPagesHost(hostname) ? './?view=home' : '/';
}

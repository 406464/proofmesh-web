/* Deployment base path helpers (`vite --base=/team/`).
 *
 * The SPA can be served under a non-root prefix. Vite exposes that prefix as
 * `import.meta.env.BASE_URL`; the React Router basename, static links, logout
 * redirect and invite URLs must all use the same normalized prefix.
 */

import { paths } from '@/api/endpoints';

/** Normalizes a Vite base value to a mount path without a trailing slash. */
export function normalizeBasePath(raw: string | undefined): string {
  const value = (raw ?? '/').trim();
  let pathname = value;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value)) {
    try {
      pathname = new URL(value).pathname;
    } catch {
      pathname = '/';
    }
  }
  // Protocol-relative prefixes (`//host/...`) and parent segments are never
  // valid mount paths; fall back to the site root rather than open-redirecting.
  if (pathname.startsWith('//') || /^\.\.(?:\/|$)/.test(pathname)) return '';
  pathname = pathname.replace(/^(?:\.\/)+/, '/');
  if (/^\.\.(?:\/|$)/.test(pathname)) return '';
  const stripped = pathname.replace(/\/+$/, '');
  if (!stripped || stripped === '.' || stripped === '/') return '';
  return `/${stripped.replace(/^\/+/, '')}`;
}

/** Normalized deployment base path ('' for the site root). */
export function basePath(): string {
  return normalizeBasePath(import.meta.env.BASE_URL);
}

/** Prefixes an absolute in-app path with the deployment base. Paths already
 *  carrying the same prefix are left untouched, and protocol-relative inputs
 *  (`//host/...`) are folded to a single leading slash. */
export function withBase(path: string, rawBase: string = import.meta.env.BASE_URL): string {
  const base = normalizeBasePath(rawBase);
  const suffix = (path.startsWith('/') ? path : `/${path}`).replace(/^\/+/, '/');
  if (!base) return suffix;
  if (
    suffix === base
    || suffix.startsWith(`${base}/`)
    || suffix.startsWith(`${base}?`)
    || suffix.startsWith(`${base}#`)
  ) {
    return suffix;
  }
  return suffix === '/' ? `${base}/` : `${base}${suffix}`;
}

/** Host OAuth callbacks may land on the origin root (`/auth/github/account#welcome`)
 *  even when the SPA is mounted under a non-root base. Relocate the bare path
 *  under the base before the Router reads the URL so the callback route matches. */
export function relocateBareAuthCallback(): void {
  if (typeof window === 'undefined') return;
  const base = basePath();
  if (!base) return;
  const { pathname, search, hash } = window.location;
  const callbackPath = paths.githubAccount();
  if (pathname !== callbackPath) return;
  window.history.replaceState(
    window.history.state,
    '',
    `${base}${callbackPath}${search}${hash}`,
  );
}

/* Deployment base path helpers (`vite --base=/team/`).
 *
 * The SPA can be served under a non-root prefix. Vite exposes that prefix as
 * `import.meta.env.BASE_URL`; the React Router basename, static links, logout
 * redirect and invite URLs must all use the same normalized prefix.
 */

import { paths } from '@/api/endpoints';

const CONTROL_OR_BACKSLASH = /[\\\u0000-\u001F\u007F]/;
const UNSAFE_BASE_CHARS = /[\\\u0000-\u001F\u007F?#]/;

/** Normalizes a Vite base value to a mount path without a trailing slash.
 *  Backslashes, control characters, query/fragment markers, non-http(s)
 *  schemes and parent-directory segments are rejected rather than normalized. */
export function normalizeBasePath(raw: string | undefined): string {
  const value = (raw ?? '/').trim();
  if (!value) return '';
  let pathname = value;
  const scheme = /^([a-zA-Z][a-zA-Z\d+.-]*):/.exec(value);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name !== 'http' && name !== 'https') return '';
    if (!/^https?:\/\//i.test(value)) return '';
    try {
      pathname = new URL(value).pathname;
    } catch {
      return '';
    }
  }
  // `?`/`#` would turn the mount path into a URL suffix; `\` (treated as `/`
  // by WHATWG URL parsing) could smuggle a protocol-relative authority.
  if (UNSAFE_BASE_CHARS.test(value) || UNSAFE_BASE_CHARS.test(pathname)) return '';
  // Protocol-relative prefixes (`//host/...`) are never valid mount paths.
  if (pathname.startsWith('//')) return '';
  // Collapse leading "./" segments (Vite accepts "./team/") before checking
  // every segment for parent traversal, including percent-encoded dots.
  pathname = pathname.replace(/^(?:\.\/)+/, '/');
  const unsafeSegment = pathname.split('/').some((segment) => {
    if (segment === '..') return true;
    if (!segment.includes('%')) return false;
    try {
      return decodeURIComponent(segment) === '..';
    } catch {
      return true;
    }
  });
  if (unsafeSegment) return '';
  const stripped = pathname.replace(/\/+$/, '');
  if (!stripped || stripped === '.' || stripped === '/') return '';
  return `/${stripped.replace(/^\/+/, '')}`;
}

/** Normalized deployment base path ('' for the site root). */
export function basePath(): string {
  return normalizeBasePath(import.meta.env.BASE_URL);
}

/** In-app paths may never carry backslashes or control characters: the URL
 *  parser folds `\` into `/`, so `/\evil.com` would otherwise become an
 *  external protocol-relative link. */
function sanitizeInAppPath(path: string): string {
  return path.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\\/g, '/');
}

/** Prefixes an absolute in-app path with the deployment base. Paths already
 *  carrying the same prefix are left untouched, and protocol-relative inputs
 *  (`//host/...`) are folded to a single leading slash. */
export function withBase(path: string, rawBase: string = import.meta.env.BASE_URL): string {
  const base = normalizeBasePath(rawBase);
  const clean = sanitizeInAppPath(path);
  const suffix = (clean.startsWith('/') ? clean : `/${clean}`).replace(/^\/+/, '/');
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

/** Host OAuth callbacks may land on the origin root (`/auth/github/account#welcome`,
 *  with or without a trailing slash) even when the SPA is mounted under a
 *  non-root base. Relocate the bare path under the base before the Router reads
 *  the URL so the callback route matches. */
export function relocateBareAuthCallback(): void {
  if (typeof window === 'undefined') return;
  const base = basePath();
  if (!base) return;
  const { pathname, search, hash } = window.location;
  const callbackPath = paths.githubAccount();
  if (pathname.replace(/\/+$/, '') !== callbackPath) return;
  if (CONTROL_OR_BACKSLASH.test(pathname)) return;
  window.history.replaceState(
    window.history.state,
    '',
    `${base}${callbackPath}${search}${hash}`,
  );
}

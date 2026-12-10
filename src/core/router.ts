/* Routing for the console.
 *
 * Parity with the Engine shell:
 *   /              → console, hash selects the view
 *   #live/<section>→ 集群概览 (live-provers | completions | live-runs |
 *                    live-members | task-progress | tiers)
 *   #workbench/<id>→ 任务工作台 (task id, URI-encoded)
 *   #invite?code=…&scope=…  → 成员接入 (invite code in the fragment)
 *   #admin         → 管理员控制台
 *   /join, /join/form → redirect into the invite view
 *   /account       → GitHub 个人中心 (separate route)
 */

import { useCallback, useEffect, useState } from 'react';

export const DESTINATIONS = ['live', 'workbench', 'invite', 'admin'] as const;
export type Destination = (typeof DESTINATIONS)[number];

export interface ConsoleRoute {
  tab: Destination;
  /** Second path segment: live section id or workbench task id (decoded). */
  sub: string;
  /** Raw invite query (`code`, `scope`) when present. */
  inviteQuery: URLSearchParams | null;
  /** Raw fragment without the leading '#'. */
  hash: string;
}

export function parseConsoleRoute(hash: string, pathname = '/'): ConsoleRoute {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [route, query] = raw.split('?');
  const segments = route.split('/');
  const name = segments[0] || '';
  const rest = segments.slice(1).join('/');
  const tab: Destination = (DESTINATIONS as readonly string[]).includes(name)
    ? (name as Destination)
    : !name && /\/admin\/?$/.test(pathname)
      ? 'admin'
      : 'live';
  let sub = rest;
  if (tab === 'workbench' && sub) {
    try {
      sub = decodeURIComponent(sub);
    } catch {
      /* malformed escape — keep raw */
    }
  }
  return {
    tab,
    sub: tab === 'invite' ? '' : sub,
    inviteQuery: tab === 'invite' && query !== undefined ? new URLSearchParams(query) : null,
    hash: raw,
  };
}

export function useConsoleRoute(): ConsoleRoute {
  const [route, setRoute] = useState<ConsoleRoute>(() =>
    parseConsoleRoute(typeof location === 'undefined' ? '#live' : location.hash, typeof location === 'undefined' ? '/' : location.pathname),
  );
  useEffect(() => {
    const sync = () => setRoute(parseConsoleRoute(location.hash, location.pathname));
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    sync();
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  return route;
}

/** Imperative navigation shared by links, tiles and redirects. */
export function navigateHash(hash: string, options: { replace?: boolean } = {}): void {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (options.replace) history.replaceState(history.state, '', target);
  else if (location.hash !== target) history.pushState(null, '', target);
  else return;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function taskHash(taskId: string): string {
  return `#workbench/${encodeURIComponent(taskId)}`;
}

export function inviteHash(code?: string | null, scope?: string | null): string {
  const params = new URLSearchParams();
  if (code) params.set('code', code);
  if (scope) params.set('scope', scope);
  const query = params.toString();
  return query ? `#invite?${query}` : '#invite';
}

export function useNavigateHash() {
  return useCallback((hash: string, options?: { replace?: boolean }) => navigateHash(hash, options), []);
}

/** Scroll a section into view and focus it (Engine `focusSection`). */
export function focusSection(element: HTMLElement | null): void {
  if (!element) return;
  element.scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
  element.focus({ preventScroll: true });
}

/* Data-fetching primitive.
 *
 * Each view owns its reads through `useQuery`, which keeps the Engine's rules:
 *   - fetch on mount / key change / interval while the tab is visible,
 *   - abort the in-flight request when superseded or unmounted,
 *   - keep showing the previous payload while revalidating,
 *   - never overwrite a newer response with an older one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export interface QueryState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  /** performance.now()-style stamp of the last successful load. */
  updatedAt: number;
}

export interface UseQueryOptions<T> {
  /** Identity of the request. Changing it clears the payload and refetches. */
  key: string | null;
  fetcher: (signal: AbortSignal) => Promise<T>;
  /** Polling cadence in ms (0/undefined disables). */
  interval?: number;
  enabled?: boolean;
  initialData?: T | null;
}

export interface QueryResult<T> extends QueryState<T> {
  refresh: () => void;
  /** Local patch for optimistic UI after a mutation. */
  mutate: (updater: T | ((current: T | null) => T)) => void;
}

interface KeyedQueryState<T> extends QueryState<T> {
  key: string | null;
}

function cleanState<T>(key: string | null, data: T | null): KeyedQueryState<T> {
  return { key, data, error: null, loading: false, updatedAt: 0 };
}

export function useQuery<T>({
  key,
  fetcher,
  interval,
  enabled = true,
  initialData = null,
}: UseQueryOptions<T>): QueryResult<T> {
  const [state, setState] = useState<KeyedQueryState<T>>(() => cleanState(key, initialData));
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const initialRef = useRef(initialData);
  initialRef.current = initialData;
  const keyRef = useRef(key);
  keyRef.current = key;

  const active = enabled && key !== null;

  // A new request identity starts from a clean slate (never mix two tasks).
  // The returned payload is derived from the current key below, so the first
  // render after a key change never exposes the previous key's data even
  // before this effect commits.
  useEffect(() => {
    setState((prev) => (prev.key === key ? prev : cleanState(key, initialRef.current)));
  }, [key]);

  useEffect(() => {
    if (!active || key === null) return;
    const requestKey = key;
    let controller: AbortController | null = null;

    const load = async (supersede = true) => {
      // A timer-driven poll must not abort the request it is replacing just
      // before that request's own timeout can surface an error. Explicit
      // refreshes and visibility changes still supersede an in-flight read.
      if (!supersede && controller) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const { signal } = current;
      setState((prev) => {
        const base = prev.key === requestKey ? prev : cleanState(requestKey, initialRef.current);
        return { ...base, loading: true };
      });
      try {
        const data = await fetcherRef.current(signal);
        // A fetcher can still settle after cancellation if it ignores the signal.
        if (signal.aborted || keyRef.current !== requestKey) return;
        setState((prev) =>
          prev.key === requestKey
            ? { key: requestKey, data, error: null, loading: false, updatedAt: performance.now() }
            : prev,
        );
      } catch (error) {
        if (signal.aborted || keyRef.current !== requestKey) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setState((prev) =>
          prev.key === requestKey
            ? {
                ...prev,
                loading: false,
                error: error instanceof Error ? error : new Error(String(error)),
              }
            : prev,
        );
      } finally {
        if (controller === current) controller = null;
      }
    };

    void load();
    let timer: number | undefined;
    if (interval && interval > 0) {
      timer = window.setInterval(() => {
        if (document.hidden) return;
        void load(false);
      }, interval);
    }
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      controller?.abort();
      controller = null;
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // `key`/`enabled`/`interval` define the request lifecycle; `nonce` forces a reload.
  }, [key, active, interval, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  const mutate = useCallback((updater: T | ((current: T | null) => T)) => {
    if (key === null) return;
    setState((prev) => {
      if (keyRef.current !== key) return prev;
      const base = prev.key === key ? prev : cleanState(key, initialRef.current);
      return {
        ...base,
        data:
          typeof updater === 'function'
            ? (updater as (current: T | null) => T)(base.data)
            : updater,
      };
    });
  }, [key]);

  const visible = state.key === key ? state : cleanState(key, initialData);
  return {
    data: visible.data,
    error: visible.error,
    loading: visible.loading,
    updatedAt: visible.updatedAt,
    refresh,
    mutate,
  };
}

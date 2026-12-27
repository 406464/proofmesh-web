import { useEffect, useEffectEvent, useState } from 'react';
import { ApiError } from '@/api/client';
import { reads } from '@/api/endpoints';
import type { TreePage, TreeScope } from '@/api/taskTree';
import { useSessionAccess } from '@/core/session';

interface PageView {
  page: TreePage;
  parent?: string;
  history: string[];
  revision: string;
  reset: boolean;
}

export interface BranchMemory {
  expanded: Map<string, boolean>;
  pages: Map<string, PageView>;
}

/** Only a mounted, expanded branch (or the active search) has a request.
 * Keep one successful page per occurrence, not all pages or a global node index.
 * A shared child can be open independently under two different parents. */
export function useTreePage(
  taskId: string,
  revision: string,
  scope: TreeScope,
  pages: BranchMemory['pages'],
  invalidate: () => void,
  branch?: string,
) {
  const { client } = useSessionAccess();
  // A hidden page invalidated by a replan may keep its cursor history, but
  // must not reintroduce pruned children when this component remounts.
  const prior = branch ? pages.get(branch) : undefined;
  const [view, setView] = useState(() => prior?.revision === revision ? prior : undefined);
  const [requested, setRequested] = useState<{ history: string[]; refresh: boolean } | null>(() =>
    prior && prior.revision !== revision ? { history: prior.history, refresh: false } : null,
  );
  const request = (history: string[], refresh = false) => setRequested({ history, refresh });
  const notify = useEffectEvent(invalidate);
  const [error, setError] = useState<Error | null>(null);
  const pending = requested !== null || view?.revision !== revision;

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    const { signal } = controller;
    const history = requested?.history ?? view?.history ?? [];
    const read = (after?: string) => reads.taskNodes(client, taskId, scope, after, signal);
    setError(null);

    async function load() {
      let page: TreePage;
      let reset = false;
      try {
        page = await read(history.at(-1));
      } catch (caught) {
        if (signal.aborted || !history.length || !(caught instanceof ApiError)
            || (caught.status !== 409 && caught.status !== 400)) throw caught;
        // A stale anchor invalidates just this branch's cursor stack.
        page = await read();
        reset = true;
      }
      if (signal.aborted) return;
      if (page.task_id !== taskId || !Array.isArray(page.items)) throw new Error('节点列表与当前任务不匹配。');
      const next = { revision, page, parent: scope.parent_node_id, history: reset ? [] : history, reset };
      if (branch) pages.set(branch, next);
      setView(next);
      setRequested(null);
      // A mounted window reloading because its revision changed is already
      // part of a refresh. Recover its own cursor without sending the same
      // invalidation back to the other occurrences of a shared subtree.
      if (requested && (reset || requested.refresh)) notify();
    }

    void load().catch((caught) => {
      if (signal.aborted) return;
      setError(caught instanceof Error ? caught : new Error(String(caught)));
      if (branch && caught instanceof ApiError && caught.status === 404) {
        pages.delete(branch);
        notify();
      }
    });
    return () => controller.abort();
  }, [client, taskId, revision, scope, branch, pages, pending, requested, view]);

  return {
    // A parent revalidation keeps the committed rows mounted. Unchanged
    // siblings keep their scroll anchor and any requests already in flight.
    view: error instanceof ApiError && error.status === 404 ? undefined : view,
    loading: pending && !error,
    error,
    retry: () => request(requested?.history ?? view?.history ?? [], requested?.refresh),
    request,
  };
}

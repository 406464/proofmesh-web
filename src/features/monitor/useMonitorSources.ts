import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { POLL_INTERVAL_MS } from '@/api/config';
import type { LiveSnapshot } from '@/api/live';
import { useQuery } from '@/core/hooks';
import { useLiveSnapshot } from '@/core/live';
import { useSessionAccess } from '@/core/session';
import { readTaskScope, scoped } from '@/core/taskCatalogue';
import { hasExactTaskStatusCounts, parseMonitorTab } from './types';
import { canPageTasks, checkedTaskPage, needsTaskCapabilityCheck, supportsOtherStatus, taskPageRequest, type TaskSnapshot } from './taskPage';

// The committed route starts the active read in parallel with the UI chunk.
// These hooks stay mounted across tabs, so the last snapshot is available
// immediately on a return visit while the selected view revalidates.
export function useMonitorSources() {
  const [params] = useSearchParams();
  const activeTab = parseMonitorTab(params.get('tab'));
  const { bootstrap, bootstrapReady, client, connected, authEpoch, recheckLiveCapabilities } = useSessionAccess();
  const compactOverview = bootstrap.live_task_status_counts === true;
  const overviewReady = activeTab === 'overview' && bootstrapReady;
  const summaryQuery = useLiveSnapshot(
    'summary',
    activeTab === 'models' || (overviewReady && compactOverview),
  );
  const summaryCountsDegraded =
    compactOverview && summaryQuery.data !== null && !hasExactTaskStatusCounts(summaryQuery.data.outcomes);
  const scope = readTaskScope(params);
  const scopedTasks = scoped(scope);
  const tasksReady = activeTab === 'tasks' && bootstrapReady;
  const paged = canPageTasks(bootstrap, connected) && params.get('task_list') !== 'all';
  const request = taskPageRequest(params, supportsOtherStatus(bootstrap));
  const pageQuery = useQuery<LiveSnapshot>({
    key: paged ? JSON.stringify([authEpoch, request.path]) : null,
    enabled: tasksReady && paged,
    interval: POLL_INTERVAL_MS,
    clearOnAccessError: true,
    fetcher: (signal) => client.get<TaskSnapshot>(request.path, {
      signal, validatePage: (snapshot) => checkedTaskPage(snapshot, request),
    }),
  });
  // A rolling downgrade can ignore view=task_page. Probe once per mismatch
  // episode, then let bootstrap select the legacy view or keep polling pages.
  const probed = useRef<number | null>(null);
  useEffect(() => {
    if (!paged || (pageQuery.data && !pageQuery.error)) {
      probed.current = null;
    } else if (tasksReady && probed.current !== authEpoch && needsTaskCapabilityCheck(pageQuery.error, request.status)) {
      probed.current = authEpoch;
      void recheckLiveCapabilities().catch(() => undefined);
    }
  }, [paged, tasksReady, pageQuery.data, pageQuery.error, request.status, authEpoch, recheckLiveCapabilities]);
  const allTasksQuery = useLiveSnapshot(
    'tasks',
    (tasksReady && !paged && !scopedTasks) || (overviewReady && (!compactOverview || summaryCountsDegraded)),
  );
  const filteredQuery = useLiveSnapshot('tasks', tasksReady && !paged && scopedTasks, scope);
  const tasksQuery = paged ? pageQuery : scopedTasks ? filteredQuery : allTasksQuery;
  const rankingsQuery = useLiveSnapshot('rankings', activeTab === 'leaderboard');
  const overviewQuery =
    compactOverview && (!summaryCountsDegraded || (!allTasksQuery.data && !allTasksQuery.error))
      ? summaryQuery
      : allTasksQuery;
  return { activeTab, overviewQuery, tasksQuery, summaryQuery, rankingsQuery };
}

export type MonitorSources = ReturnType<typeof useMonitorSources>;

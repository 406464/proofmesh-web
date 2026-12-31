import { useSearchParams } from 'react-router-dom';
import { useLiveSnapshot } from '@/core/live';
import { useSessionAccess } from '@/core/session';
import { hasExactTaskStatusCounts, parseMonitorTab } from './types';

// The committed route starts the active read in parallel with the UI chunk.
// These hooks stay mounted across tabs, so the last snapshot is available
// immediately on a return visit while the selected view revalidates.
export function useMonitorSources() {
  const [params] = useSearchParams();
  const activeTab = parseMonitorTab(params.get('tab'));
  const { bootstrap, bootstrapReady } = useSessionAccess();
  const compactOverview = bootstrap.live_task_status_counts === true;
  const overviewReady = activeTab === 'overview' && bootstrapReady;
  const summaryQuery = useLiveSnapshot(
    'summary',
    activeTab === 'models' || (overviewReady && compactOverview),
  );
  const summaryCountsDegraded =
    compactOverview && summaryQuery.data !== null && !hasExactTaskStatusCounts(summaryQuery.data.outcomes);
  const tasksQuery = useLiveSnapshot(
    'tasks',
    activeTab === 'tasks' || (overviewReady && (!compactOverview || summaryCountsDegraded)),
  );
  const rankingsQuery = useLiveSnapshot('rankings', activeTab === 'leaderboard');
  const overviewQuery =
    compactOverview && (!summaryCountsDegraded || (!tasksQuery.data && !tasksQuery.error))
      ? summaryQuery
      : tasksQuery;
  return { activeTab, overviewQuery, tasksQuery, summaryQuery, rankingsQuery };
}

export type MonitorSources = ReturnType<typeof useMonitorSources>;

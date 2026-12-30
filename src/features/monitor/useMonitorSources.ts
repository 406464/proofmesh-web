import { useSearchParams } from 'react-router-dom';
import { useLiveSnapshot } from '@/core/live';
import { parseMonitorTab } from './types';

// The committed route starts the active read in parallel with the UI chunk.
// These hooks stay mounted across tabs, so the last snapshot is available
// immediately on a return visit while the selected view revalidates.
export function useMonitorSources() {
  const [params] = useSearchParams();
  const activeTab = parseMonitorTab(params.get('tab'));
  const tasksQuery = useLiveSnapshot('tasks', activeTab === 'overview' || activeTab === 'tasks');
  const summaryQuery = useLiveSnapshot('summary', activeTab === 'models');
  const rankingsQuery = useLiveSnapshot('rankings', activeTab === 'leaderboard');
  return { activeTab, tasksQuery, summaryQuery, rankingsQuery };
}

export type MonitorSources = ReturnType<typeof useMonitorSources>;

/* Monitor: live cluster overview, task progress, models & dispatch, and leaderboard.
 *
 * Privacy rule: public views only render aggregate counters and sanitized labels.
 * Raw `alerts[].message`, `worker_id`, and `online.*.members` are never rendered.
 */

import { useEffect, useId, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import { POLL_INTERVAL_MS } from '@/api/config';
import type { LiveSnapshot } from '@/api/live';
import { SubTabs, subTabPanelProps } from '@/components/ui';
import { formatClock } from '@/core/format';
import { useLiveSnapshot } from '@/core/live';
import { LeaderboardTab } from '@/features/monitor/LeaderboardTab';
import { ModelsTab } from '@/features/monitor/ModelsTab';
import { OverviewTab, alertLabel, taskStatusCounts } from '@/features/monitor/OverviewTab';
import { TasksTab } from '@/features/monitor/TasksTab';
import { MONITOR_TABS, parseMonitorTab, type MonitorTab } from '@/features/monitor/types';
import '@/styles/monitor-join.css';

export { alertLabel, parseMonitorTab, taskStatusCounts, type MonitorTab };

const liveViews = {
  overview: 'tasks',
  tasks: 'tasks',
  models: 'summary',
  leaderboard: 'rankings',
} as const;

export function MonitorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabsId = useId();

  const activeTab = parseMonitorTab(searchParams.get('tab'));
  const { data, error, refresh } = useLiveSnapshot(liveViews[activeTab]);

  useEffect(() => {
    document.title = '集群监控 · ProofMesh';
  }, []);

  const handleTabChange = (next: MonitorTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const tabs = useMemo(() => {
    const taskCount = data?.outcomes?.tasks_total ?? data?.tasks_summary?.length;
    return MONITOR_TABS.map((tab) =>
      tab.id === 'tasks' && typeof taskCount === 'number' ? { ...tab, count: taskCount } : tab,
    );
  }, [data]);

  return (
    <div className="monitor">
      <div className="page-head">
        <h1>集群监控</h1>
        <SyncStatus snapshot={data} failed={Boolean(error)} onRetry={refresh} />
      </div>

      {data?.maintenance ? (
        <p className="notice" role="status">
          Host 正在维护，部分数据可能暂停更新。
        </p>
      ) : null}

      <div className="monitor-tabs">
        <SubTabs
          tabs={tabs}
          value={activeTab}
          onChange={handleTabChange}
          label="监控视图切换"
          idPrefix={tabsId}
        />
      </div>

      <div {...subTabPanelProps(tabsId, activeTab)}>
        {activeTab === 'overview' ? (
          data ? (
            <OverviewTab snapshot={data} />
          ) : error ? (
            <div className="card empty-state" role="alert">
              <p>暂时无法读取集群快照：{errorMessage(error)}</p>
              <button type="button" className="button button-small" onClick={refresh}>
                重试
              </button>
            </div>
          ) : (
            <div className="monitor-grid" aria-busy="true">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="card skeleton-card" />
              ))}
            </div>
          )
        ) : null}

        {activeTab === 'tasks' ? (
          <TasksTab snapshot={data} snapshotLoading={!data && !error} />
        ) : null}

        {activeTab === 'models' ? <ModelsTab snapshot={data} /> : null}

        {activeTab === 'leaderboard' ? <LeaderboardTab snapshot={data} /> : null}
      </div>
    </div>
  );
}

function SyncStatus({
  snapshot,
  failed,
  onRetry,
}: {
  snapshot: LiveSnapshot | null;
  failed: boolean;
  onRetry: () => void;
}) {
  if (!snapshot) {
    return (
      <p className="sync-status" data-state={failed ? 'error' : 'loading'} role="status">
        <span className="pulse" aria-hidden="true" />
        {failed ? '连接失败' : '正在连接 Host…'}
      </p>
    );
  }
  return (
    <p className="sync-status" data-state={failed ? 'stale' : 'live'} role="status">
      <span className="pulse" aria-hidden="true" />
      {failed ? '刷新失败，显示上次数据' : '实时'}
      <span className="dot-sep" aria-hidden="true">·</span>
      更新于 {formatClock(snapshot.runtime?.server_time)}
      <span className="dot-sep" aria-hidden="true">·</span>每 {POLL_INTERVAL_MS / 1000} 秒刷新
      {failed ? (
        <button type="button" className="text-button" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </p>
  );
}

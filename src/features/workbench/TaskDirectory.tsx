/* Task directory landing view (/workbench): search, filters, progress & creation. */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import type { TaskListItem } from '@/api/types';
import { Badge, Pager } from '@/components/ui';
import { formatInteger } from '@/core/format';
import { STATUS_PILLS, type StatusFilter } from './directoryFilters';
import { useDirectoryRestore, useDirectoryView } from './directoryNavigation';
import { taskProgress, taskStatusMeta } from './utils';
import './TaskDirectory.css';

function needsAttention(task: TaskListItem): boolean {
  return (
    (task.needs_replan_nodes ?? 0) > 0
    || (task.paused_count ?? 0) > 0
    || Boolean(task.catalogue_paused)
    || task.dispatch_enabled === false
    || task.dispatch_enabled === 0
  );
}

export interface TaskDirectoryProps {
  tasks: TaskListItem[];
  loading: boolean;
  error: Error | null;
  canCreate: boolean;
  onRefresh: () => void;
  onOpenCreate: () => void;
}

export function TaskDirectory({
  tasks,
  loading,
  error,
  canCreate,
  onRefresh,
  onOpenCreate,
}: TaskDirectoryProps) {
  const directory = useDirectoryView();
  const { filters, view: { query, anchor }, setFilter } = directory;
  const { status, attention: attentionOnly, leased: leasedOnly, sort: order, pageSize } = filters;

  const { filtered, statusCounts, attentionCount } = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      ALL: 0,
      ACTIVE: 0,
      NEEDS_REPLAN: 0,
      PENDING_PROPOSALS: 0,
      MERGED: 0,
      MERGE_FAILED: 0,
      ARCHIVED: 0,
    };
    const needle = query.trim().toLowerCase();
    let attentionCount = 0;
    const rows = tasks.filter((task) => {
      if (leasedOnly && (task.leased_nodes ?? 0) <= 0) return false;
      if (needle && ![
        task.task_id,
        task.module_name,
        task.owner_planner ?? '',
        ...(task.tags ?? []),
        ...(task.solvability_tags ?? []),
      ].join(' ').toLowerCase().includes(needle)) return false;

      // Each count reflects what selecting that option would show while
      // retaining the other filters, including a private in-memory search.
      const matches = status === 'NEEDS_REPLAN' ? (task.needs_replan_nodes ?? 0) > 0
        : status === 'PENDING_PROPOSALS' ? (task.pending_replan_proposals ?? 0) > 0
        : status === 'ALL' || task.status === status;
      const attention = needsAttention(task);
      if (attention && matches) attentionCount += 1;
      if (attentionOnly && !attention) return false;
      counts.ALL += 1;
      if (task.status === 'ACTIVE') counts.ACTIVE += 1;
      else if (task.status === 'MERGED') counts.MERGED += 1;
      else if (task.status === 'MERGE_FAILED') counts.MERGE_FAILED += 1;
      else if (task.status === 'ARCHIVED') counts.ARCHIVED += 1;
      if ((task.needs_replan_nodes ?? 0) > 0) counts.NEEDS_REPLAN += 1;
      if ((task.pending_replan_proposals ?? 0) > 0) counts.PENDING_PROPOSALS += 1;
      return matches;
    });
    if (order !== 'recent') rows.sort((a, b) => {
      const difference = (a.leased_nodes ?? 0) - (b.leased_nodes ?? 0);
      return (order === 'leased-desc' ? -difference : difference) || a.task_id.localeCompare(b.task_id);
    });
    return { filtered: rows, statusCounts: counts, attentionCount };
  }, [tasks, query, status, attentionOnly, leasedOnly, order]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const anchorIndex = anchor ? filtered.findIndex((task) => task.task_id === anchor.taskId) : -1;
  const page = loading || (error && !tasks.length) ? filters.page
    : anchorIndex >= 0 ? Math.floor(anchorIndex / pageSize) + 1 : Math.min(filters.page, pageCount);
  const start = (page - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const { heading, link } = useDirectoryRestore(directory, page, loading);
  const isFiltered = query.trim().length > 0 || status !== 'ALL' || attentionOnly || leasedOnly;

  const clearFilters = () => {
    setFilter({ q: '', status: 'ALL', attention: false, leased: false });
  };

  return (
    <div className="stack wb-directory">
      <div className="page-head wb-head">
        <div>
          <h1 ref={heading} tabIndex={-1}>证明工作台</h1>
          <p className="hint">浏览证明任务、排查证明树与节点状态，或开展协同验证。</p>
        </div>
        <div className="cluster">
          <button type="button" className="button button-small button-quiet" onClick={onRefresh} disabled={loading}>
            {loading ? '刷新中…' : '刷新'}
          </button>
          {canCreate ? (
            <button type="button" className="button button-small button-primary" onClick={onOpenCreate}>
              创建任务
            </button>
          ) : null}
        </div>
      </div>

      <section className="card wb-toolbar-card" aria-label="任务筛选">
        <div className="wb-filter-bar">
          <input
            type="search"
            className="input wb-search-input"
            placeholder="搜索任务 ID、模块名、负责人或标签…"
            aria-label="搜索任务"
            value={query}
            autoComplete="off"
            onChange={(event) => setFilter({ q: event.target.value })}
          />
          <label className="field" style={{ margin: 0 }}>
            <span className="sr-only">任务排序</span>
            <select
              className="select select-small"
              aria-label="任务排序"
              value={order}
              onChange={(event) => {
                const sort = event.target.value;
                setFilter({ sort: sort === 'leased-desc' || sort === 'leased-asc' ? sort : 'recent' });
              }}
            >
              <option value="recent">默认顺序</option>
              <option value="leased-desc">证明中最多</option>
              <option value="leased-asc">证明中最少</option>
            </select>
          </label>
          <div className="wb-filter-groups">
            <div className="wb-pills" role="group" aria-label="按任务状态筛选">
              {STATUS_PILLS.map((pill) => {
                const count = statusCounts[pill.id];
                const active = status === pill.id;
                const isEmpty = pill.id !== 'ALL' && count === 0 && !active;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    className="wb-pill"
                    data-empty={isEmpty ? 'true' : undefined}
                    title={isEmpty ? `当前暂无「${pill.label}」任务` : undefined}
                    aria-pressed={active}
                    onClick={() => setFilter({ status: pill.id })}
                  >
                    <span>{pill.label}</span>
                    <span className="wb-pill-count">{formatInteger(count)}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="wb-pill wb-pill-attention"
              data-empty={attentionCount === 0 && !attentionOnly ? 'true' : undefined}
              title="待重规划、有暂停节点、目录暂停或已停派"
              aria-pressed={attentionOnly}
              onClick={() => setFilter({ attention: !attentionOnly })}
            >
              <span>需关注</span>
              <span className="wb-pill-count">{formatInteger(attentionCount)}</span>
            </button>
          </div>
          <label className="cluster" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={leasedOnly}
              onChange={(event) => setFilter({ leased: event.target.checked })}
            />
            仅显示证明中的任务
          </label>
        </div>
      </section>

      {error && tasks.length > 0 ? (
        <div className="stale-banner" role="status">
          <span>任务目录刷新失败，显示上次成功读取的数据。</span>
          <button type="button" className="text-button" onClick={onRefresh}>重试</button>
        </div>
      ) : null}

      {error && tasks.length === 0 ? (
        <section className="card empty-state" role="alert">
          <p>暂时无法读取任务目录：{errorMessage(error)}</p>
          <button type="button" className="button button-small" onClick={onRefresh}>
            重试
          </button>
        </section>
      ) : loading && tasks.length === 0 ? (
        <div className="wb-task-grid" aria-busy="true">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="card skeleton-card" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <section className="card empty">
          <p>{isFiltered ? '没有匹配当前筛选条件的任务' : '暂无证明任务'}</p>
          {isFiltered ? (
            <button
              type="button"
              className="button button-small button-quiet"
              onClick={clearFilters}
            >
              清除筛选
            </button>
          ) : null}
        </section>
      ) : (
        <>
          <div className="wb-results-bar">
            <p className="hint" aria-live="polite">
              显示 {start + 1}–{start + visible.length} / 共 {formatInteger(filtered.length)} 项任务
            </p>
            {isFiltered ? (
              <button type="button" className="text-button" onClick={clearFilters}>清除筛选</button>
            ) : null}
          </div>
          <ul className="wb-task-grid" aria-label="任务列表">
            {visible.map((task) => {
              const meta = taskStatusMeta(task.status);
              const progress = taskProgress(task);
              const pausedCount = task.paused_count ?? 0;
              const openCount = task.open_nodes ?? 0;
              const leasedCount = task.leased_nodes ?? 0;
              const verifyingCount = typeof task.verifying_nodes === 'number' ? task.verifying_nodes : 0;
              const replanCount = task.needs_replan_nodes ?? 0;
              const pendingProposals = task.pending_replan_proposals ?? 0;
              const dispatchOff = task.dispatch_enabled === false || task.dispatch_enabled === 0;
              const attention = needsAttention(task);

              return (
                <li key={task.task_id} className="wb-task-item">
                  <article className={`card wb-task-card${attention ? ' is-attention' : ''}`}>
                    <div className="wb-task-top">
                      <h2 className="wb-task-title">
                        <Link
                          className="wb-task-link"
                          ref={anchor?.taskId === task.task_id ? link : undefined}
                          to={`/workbench/${encodeURIComponent(task.task_id)}`}
                          state={directory.directoryState}
                          onClick={(event) => directory.openTask(event, task.task_id)}
                        >
                          {task.module_name || task.task_id}
                        </Link>
                      </h2>
                      <div className="wb-task-badges">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {task.catalogue_paused ? <Badge tone="pit">目录暂停</Badge> : null}
                        {dispatchOff ? <Badge tone="muted">已停派</Badge> : null}
                      </div>
                    </div>

                    <div className="wb-task-subline">
                      <span className="wb-mono wb-task-id">{task.task_id}</span>
                      {typeof task.priority === 'number' ? <span>优先级 {formatInteger(task.priority)}</span> : null}
                      {task.owner_planner ? <span>负责 {task.owner_planner}</span> : null}
                    </div>

                    <div className="wb-progress-row">
                      <div className="wb-progress-meta">
                        <span>验证进度</span>
                        <span className="wb-mono">
                          {formatInteger(progress.verified)} / {formatInteger(progress.total)} ({progress.pct}%)
                        </span>
                      </div>
                      <div
                        className="wb-progress-track"
                        role="progressbar"
                        aria-valuenow={progress.pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${task.module_name || task.task_id} 的叶子验证进度`}
                      >
                        <span className="wb-progress-fill" style={{ width: `${progress.pct}%` }} />
                      </div>
                    </div>

                    <div className="wb-task-metrics">
                      <span>待认领 {formatInteger(openCount)}</span>
                      <span>证明中 {formatInteger(leasedCount)}</span>
                      {verifyingCount > 0 ? <span>核验中 {formatInteger(verifyingCount)}</span> : null}
                      {replanCount > 0 ? <span className="wb-metric-warn">待重规划 {formatInteger(replanCount)}</span> : null}
                      {pendingProposals > 0 ? <span className="wb-metric-warn">待审提案 {formatInteger(pendingProposals)}</span> : null}
                      {pausedCount > 0 ? <span className="wb-metric-warn">暂停 {formatInteger(pausedCount)}</span> : null}
                    </div>

                    <div className="wb-task-foot">
                      {task.tags?.length ? (
                        <div className="cluster wb-task-tags">
                          {task.tags.map((tag) => (
                            <span key={tag} className="wb-chip">
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : <span />}
                      <span className="wb-task-open" aria-hidden="true">查看证明树 →</span>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
          {filtered.length > 0 ? (
            <Pager
              page={page}
              pageCount={pageCount}
              total={filtered.length}
              pageSize={pageSize}
              onPage={(page) => setFilter({ page })}
              onPageSize={(pageSize) => setFilter({ pageSize })}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/core/session';
import { MonitorPage } from '../src/pages/MonitorPage';
import { mockHost, sampleSnapshot, type Route } from './helpers';

const page = (n: number) => `/api/cluster/live?public=1&view=task_page&page=${n}&limit=50`;
const full = '/api/cluster/live?public=1&omit=leaderboards';
const rows = Array.from({ length: 51 }, (_, i) => ({
  task_id: `task-${i + 1}`, status: i === 50 ? 'MERGED' : 'ACTIVE', owner_planner: 'secret-owner',
}));

function reply(n: number, scope = rows, status?: string) {
  const counts: Record<string, number> = { ALL: scope.length };
  for (const row of scope) counts[row.status] = (counts[row.status] ?? 0) + 1;
  const matches = status ? scope.filter(row => row.status === status) : scope;
  return { body: {
    outcomes: { tasks_total: 998 },
    tasks_summary_filtered: true,
    tasks_summary: matches.slice((n - 1) * 50, n * 50),
    tasks_page: { page: n, limit: 50, total: matches.length, status_counts: counts },
  } };
}

function open(routes: Record<string, Route>, path = '/monitor?tab=tasks') {
  const { calls } = mockHost({
    '/api/web/bootstrap': { body: { github_enabled: false, live_task_pages: true } },
    [page(1)]: reply(1),
    [page(2)]: reply(2),
    ...routes,
  });
  render(<MemoryRouter initialEntries={[path]}><SessionProvider><MonitorPage /></SessionProvider></MemoryRouter>);
  return () => calls.map(({ path }) => path).filter(path => path.startsWith('/api/cluster/live') || path.startsWith('/api/tasks'));
}

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); });

describe('anonymous live task pages', () => {
  it('requests one page at a time and keeps global and scoped counts distinct', async () => {
    const merged = page(1) + '&status=MERGED';
    const requests = open({ [merged]: reply(1, rows, 'MERGED') });
    expect(await screen.findByText('task-50')).toBeVisible();
    expect(screen.queryByText('task-51')).toBeNull();
    expect(screen.getByRole('tab', { name: /任务进度/ })).toHaveTextContent('998');
    expect(screen.getByRole('button', { name: /已合并/ })).toHaveTextContent('1');
    expect(requests()).toEqual([page(1)]);
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(await screen.findByText('task-51')).toBeVisible();
    expect(screen.queryByText('task-1')).toBeNull();
    expect(screen.queryByText(/secret-owner/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /已合并/ }));
    await waitFor(() => expect(requests()).toEqual([page(1), page(2), merged]));
    expect(await screen.findByText(/第 1 \/ 1 页/)).toBeVisible();
  });

  it('resets to the first page on topic changes and respects an empty scope', async () => {
    const scoped = page(1) + '&topic=erdos';
    const requests = open({ [scoped]: reply(1, []) }, '/monitor?tab=tasks&task_page=2');
    expect(await screen.findByText('task-51')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Erdős' }));
    expect(await screen.findByText('暂无任务')).toBeVisible();
    expect(requests()).toEqual([page(2), scoped]);
  });

  it('loads the full scope for cross-page search only on request', async () => {
    const requests = open({ [full]: { body: { ...sampleSnapshot(), tasks_summary: rows } } });
    fireEvent.click(await screen.findByRole('button', { name: /加载全部/ }));
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'task-51' } });
    expect(await screen.findByText('task-51')).toBeVisible();
    expect(requests()).toContain(full);
    fireEvent.click(screen.getByRole('button', { name: /返回分页/ }));
    expect(await screen.findByText('task-1')).toBeVisible();
  });

  it.each([reply(1), { status: 503, body: {} }])('never falls back to full reads after a wrong or failed page %#', async bad => {
    const requests = open({ [page(2)]: bad });
    fireEvent.click(await screen.findByRole('button', { name: '下一页' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/分页/);
    expect(screen.queryByText('task-1')).toBeNull();
    expect(requests()).toEqual([page(1), page(2)]);
  });

  it('recovers when the requested last page disappears', async () => {
    const fewer = rows.slice(0, 50);
    const requests = open({ [page(2)]: reply(2, fewer), [page(1)]: reply(1, fewer) }, '/monitor?tab=tasks&task_page=2');
    expect(await screen.findByText('task-1')).toBeVisible();
    expect(requests()).toEqual([page(2), page(1)]);
  });

  it.each([false, true])('retains legacy snapshots for older Hosts and signed-in users (connected=%s)', async connected => {
    const path = connected ? '/api/cluster/live?omit=leaderboards' : full;
    const requests = open({
      '/api/web/bootstrap': { body: connected
        ? { github_enabled: true, github_bound: true, github_username: 'user', live_task_pages: true }
        : { github_enabled: false } },
      '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'bob' } },
      [path]: { body: sampleSnapshot() },
    });
    expect(await screen.findByText('L-a')).toBeVisible();
    expect(requests()).toEqual([path]);
  });
});

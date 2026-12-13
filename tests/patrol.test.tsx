/* Patrol queue page contract tests (issue #642 slice 3).
 *
 * Pins the frontend half of the patrol contract: the queue renders in the
 * order the Host returns (sorting is a Host responsibility), the digest
 * respects review states, review conclusions go through the review endpoint
 * behind the planner/admin gate, and an un-enabled patrol route group (404 /
 * 503) degrades to an empty state instead of an error storm.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PatrolCandidate, PatrolDigest } from '../src/api/types';
import { ConfirmProvider, ToastProvider } from '../src/components/ui';
import { SessionProvider, writeStoredToken } from '../src/core/session';
import { PatrolPage } from '../src/pages/PatrolPage';
import { mockHost, type Route as MockRoute } from './helpers';

function renderPatrol(initialEntry = '/patrol') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SessionProvider>
        <ToastProvider>
          <ConfirmProvider>
            <Routes>
              <Route path="/patrol" element={<PatrolPage />} />
            </Routes>
          </ConfirmProvider>
        </ToastProvider>
      </SessionProvider>
    </MemoryRouter>,
  );
}

function makeCandidate(over: Partial<PatrolCandidate> = {}): PatrolCandidate {
  return {
    task_id: 'L-alpha',
    node_id: '',
    status_class: 'goldbach_proved',
    statement: 'theorem erdos_p953_area : area_bound R := by exact classical.area_bound',
    merged_source: 'proofs/erdos_p953.lean',
    merge_version: 2,
    depends_on: [],
    first_seen_at: 1733900000,
    last_seen_at: 1734000000,
    seen_count: 2,
    status_history: [{ status: 'goldbach_proved', at: 1733900000 }],
    review_state: 'pending',
    review_note: '',
    reviewed_at: null,
    ...over,
  };
}

/* Host order is deliberately NOT importance order: the page must render the
 * array as-is and never re-sort client-side. */
const SAMPLE_CANDIDATES: PatrolCandidate[] = [
  makeCandidate({
    task_id: 'L-gamma',
    status_class: 'preflight_passed',
    statement: 'theorem gamma_case : gamma := by exact trivial',
    merged_source: null,
    merge_version: null,
    review_state: 'reviewed',
    seen_count: 3,
  }),
  makeCandidate(),
  makeCandidate({
    task_id: 'L-beta',
    node_id: 'n-1',
    status_class: 'merged',
    statement: 'lemma beta_bound : beta := by exact trivial',
    seen_count: 1,
    first_seen_at: 1734000000,
  }),
];

const SAMPLE_DIGEST: PatrolDigest = {
  counts: { pending: 7, reviewed: 3, literature_covered: 0, needs_recheck: 1, hold_publication: 0 },
  alerts: [SAMPLE_CANDIDATES[1]],
  upgrades: [
    { task_id: 'L-beta', node_id: 'n-1', from: 'preflight_passed', to: 'merged', at: 1734000000 },
  ],
};

function patrolRoutes(
  role: 'admin' | 'verifier',
  extra: Record<string, MockRoute> = {},
): Record<string, MockRoute> {
  const healthMap = {
    admin: { ok: true, role: 'admin', roles: ['admin', 'planner'], member_id: 'ada' },
    verifier: { ok: true, role: 'verifier', roles: ['verifier'], member_id: 'vera' },
  };
  return {
    'GET /api/web/bootstrap': { body: { github_enabled: false, tokenless_workbench: false } },
    'GET /api/health': { body: healthMap[role] },
    ...extra,
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PatrolPage · queue rendering', () => {
  it('renders candidates in Host order with status and review badges', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    const first = await screen.findByText('L-gamma');
    expect(first).toBeInTheDocument();

    const rows = document.querySelectorAll('.patrol-row');
    expect(rows).toHaveLength(3);
    /* Host order preserved: no client-side re-sort. */
    expect(within(rows[0] as HTMLElement).getByText('L-gamma')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('预检通过')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('L-alpha')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('Goldbach 已证')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('L-beta / n-1')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('已合并')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('已复核')).toBeInTheDocument();
  });

  it('renders digest counts, alert count and status upgrades', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    const heading = await screen.findByText('待复核摘要');
    const panel = heading.closest('section') as HTMLElement;
    expect(within(panel).getByText('7')).toBeInTheDocument();
    expect(within(panel).getByText('3')).toBeInTheDocument();
    expect(within(panel).getByText('1')).toBeInTheDocument();
    expect(within(panel).getByText(/预检通过 → 已合并/)).toBeInTheDocument();
    expect(within(panel).getByText(/新增高影响提醒 1 条/)).toBeInTheDocument();
  });
});

describe('PatrolPage · role boundaries', () => {
  it('hides review and run controls for verifier-only credentials', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    expect(await screen.findByText('L-gamma')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: '记录审阅' })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '立即巡检' })).not.toBeInTheDocument();
  });

  it('surfaces a 403 message when the review endpoint rejects the caller', async () => {
    writeStoredToken('tok-admin');
    mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
        'POST /api/patrol/candidates/review': { status: 403, body: { error: '需要维护者角色' } },
      }),
    );

    renderPatrol();
    const [firstReviewButton] = await screen.findAllByRole('button', { name: '记录审阅' });
    fireEvent.click(firstReviewButton);
    fireEvent.click(screen.getByRole('button', { name: '记录结论' }));
    expect(await screen.findByText('需要维护者角色')).toBeInTheDocument();
  });
});

describe('PatrolPage · review flow', () => {
  it('records a review conclusion and refetches the queue', async () => {
    writeStoredToken('tok-admin');
    const { calls } = mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
        'POST /api/patrol/candidates/review': {
          body: { ok: true, task_id: 'L-gamma', node_id: '', review_state: 'reviewed', reviewed_at: 1734000100 },
        },
      }),
    );

    renderPatrol();
    const [firstReviewButton] = await screen.findAllByRole('button', { name: '记录审阅' });
    fireEvent.click(firstReviewButton);
    fireEvent.click(screen.getByRole('button', { name: '记录结论' }));

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/patrol/candidates/review' &&
            (call.body as { task_id?: string }).task_id === 'L-gamma',
        ),
      ).toBe(true);
    });
    expect(await screen.findByText('审阅结论已记录')).toBeInTheDocument();
    await waitFor(() => {
      expect(calls.filter((call) => call.path === '/api/patrol/candidates').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('runs a manual patrol and reports the run summary', async () => {
    writeStoredToken('tok-admin');
    const { calls } = mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
        'POST /api/patrol/run': {
          body: { total: 3, new_candidates: [SAMPLE_CANDIDATES[1]], reappeared: 2, status_upgrades: [] },
        },
      }),
    );

    renderPatrol();
    fireEvent.click(await screen.findByRole('button', { name: '立即巡检' }));
    expect(
      await screen.findByText(/巡检完成：共 3 条候选，新增 1，重见 2，状态升级 0/),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/patrol/run')).toBe(true);
  });
});

describe('PatrolPage · degraded Host', () => {
  it('shows an empty state when the patrol route group is not enabled (404)', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { status: 404, body: { error: 'not found' } },
        'GET /api/patrol/digest': { status: 404, body: { error: 'not found' } },
      }),
    );

    renderPatrol();
    expect(await screen.findByText('巡检路由未启用')).toBeInTheDocument();
    expect(screen.queryByText(/队列加载失败/)).not.toBeInTheDocument();
  });

  it('shows the same empty state on 503 while the Host is unwired', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { status: 503, body: { error: 'unavailable' } },
        'GET /api/patrol/digest': { status: 503, body: { error: 'unavailable' } },
      }),
    );

    renderPatrol();
    expect(await screen.findByText('巡检路由未启用')).toBeInTheDocument();
  });
});

describe('PatrolPage · auth gate and state isolation (#99 review)', () => {
  it('shows a sign-in prompt for anonymous visitors without error or empty state', async () => {
    // No stored token: session.connected stays false, so the page must not
    // render a 401 error notice or the empty-state card alongside anything.
    mockHost(patrolRoutes('verifier'));
    renderPatrol();
    await waitFor(() => {
      expect(screen.getByText('需要登录')).toBeInTheDocument();
    });
    expect(screen.queryByText(/队列加载失败/)).toBeNull();
    expect(screen.queryByText(/暂无巡检候选/)).toBeNull();
  });

  it('keeps the error notice and the empty state mutually exclusive', async () => {
    writeStoredToken('tok-verifier');
    mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { status: 500, body: { error: 'boom' } },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );
    renderPatrol();
    expect(await screen.findByText(/队列加载失败/)).toBeInTheDocument();
    expect(screen.queryByText(/暂无巡检候选/)).toBeNull();
  });

  it('opens the review dialog on the candidate current state, not a reset default', async () => {
    writeStoredToken('tok-admin');
    mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': {
          body: [makeCandidate({ task_id: 'L-need', review_state: 'needs_recheck' })],
        },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );
    renderPatrol();
    fireEvent.click(await screen.findByRole('button', { name: '记录审阅' }));
    expect(screen.getByLabelText('审阅结论')).toHaveValue('needs_recheck');
  });
});

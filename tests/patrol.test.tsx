/* Patrol queue page contract tests (issue #642 slice 3).
 *
 * Pins the frontend half of the patrol contract: the queue renders in the
 * order the Host returns (sorting is a Host responsibility), the digest
 * respects review states, review conclusions go through the review endpoint
 * behind the planner/admin gate, and an un-enabled patrol route group (404 /
 * 503) degrades to an empty state instead of an error storm.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PatrolCandidate, PatrolDigest } from '../src/api/types';
import { ConfirmProvider, ToastProvider } from '../src/components/ui';
import { SessionProvider, readStoredToken, writeStoredToken } from '../src/core/session';
import { clearPatrolCache, PatrolPage } from '../src/pages/PatrolPage';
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
    has_merged_source: true,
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
    has_merged_source: false,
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
  role: 'admin' | 'verifier' | 'prover',
  extra: Record<string, MockRoute> = {},
): Record<string, MockRoute> {
  const healthMap = {
    admin: { ok: true, role: 'admin', roles: ['admin', 'planner'], member_id: 'ada' },
    verifier: { ok: true, role: 'verifier', roles: ['verifier'], member_id: 'vera' },
    prover: { ok: true, role: 'prover', roles: ['prover'], member_id: 'ada' },
  };
  return {
    'GET /api/web/bootstrap': { body: { github_enabled: false, tokenless_workbench: false } },
    'GET /api/health': { body: healthMap[role] },
    ...extra,
  };
}

beforeEach(() => {
  localStorage.clear();
  clearPatrolCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PatrolPage · queue rendering', () => {
  it('renders candidates in Host order with status and review badges', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      patrolRoutes('prover', {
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
    writeStoredToken('tok-prover');
    mockHost(
      patrolRoutes('prover', {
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

  it('forwards the filter dropdowns as queue query params', async () => {
    // #99 review round 2 (non-blocking): pin that the dropdowns actually
    // reach the wire as review_state / status_class query params.
    writeStoredToken('tok-prover');
    const { calls } = mockHost(
      patrolRoutes('prover', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    await screen.findByText('L-gamma');
    fireEvent.change(screen.getByLabelText(/审阅状态/), { target: { value: 'reviewed' } });
    fireEvent.change(screen.getByLabelText(/状态类别/), { target: { value: 'merged' } });
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.method === 'GET' &&
            call.path.startsWith('/api/patrol/candidates?') &&
            call.path.includes('review_state=reviewed') &&
            call.path.includes('status_class=merged'),
        ),
      ).toBe(true);
    });
  });

  it('shows the cached queue on remount while its first request revalidates', async () => {
    writeStoredToken('tok-prover');
    const routes = patrolRoutes('prover', {
      'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
      'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
    });
    mockHost(routes);
    const first = renderPatrol();
    await screen.findByText('L-gamma');
    first.unmount();

    const remountHost = mockHost(routes);
    let releaseCandidates = () => {};
    const candidatesGate = new Promise<void>((resolve) => {
      releaseCandidates = resolve;
    });
    const originalFetch = remountHost.fetchMock;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes('/api/patrol/candidates')) await candidatesGate;
        return originalFetch(input, init);
      }),
    );

    renderPatrol();
    expect(await screen.findByText('L-gamma')).toBeInTheDocument();
    expect(screen.queryByText('暂无巡检候选')).toBeNull();

    await act(async () => {
      releaseCandidates();
      await Promise.resolve();
    });
  });
});

describe('PatrolPage · role boundaries', () => {
  it('waits for /api/health before firing verifier-only-gated reads', async () => {
    writeStoredToken('tok-verifier');
    let resolveHealth!: (response: Response) => void;
    const pendingHealth = new Promise<Response>((resolve) => {
      resolveHealth = resolve;
    });
    const calls: string[] = [];
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(url.pathname + url.search);
      if (url.pathname === '/api/web/bootstrap') {
        return json({ github_enabled: false, tokenless_workbench: false });
      }
      if (url.pathname === '/api/health') return pendingHealth;
      if (url.pathname.startsWith('/api/patrol/')) return json([]);
      return json({});
    }));

    renderPatrol();
    await waitFor(() => expect(calls).toContain('/api/health'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls.some((path) => path.startsWith('/api/patrol/'))).toBe(false);

    resolveHealth(json({ ok: true, role: 'verifier', roles: ['verifier'], member_id: 'vera' }));
    expect(await screen.findByText(/不对验证者专属凭据开放/)).toBeInTheDocument();
    expect(calls.some((path) => path.startsWith('/api/patrol/'))).toBe(false);
  });

  it('waits for delayed /api/health and then loads the queue for normal members', async () => {
    writeStoredToken('tok-prover');
    let resolveHealth!: (response: Response) => void;
    const pendingHealth = new Promise<Response>((resolve) => {
      resolveHealth = resolve;
    });
    const calls: string[] = [];
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(url.pathname + url.search);
      if (url.pathname === '/api/web/bootstrap') {
        return json({ github_enabled: false, tokenless_workbench: false });
      }
      if (url.pathname === '/api/health') return pendingHealth;
      if (url.pathname === '/api/patrol/candidates') return json(SAMPLE_CANDIDATES);
      if (url.pathname === '/api/patrol/digest') return json(SAMPLE_DIGEST);
      return json({});
    }));

    renderPatrol();
    await waitFor(() => expect(calls).toContain('/api/health'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls.some((path) => path.startsWith('/api/patrol/'))).toBe(false);

    resolveHealth(json({ ok: true, role: 'prover', roles: ['prover'], member_id: 'ada' }));
    expect(await screen.findByText('L-gamma')).toBeInTheDocument();
    expect(calls.some((path) => path.startsWith('/api/patrol/'))).toBe(true);
  });

  it('shows a recoverable card on /api/health 500 and retries into the queue', async () => {
    writeStoredToken('tok-prover');
    let failures = 1;
    const { calls } = mockHost(
      patrolRoutes('prover', {
        'GET /api/health': () => {
          if (failures > 0) {
            failures -= 1;
            return { status: 500, body: { error: 'health unavailable' } };
          }
          return { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'ada' } };
        },
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    expect(await screen.findByRole('heading', { name: '身份校验失败' })).toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith('/api/patrol/'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '重试校验' }));
    expect(await screen.findByText('L-gamma')).toBeInTheDocument();
  });

  it('shows the 401 recovery card on /api/health and can clear the stored token', async () => {
    writeStoredToken('tok-expired');
    const { calls } = mockHost(
      patrolRoutes('prover', {
        'GET /api/health': { status: 401, body: { error: 'token expired' } },
      }),
    );

    renderPatrol();
    expect(await screen.findByRole('heading', { name: '身份鉴权失效' })).toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith('/api/patrol/'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '清理令牌' }));
    await waitFor(() => expect(readStoredToken()).toBe(''));
    expect(await screen.findByRole('heading', { name: '需要登录' })).toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith('/api/patrol/'))).toBe(false);
  });

  it('shows a role notice and fires no queue queries for verifier-only credentials', async () => {
    // #99 review round 2: the Host answers 403 to verifier-only reads, so the
    // page must show a clean role notice instead of firing doomed requests.
    writeStoredToken('tok-verifier');
    const { calls } = mockHost(
      patrolRoutes('verifier', {
        'GET /api/patrol/candidates': { body: SAMPLE_CANDIDATES },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
      }),
    );

    renderPatrol();
    expect(await screen.findByText(/不对验证者专属凭据开放/)).toBeInTheDocument();
    expect(screen.queryByText('L-gamma')).toBeNull();
    expect(calls.some((call) => call.path.startsWith('/api/patrol/'))).toBe(false);
  });

  it('hides review and run controls for prover members', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      patrolRoutes('prover', {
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

  it('submits a real conclusion when the dialog opens on a pending candidate', async () => {
    // #99 review round 2 regression: 'pending' is not reviewable — the dialog
    // must default to a real option and never post 'pending'.
    writeStoredToken('tok-admin');
    const { calls } = mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': { body: [makeCandidate({ review_state: 'pending' })] },
        'GET /api/patrol/digest': { body: SAMPLE_DIGEST },
        'POST /api/patrol/candidates/review': {
          body: { ok: true, task_id: 'L-alpha', node_id: '', review_state: 'reviewed', reviewed_at: 1734000100 },
        },
      }),
    );

    renderPatrol();
    fireEvent.click(await screen.findByRole('button', { name: '记录审阅' }));
    expect(screen.getByLabelText('审阅结论')).toHaveValue('reviewed');
    fireEvent.click(screen.getByRole('button', { name: '记录结论' }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/patrol/candidates/review' &&
            (call.body as { state?: string }).state === 'reviewed',
        ),
      ).toBe(true);
    });
  });
});

describe('PatrolPage · degraded Host', () => {
  it('shows an empty state and hides the run button when the route group is off (404)', async () => {
    writeStoredToken('tok-admin');
    mockHost(
      patrolRoutes('admin', {
        'GET /api/patrol/candidates': { status: 404, body: { error: 'not found' } },
        'GET /api/patrol/digest': { status: 404, body: { error: 'not found' } },
      }),
    );

    renderPatrol();
    expect(await screen.findByText('巡检路由未启用')).toBeInTheDocument();
    expect(screen.queryByText(/队列加载失败/)).not.toBeInTheDocument();
    // #99 review round 2: no run button while the route group is off.
    expect(screen.queryByRole('button', { name: '立即巡检' })).not.toBeInTheDocument();
  });

  it('shows the same empty state on 503 while the Host is unwired', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      patrolRoutes('prover', {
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
    // render a 401 error notice or the empty-state card alongside anything,
    // and it must fire no patrol requests at all (#99 review round 2).
    const { calls } = mockHost(patrolRoutes('verifier'));
    renderPatrol();
    await waitFor(() => {
      expect(screen.getByText('需要登录')).toBeInTheDocument();
    });
    expect(screen.queryByText(/队列加载失败/)).toBeNull();
    expect(screen.queryByText(/暂无巡检候选/)).toBeNull();
    expect(calls.some((call) => call.path.startsWith('/api/patrol/'))).toBe(false);
  });

  it('keeps the error notice and the empty state mutually exclusive', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      patrolRoutes('prover', {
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

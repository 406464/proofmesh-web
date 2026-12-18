import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { readStoredToken, writeStoredToken } from '../src/core/session';
import type { ResearchProjectCatalog } from '../src/api/types';
import { mockHost } from './helpers';

const project = {
  project_id: 'parity-725',
  display_name: 'ProofMesh #725 · Parity-Lab 1218',
  status: 'active' as const,
  version: '2026-12-18',
  summary: '围绕强哥德巴赫猜想的两条工程主线。',
  directions: [
    { id: 'A', label: '大规模组合搜索，绕过奇偶墙', description: '反向拆出条件。' },
    { id: 'B', label: '发明工具，正面突破奇偶墙', description: '寻找共同缺口。' },
  ],
  maintainers: ['ProofMesh 维护者'],
  cost_hint: '默认手动单次参与。',
  acceptance: ['先核对权限'],
  recent_results: ['阶段一只读检查'],
  binding_status: 'configured' as const,
  binding_note: '任务已按服务端配置关联；可见性、资格、预算与租约仍以原任务页为准。',
  task_bindings: [
    {
      task_id: 'L-task-a',
      node_scope: ['peak_mid_remote'],
      authorization_source: 'test-fixture',
      allowed_work_types: ['exploration', 'proof'],
      max_concurrent: 1,
      enabled: true,
    },
  ],
  claimable_count: null,
  work_count_status: 'not_evaluated' as const,
  scope_note: '本接口只读。',
};

const catalog: ResearchProjectCatalog = {
  schema_version: 1,
  read_only: true,
  catalog_version: ['2026-12-18'],
  projects: [project],
};

function authRoutes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/web/bootstrap': { body: { github_enabled: false, tokenless_workbench: false } },
    'GET /api/health': {
      body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'ada', version: '3.3.0' },
    },
    'GET /api/runtime': { body: { github_login: false, version: '3.3.0' } },
    'GET /api/research/projects': { body: catalog },
    ...extra,
  };
}

function renderProjects() {
  window.history.pushState({}, '', '/projects');
  return render(<App />);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ProjectsPage #725 entry', () => {
  it('shows the project card and keeps follow scoped to the browser/member', async () => {
    writeStoredToken('tok-prover');
    const { calls } = mockHost(authRoutes());
    renderProjects();
    expect(await screen.findByRole('heading', { name: '研究项目 / #725' })).toBeInTheDocument();
    expect(await screen.findByText('研究方向')).toBeInTheDocument();
    expect(screen.getByText('ProofMesh #725 · Parity-Lab 1218')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'L-task-a' })).toHaveAttribute(
      'href',
      '/workbench/L-task-a',
    );
    expect(screen.getByText(/可领数与资格尚未评估/)).toBeInTheDocument();
    const before = calls.filter((call) => call.path === '/api/research/projects').length;
    const followStorage = `proofmesh:research-projects:follow:${window.location.host}:ada`;
    const current = localStorage.getItem(followStorage);
    expect(current).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关注' }));
    await waitFor(() => expect(localStorage.getItem(followStorage)).toContain('parity-725'));
    expect(calls.filter((call) => call.path === '/api/research/projects').length).toBe(before);
    expect(readStoredToken()).toBe('tok-prover');
    fireEvent.click(screen.getByRole('button', { name: '取消关注' }));
    await waitFor(() => expect(localStorage.getItem(followStorage)).not.toContain('parity-725'));
  });

  it('does not call the project endpoint anonymously and renders the login gate', async () => {
    const { calls } = mockHost(authRoutes());
    renderProjects();
    expect(await screen.findByRole('heading', { name: '研究项目 / #725' })).toBeInTheDocument();
    expect(await screen.findByText('登录后进入证明工作台')).toBeInTheDocument();
    expect(calls.some((call) => call.path === '/api/research/projects')).toBe(false);
  });

  it('shows pending when the server has no task binding and never fabricates a claimable count', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      authRoutes({
        'GET /api/research/projects': {
          body: {
            ...catalog,
            projects: [
              {
                ...project,
                binding_status: 'pending',
                binding_note: '尚未配置经批准的任务绑定；请等待维护者关联。',
                task_bindings: [],
              },
            ],
          },
        },
      }),
    );
    renderProjects();
    expect(await screen.findByText('待关联')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'L-task-a' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('可领数：');
  });

  it('shows a retryable degraded state when the project service fails', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      authRoutes({
        'GET /api/research/projects': { status: 503, body: { error: 'project service unavailable' } },
      }),
    );
    renderProjects();
    expect(await screen.findByRole('heading', { name: '项目服务暂不可用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新读取' })).toBeInTheDocument();
  });

  it('shows visible bound work without offering an unauthorized claim action', async () => {
    writeStoredToken('tok-prover');
    mockHost(authRoutes());
    renderProjects();
    expect(await screen.findByRole('link', { name: 'L-task-a' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /认领|领取|自动/ })).not.toBeInTheDocument();
    expect(screen.getByText(/可见性、资格、预算与租约仍以原任务页为准/)).toBeInTheDocument();
  });

  it('shows an explicit empty state when the server returns no visible project', async () => {
    writeStoredToken('tok-prover');
    mockHost(
      authRoutes({
        'GET /api/research/projects': {
          body: { schema_version: 1, read_only: true, catalog_version: [], projects: [] },
        },
      }),
    );
    renderProjects();
    expect(await screen.findByText('当前没有可见的研究项目')).toBeInTheDocument();
  });
});

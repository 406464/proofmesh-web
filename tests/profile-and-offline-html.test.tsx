import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { AccountPointsDetails, CreditMember, Leaderboard, PublicContributorProfile } from '../src/api/types';
import { buildOwnerProfileView, defaultProfileCustomization } from '../src/core/profile';
import { buildOfflineProfileHtml, offlineProfileFilename } from '../src/core/profileExport';
import { writeStoredToken } from '../src/core/session';
import { mockHost, sampleSnapshot, type Route } from './helpers';

const FIXED_NOW = 1_798_700_000; // 2026-12-31

function memberRow(member: string, overrides: Partial<CreditMember> = {}): CreditMember {
  return {
    member,
    online: true,
    total_score: 88.5,
    share_pct: 32.4,
    verified_leaves: 14,
    accepted_decompositions: 3,
    assisted_handoffs: 1,
    research_events: 0,
    active_minutes: 180,
    verify_calls: 22,
    research_self_reported_tokens: 0,
    self_reported_tokens: 120_000,
    ...overrides,
  };
}

function sampleLeaderboard(members: CreditMember[]): Leaderboard {
  return {
    scoring_source: 'proofmesh-points',
    tasks_total: 20,
    tasks_merged: 8,
    members,
    scoring_formula: 'dynamic pool',
    historical_available: true,
  };
}

function samplePoints(memberId: string): AccountPointsDetails {
  return {
    member_id: memberId,
    breakdown: { proof: 72.5, decomposition: 16 },
    entries: [
      { task_id: 'L-goldbach-01', node_id: 'n-root', source: 'proof', score: 42.5, settled_at: FIXED_NOW - 86_400 },
      { task_id: 'L-prime-09', node_id: 'n-lemma-2', source: 'decomposition', score: 16, settled_at: FIXED_NOW - 12 * 86_400 },
    ],
    daily: [
      { day: '2026-12-30', score: 42.5 },
      { day: '2026-12-28', score: 30 },
      { day: '2026-12-19', score: 16 },
    ],
  };
}

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(<App />);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  delete window.__PROOFMESH_CONFIG__;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.__PROOFMESH_CONFIG__;
});

describe('contributor profile page, editing, privacy & leaderboard entry (#347)', () => {
  it('defaults to private, persists customized profile & featured achievements across reload, and switches 7d/30d trend', async () => {
    writeStoredToken('tok-secret-ada-999');
    const setupHost = () =>
      mockHost({
        'GET /api/web/bootstrap': {
          body: {
            github_enabled: false,
            github_username: null,
            github_bound: false,
            installer_origin: null,
            capabilities: ['member_points'],
          },
        },
        '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'ada' } },
        '/api/leaderboard': { body: sampleLeaderboard([memberRow('ada')]) },
        '/api/me/points': { body: samplePoints('ada') },
      });

    setupHost();
    const first = renderAt('/profile');

    expect(await screen.findByRole('heading', { level: 1, name: '个人主页' })).toBeInTheDocument();
    expect(await screen.findByText('88.5')).toBeInTheDocument();
    expect(screen.getByText('仅本人可见')).toBeInTheDocument();

    const publicToggle = screen.getByLabelText(/公开个人主页/) as HTMLInputElement;
    expect(publicToggle.checked).toBe(false);

    // Toggle 7-day vs 30-day trend window synchronously
    const trendSection = screen.getByRole('heading', { level: 2, name: '贡献趋势' }).closest('section') as HTMLElement;
    expect(within(trendSection).getByRole('img', { name: '近 7 天贡献趋势图' })).toBeInTheDocument();
    fireEvent.click(within(trendSection).getByRole('button', { name: '近 30 天' }));
    expect(within(trendSection).getByRole('img', { name: '近 30 天贡献趋势图' })).toBeInTheDocument();
    expect(within(trendSection).getByText(/近 30 天累计/)).toBeInTheDocument();

    // Edit display name, bio, select a featured proof, and save
    fireEvent.change(screen.getByLabelText('显示名'), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(screen.getByLabelText(/个性签名/), { target: { value: '专注数论引理与 Lean 4 形式化证明' } });
    fireEvent.click(screen.getByLabelText('L-goldbach-01 / n-root'));
    fireEvent.click(screen.getByRole('button', { name: '保存资料' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '贡献者资料' })).getByText('专注数论引理与 Lean 4 形式化证明')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '代表成果' })).toBeInTheDocument();

    // Visitor preview hides owner-only status badge and shows preview banner
    fireEvent.click(screen.getByRole('button', { name: '预览访客视图' }));
    expect(await screen.findByText(/当前为访客视角预览/)).toBeInTheDocument();
    first.unmount();

    // Reload: customizations persist from localStorage
    setupHost();
    renderAt('/profile');
    expect(await screen.findByRole('heading', { level: 2, name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '贡献者资料' })).getByText('专注数论引理与 Lean 4 形式化证明')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '代表成果' })).toBeInTheDocument();
  });

  it('links only public (or self) members in LeaderboardTab and opens public contributor profiles with workbench links', async () => {
    writeStoredToken('tok-bob');
    const publicProfile: PublicContributorProfile = {
      member_id: 'ada',
      github_login: 'ada_gh',
      display_name: 'Ada Proofsmith',
      bio: 'Lean 4 形式化贡献者',
      public: true,
      roles: ['prover', 'planner'],
      online: true,
      updated_at: FIXED_NOW,
      metrics: {
        total_score: 88.5,
        completed_proofs: 14,
        active_days: 6,
        rank: 1,
        share_pct: 32.4,
        board_label: 'S1 动态积分榜',
      },
      daily: [{ day: '2026-12-30', score: 42.5 }],
      featured: [
        {
          task_id: 'L-goldbach-01',
          node_id: 'n-root',
          task_title: '弱哥德巴赫辅助引理',
          source: 'proof',
          score: 42.5,
          completed_at: FIXED_NOW - 3600,
        },
      ],
      recent_achievements: [
        {
          task_id: 'L-goldbach-01',
          node_id: 'n-root',
          task_title: '弱哥德巴赫辅助引理',
          source: 'proof',
          score: 42.5,
          completed_at: FIXED_NOW - 3600,
        },
      ],
    };

    mockHost({
      'GET /api/web/bootstrap': {
        body: {
          github_enabled: false,
          github_username: null,
          github_bound: false,
          installer_origin: null,
          capabilities: ['profiles'],
        },
      },
      '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'bob' } },
      '/api/cluster/live?omit=tasks_summary': { body: sampleSnapshot() },
      '/api/leaderboard': {
        body: sampleLeaderboard([
          memberRow('ada', { profile_public: true }),
          memberRow('secret_user', { profile_public: false, total_score: 50 }),
          memberRow('bob', { profile_public: false, total_score: 20 }),
        ]),
      },
      '/api/profiles/ada': { body: publicProfile },
    });

    renderAt('/monitor?tab=leaderboard');
    const boardSection = (await screen.findByRole('heading', { level: 2, name: '贡献者排行榜' })).closest(
      'section',
    ) as HTMLElement;

    // Public member `ada` has profile link; private `secret_user` does NOT; self `bob` does
    const adaLink = await within(boardSection).findByRole('link', { name: /ada/ });
    expect(adaLink).toHaveAttribute('href', '/contributors/ada');
    expect(within(boardSection).getByText('secret_user')).toBeInTheDocument();
    expect(within(boardSection).queryByRole('link', { name: /secret_user/ })).not.toBeInTheDocument();
    expect(within(boardSection).getByRole('link', { name: /bob/ })).toHaveAttribute('href', '/contributors/bob');

    // Click public member from leaderboard → opens public profile with proof detail link
    fireEvent.click(adaLink);
    expect(await screen.findByRole('heading', { level: 2, name: 'Ada Proofsmith' })).toBeInTheDocument();
    expect(screen.getByText('Lean 4 形式化贡献者')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '查看证明详情' })[0]).toHaveAttribute(
      'href',
      '/workbench/L-goldbach-01',
    );
  });

  it('blocks hidden/private profiles and unauthorized visitors without leaking data', async () => {
    // 1. Anonymous visitor on /contributors/ada never calls /api/profiles/ada
    const anonCalls = mockHost({
      'GET /api/web/bootstrap': { status: 401, body: { error: 'auth required' } },
      '/api/runtime': { body: { github_login: true, version: '4.8.1' } },
      '/auth/github/session': { body: { login: null, bound: false } },
      '/api/profiles/ada': { status: 200, body: { member_id: 'ada', public: true, display_name: 'LEAKED' } },
    });
    const first = renderAt('/contributors/ada');
    expect(await screen.findByText(/请先登录 ProofMesh 成员账号/)).toBeInTheDocument();
    expect(screen.queryByText('LEAKED')).not.toBeInTheDocument();
    expect(anonCalls.calls.some((call) => call.path.startsWith('/api/profiles/'))).toBe(false);
    first.unmount();

    // 2. Authorized visitor opening closed/private profile sees clean private notice
    writeStoredToken('tok-bob');
    const privateRoute: Route = { status: 404, body: { error: 'profile not public' } };
    mockHost({
      'GET /api/web/bootstrap': {
        body: { github_enabled: false, github_username: null, github_bound: false, installer_origin: null, capabilities: ['profiles'] },
      },
      '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'bob' } },
      '/api/profiles/hidden_member': privateRoute,
    });
    renderAt('/contributors/hidden_member');
    expect(await screen.findByText(/该成员未公开个人主页/)).toBeInTheDocument();
  });

  it('renders empty state and 暂无数据 (never 0) when a member has no contributions or bio', async () => {
    writeStoredToken('tok-new');
    mockHost({
      'GET /api/web/bootstrap': {
        body: { github_enabled: false, github_username: null, github_bound: false, installer_origin: null },
      },
      '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'newcomer' } },
      '/api/leaderboard': { body: sampleLeaderboard([]) },
    });

    renderAt('/profile');
    expect(await screen.findByRole('heading', { level: 2, name: 'newcomer' })).toBeInTheDocument();
    expect(screen.getAllByText('暂无数据').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText('暂无趋势数据。')).toBeInTheDocument();
    expect(screen.getByText('暂无近期参与的证明记录。')).toBeInTheDocument();
  });
});

describe('standalone offline HTML profile export (#348)', () => {
  it('generates self-contained offline HTML with timestamp, 7d/30d switcher, expandable details, XSS escaping, and zero credentials', () => {
    writeStoredToken('tok-must-never-leak-777');
    const view = buildOwnerProfileView({
      memberId: 'ada',
      githubLogin: 'ada_gh',
      roles: ['prover'],
      customization: {
        ...defaultProfileCustomization(),
        displayName: 'Ada <script>alert(1)</script>',
        bio: 'Offline profile </script> test',
        isPublic: false, // private profile MUST still export offline HTML
        featuredKeys: ['L-goldbach-01::n-root'],
      },
      account: null,
      board: sampleLeaderboard([memberRow('ada')]),
      points: samplePoints('ada'),
      nowSeconds: FIXED_NOW,
    });

    const html = buildOfflineProfileHtml(view);

    // Self-contained: no external CDN script/style/img network URLs
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)=["']https?:\/\//i);

    // Explicit update timestamp & 7d/30d interactive buttons & expandable details
    expect(html).toContain('数据更新于 ');
    expect(html).toContain('data-range="7"');
    expect(html).toContain('data-range="30"');
    expect(html).toContain('<details class="ach-item">');
    expect(html).toContain('L-goldbach-01');
    expect(html).toContain('n-root');

    // Never contains stored token or credential keywords
    expect(html).not.toContain('tok-must-never-leak-777');
    expect(html).not.toContain('Authorization');
    expect(html).not.toContain('localStorage');

    // Safely escapes malicious HTML & </script> sequences
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('Ada &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('Offline profile </script> test');

    expect(offlineProfileFilename('ada', new Date('2026-12-31T12:00:00Z'))).toBe('proofmesh-profile-ada-20261231.html');
  });

  it('marks missing metrics as 暂无数据 instead of 0 and shows empty states in offline HTML', () => {
    const emptyView = buildOwnerProfileView({
      memberId: 'quiet_user',
      githubLogin: null,
      roles: [],
      customization: defaultProfileCustomization(),
      account: null,
      board: null,
      points: null,
      nowSeconds: FIXED_NOW,
    });

    const html = buildOfflineProfileHtml(emptyView);
    expect(html).toContain('暂无近期参与的证明记录。');
    // All four overview metrics should render 暂无数据
    const matches = html.match(/<span class="stat-val">暂无数据<\/span>/g) ?? [];
    expect(matches).toHaveLength(4);
  });
});

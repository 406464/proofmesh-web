/**
 * Issue #66 regression: opening the console while signed in with GitHub must
 * not rebuild the first screen after the bootstrap resolves.
 *
 * The bootstrap runs asynchronously, so the console first paints in anonymous
 * state. When the bootstrap then reveals the signed-in identity:
 *  - the routed console keeps the same DOM nodes (no remount, no entrance
 *    animation replay);
 *  - the live board refines in place (public numbers stay on screen until the
 *    authenticated snapshot arrives) instead of clearing and refilling;
 *  - the access-token form does not flash before github_enabled is known.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import App from '../src/App';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function respond(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function boardSnapshot(totalNodes: number, nodeId: string) {
  return {
    runtime: { host_started_at: 1_767_225_600, backend: 'lean' },
    online: {
      total_nodes: totalNodes,
      role_counts: { planner: 1, prover: 1, verifier: 1, researcher: 0 },
      planners: { members: [] },
      provers: { members: [{ member: 'prover-a', leased_nodes: 1, model_id: 'model-x' }] },
      verifiers: { verifier_mode: 'local' },
    },
    recent_activity: {
      recent_completions: [{ node_id: nodeId, member_key: 'prover-a', outcome: 'VERIFIED' }],
      recent_verifications: [],
    },
    leaderboards: { members: [], verifiers: [] },
  };
}

let bootstrapGate: ReturnType<typeof deferred<unknown>>;
let authBoardGate: ReturnType<typeof deferred<unknown>>;

function installFetchMock() {
  bootstrapGate = deferred<unknown>();
  authBoardGate = deferred<unknown>();
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/web/bootstrap')) {
      return bootstrapGate.promise.then((body) => respond(200, body));
    }
    if (url.includes('/api/cluster/live?public=1')) {
      return respond(200, boardSnapshot(111, 'node-alpha'));
    }
    if (url.includes('/api/cluster/live')) {
      return authBoardGate.promise.then((body) => respond(200, body));
    }
    if (url.includes('/api/site-notices')) return respond(200, { notices: [] });
    if (url.includes('/api/health')) return respond(200, { version: '2.15.0' });
    return respond(200, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function resolveBootstrap(body: unknown) {
  await act(async () => {
    bootstrapGate.resolve(body);
  });
}

describe('登录态首屏（issue #66）', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    delete window.__PROOFMESH_CONFIG__;
    // jsdom lacks these; the live board's viewport-sync effect needs them.
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    installFetchMock();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('bootstrap 揭示身份后不重挂载控制台', async () => {
    render(<App />);
    await waitFor(() => expect(document.getElementById('console-view')).toBeTruthy());
    const consoleView = document.getElementById('console-view');
    const liveBoard = document.getElementById('live');
    expect(liveBoard).toBeTruthy();

    await resolveBootstrap({ github_enabled: true, github_bound: true, github_username: 'alice' });
    await waitFor(() =>
      expect(document.getElementById('github-username')?.textContent).toBe('alice'),
    );

    // Same DOM nodes: the console was never unmounted, so the tile entrance
    // animation cannot replay.
    expect(document.getElementById('console-view')).toBe(consoleView);
    expect(document.getElementById('live')).toBe(liveBoard);
  });

  it('登录身份落定后看板就地细化，不清空重填', async () => {
    render(<App />);
    await waitFor(() =>
      expect(document.getElementById('value-live-provers')?.textContent).toBe('111'),
    );

    await resolveBootstrap({ github_enabled: true, github_bound: true, github_username: 'alice' });
    await waitFor(() => expect(document.getElementById('github-username')).toBeTruthy());

    // The authenticated snapshot is still gated: the public payload must stay
    // on screen instead of clearing and refilling.
    expect(document.getElementById('value-live-provers')?.textContent).toBe('111');
    expect(document.getElementById('detail-completions')?.textContent).toContain('node-alpha');

    await act(async () => {
      authBoardGate.resolve(boardSnapshot(222, 'node-beta'));
    });
    await waitFor(() =>
      expect(document.getElementById('value-live-provers')?.textContent).toBe('222'),
    );
    expect(document.getElementById('detail-completions')?.textContent).toContain('node-beta');
  });

  it('github_enabled 未知时不闪访问令牌表单', async () => {
    render(<App />);
    await waitFor(() => expect(document.getElementById('console-view')).toBeTruthy());
    // Identity unknown: neither the token form nor the GitHub login link yet.
    expect(document.getElementById('auth')).toBeNull();
    expect(document.getElementById('github-login')).toBeNull();

    await resolveBootstrap({ github_enabled: true, github_bound: false });
    await waitFor(() => expect(document.getElementById('github-login')).toBeTruthy());
    expect(document.getElementById('auth')).toBeNull();
  });
});
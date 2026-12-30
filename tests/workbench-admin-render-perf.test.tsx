import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { writeStoredToken } from '../src/core/session';
import { mockHost } from './helpers';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function buildLargeTaskRoutes() {
  const futureLease = Math.floor(Date.now() / 1000) + 3600;
  const nodes = Array.from({ length: 650 }, (_, idx) => {
    if (idx === 648) {
      return {
        node_id: 'n-648-open',
        task_id: 'T-large',
        parent_node_id: 'n-0',
        status: 'OPEN',
        statement: 'lemma open_leaf : True',
        version: 1,
        depends_on: [],
      };
    }
    if (idx === 649) {
      return {
        node_id: 'n-649-owned',
        task_id: 'T-large',
        parent_node_id: 'n-0',
        status: 'LEASED',
        claimed_by: 'alice',
        draft_lease_matches: true,
        lease_expires_at: futureLease,
        statement: 'lemma owned_leaf : True',
        version: 2,
        depends_on: [],
      };
    }
    return {
      node_id: `n-${idx}`,
      task_id: 'T-large',
      parent_node_id: idx === 0 ? null : 'n-0',
      status: idx === 0 ? 'DECOMPOSED' : 'VERIFIED',
      statement: `lemma v_${idx} : True`,
      version: 1,
      depends_on: [],
    };
  });

  const taskPayload = {
    task_id: 'T-large',
    title: '万级节点选择器限流测试',
    root_node_id: 'n-0',
    status: 'ACTIVE',
    priority: 50,
    dispatch_enabled: true,
    owner_planner: 'alice',
    co_planners: [],
    tags: [],
    nodes,
  };

  return {
    '/api/web/bootstrap': {
      body: {
        github_enabled: false,
        remote_verifier: true,
        capabilities: ['mcp', 'planner', 'verifier_pool'],
      },
    },
    '/api/health': {
      body: {
        member_id: 'alice',
        role: 'prover',
        roles: ['prover'],
      },
    },
    '/api/site-notices': { body: { notices: [] } },
    '/api/tasks': { body: [] },
    '/api/tasks/T-large/tree': {
      body: {
        task_id: 'T-large',
        title: '万级节点选择器限流测试',
        root_node_id: 'n-0',
        status: 'ACTIVE',
        node_count: nodes.length,
        open_count: 1,
        leased_count: 1,
        verified_count: 647,
      },
    },
    '/api/tasks/T-large?include_proofs=0': { body: taskPayload },
    '/api/tasks/T-large?include_proofs=1': { body: taskPayload },
    '/api/tasks/T-large/notes?limit=50': {
      body: {
        notes: [
          {
            note_id: 1,
            task_id: 'T-large',
            kind: 'proof_idea',
            author_member: 'alice',
            author_role: 'prover',
            content: '一条用于时间线缓存校验的笔记。',
            created_at: 1700000100,
          },
        ],
      },
    },
  };
}

describe('DraftVerifyTab & NotesTab large-tree <select> DOM capping', () => {
  it('caps DraftVerifyTab <option> count to 300, prioritizes actionable leases, and filters deep nodes', async () => {
    writeStoredToken('pm-test-alice');
    history.replaceState({}, '', '/workbench/T-large?tab=draft');
    mockHost(buildLargeTaskRoutes());
    render(<App />);

    const select = (await screen.findByLabelText(/目标节点/)) as HTMLSelectElement;
    const options = Array.from(select.options);
    expect(options).toHaveLength(300);
    expect(options[0]?.value).toBe('n-649-owned');
    expect(options[1]?.value).toBe('n-648-open');

    const filterInput = screen.getByLabelText('按关键字检索草稿节点');
    fireEvent.change(filterInput, { target: { value: 'n-550' } });

    await vi.waitFor(() => {
      expect(Array.from(select.options).some((opt) => opt.value === 'n-550')).toBe(true);
    });
  });

  it('caps NotesTab <option> count to 301 (whole task + 300 nodes) and filters deep nodes', async () => {
    writeStoredToken('pm-test-alice');
    history.replaceState({}, '', '/workbench/T-large?tab=notes');
    mockHost(buildLargeTaskRoutes());
    render(<App />);

    const select = (await screen.findByLabelText(/关联节点/)) as HTMLSelectElement;
    const options = Array.from(select.options);
    expect(options).toHaveLength(301);
    expect(options[0]?.value).toBe('');
    expect(options[1]?.value).toBe('n-648-open');
    expect(options[2]?.value).toBe('n-649-owned');

    const filterInput = screen.getByLabelText('按关键字检索笔记节点');
    fireEvent.change(filterInput, { target: { value: 'n-525' } });

    await vi.waitFor(() => {
      expect(Array.from(select.options).some((opt) => opt.value === 'n-525')).toBe(true);
    });
  });
});

/**
 * Issue #69: deep node hierarchies pile up at the same visual indent (the
 * --depth cap is 6), so true-depth L tags restore level information from
 * level 4 upwards.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { NodeCard } from '@/features/workbench/NodeCard';
import type { NodeRow } from '@/features/workbench/types';

vi.mock('@/core/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/session')>();
  return {
    ...actual,
    /* 只为 NodeCard 的 useApi 提供上下文；不发起真实请求。 */
    useApi: () => ({}),
  };
});

vi.mock('@/core/ui', () => ({
  useUI: () => ({ toast: vi.fn(), prompt: vi.fn(), confirm: vi.fn(), setStatus: vi.fn() }),
}));

function nodeRow(id: string): NodeRow {
  return {
    node_id: id,
    parent_node_id: 'n-root',
    status: 'OPEN',
    statement: 'True',
    depends_on: [],
  };
}

function renderAtDepth(depth: number) {
  return render(
    <NodeCard
      node={nodeRow(`n-${depth}`)}
      depth={depth}
      canManage={false}
      taskId="task-1"
      nowSeconds={100}
      activeLease={false}
      onGuidance={() => {}}
      onChanged={() => {}}
      registerRef={() => {}}
      visible
    />,
  );
}

function depthTag(container: HTMLElement): string | null {
  return container.querySelector('.node-depth-tag')?.textContent ?? null;
}

afterEach(cleanup);

describe('深层节点 L 级标签（issue #69）', () => {
  it('0-3 级不显示 L 标签', () => {
    for (const depth of [0, 1, 3]) {
      const { container } = renderAtDepth(depth);
      expect(depthTag(container), `depth ${depth}`).toBeNull();
      cleanup();
    }
  });

  it('第 4 级起显示真实深度的 L 标签（含缩进封顶之外的层级）', () => {
    const { container } = renderAtDepth(4);
    expect(depthTag(container)).toBe('L4');
    cleanup();
    const { container: capped } = renderAtDepth(7);
    expect(depthTag(capped)).toBe('L7');
  });
});
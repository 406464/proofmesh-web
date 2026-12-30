import { useEffect } from 'react';
import { reads } from '@/api/endpoints';
import type { NodeDetail, NodeRow } from '@/api/types';
import { useQuery } from '@/core/hooks';
import { useSessionAccess } from '@/core/session';

/** A selector row never authorizes a draft action on its own on a compact Host. */
export function useDraftNodeDetail(
  taskId: string,
  node: NodeRow | null,
  active = true,
  observe?: (detail: NodeDetail) => void,
  editorUpdatedAt?: number,
) {
  const { client, authEpoch, memberId, bootstrap } = useSessionAccess();
  const compact = bootstrap.task_tree_pages === true && bootstrap.task_editor_index === true;
  const stale = editorUpdatedAt === -1;
  const key = compact && active && !stale && node
    ? JSON.stringify(['wb-draft-detail', authEpoch, memberId, taskId, node.node_id, node.version, editorUpdatedAt])
    : null;
  const query = useQuery({
    key,
    clearOnAccessError: true,
    fetcher: async (signal) => {
      const detail = await reads.taskNode(client, taskId, node!.node_id, signal);
      if (detail?.task_id !== taskId || detail.node_id !== node!.node_id ||
          !Number.isSafeInteger(detail.version) || detail.version !== node!.version ||
          typeof detail.status !== 'string' || !detail.status || detail.status === 'PRUNED' ||
          typeof detail.statement !== 'string') {
        throw new Error('目标节点或版本已变更，请刷新任务后核对。');
      }
      return detail;
    },
  });
  const detail: (NodeDetail & Partial<NodeRow>) | null = query.error || query.loading ? null : query.data;
  useEffect(() => {
    if (detail) observe?.(detail);
  }, [detail, observe]);

  // Some Hosts include lease identity in details. Never combine the
  // holder from one lease with the epoch or permission from another.
  const leaseKeys = ['claimed_by', 'draft_lease_matches', 'lease_epoch', 'lease_expires_at'] as const;
  const conflict = detail && node && detail.status !== 'VERIFYING' &&
    (detail.status !== node.status || (detail.status === 'LEASED' &&
      leaseKeys.some((field) => field in detail && detail[field] !== node[field])));
  const error = query.error ?? (conflict ? new Error('节点状态或租约与索引不一致，请刷新任务后核对。') : null);
  return {
    statement: compact ? detail?.statement ?? '' : node?.statement ?? '',
    blocked: stale || !active || !node || node.status === 'VERIFYING' ||
      (compact && (!detail || detail.status === 'VERIFYING' || !!error)),
    error,
    loading: !!key && !query.error && (!query.data || query.loading),
    retry: query.refresh,
  };
}

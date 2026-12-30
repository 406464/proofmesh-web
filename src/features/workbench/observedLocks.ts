import type { TreeOverview } from '@/api/taskTree';
import type { NodeRow } from '@/api/types';

/** Local observations never enter a Host payload, cache or policy mutation. */
export type ObservedLocks = ReadonlyMap<string, number>;
export type WorkbenchTree = TreeOverview & { observedLocks?: ObservedLocks };

export function withObservedLock<T extends Pick<NodeRow, 'node_id' | 'version' | 'status'>>(
  row: T, locks?: ObservedLocks,
): T {
  const version = locks?.get(row.node_id);
  if (version == null || (row.version != null && version < row.version)) return row;
  return {
    ...row, status: 'VERIFYING', claimed_by: null, lease_epoch: null,
    lease_expires_at: null, draft_lease_matches: false,
  };
}

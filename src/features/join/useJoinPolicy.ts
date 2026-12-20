import { reads } from '@/api/endpoints';
import { useQuery } from '@/core/hooks';
import { useSession } from '@/core/session';

export function useJoinPolicy() {
  const { client, authEpoch, bootstrapReady, bootstrap } = useSession();
  const enabled = bootstrapReady && bootstrap.github_enabled;
  const { data, error, loading, refresh } = useQuery({
    key: enabled ? `join-policy:${authEpoch}` : null,
    fetcher: (signal) => reads.joinPolicy(client, signal),
  });
  const hasPolicy = enabled && typeof data?.open_registration === 'boolean';
  /* A failed read is not evidence that the Host disables invites/open signup. */
  const failed = enabled && Boolean(error) && data === null;
  return {
    ready: !enabled || data !== null || Boolean(error),
    supported: hasPolicy,
    open: hasPolicy && data?.open_registration === true,
    failed,
    loading: enabled && loading,
    error: failed ? error : null,
    retry: refresh,
  };
}

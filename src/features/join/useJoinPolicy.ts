import { reads } from '@/api/endpoints';
import { useQuery } from '@/core/hooks';
import { useSession } from '@/core/session';

export function useJoinPolicy() {
  const { client, authEpoch, bootstrapReady, bootstrap } = useSession();
  const enabled = bootstrapReady && bootstrap.github_enabled;
  const { data, error } = useQuery({
    key: enabled ? `join-policy:${authEpoch}` : null,
    fetcher: (signal) => reads.joinPolicy(client, signal),
  });
  return {
    ready: !enabled || Boolean(data || error),
    supported: enabled && typeof data?.open_registration === 'boolean',
    open: enabled && data?.open_registration === true,
  };
}

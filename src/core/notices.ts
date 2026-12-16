/* Site notices (`GET /api/site-notices`).
 *
 * The notice feed is identity-dependent (anonymous visitors only receive public
 * notices), so the request identity follows the credential scope: an identity
 * flip revalidates with the new scope instead of keeping the previous scope's
 * notices. Any failure degrades to "no notices" — the bar is optional chrome.
 */

import { useMemo } from 'react';
import { POLL_INTERVAL_MS } from '@/api/config';
import { reads } from '@/api/endpoints';
import type { SiteNotice } from '@/api/types';
import { useQuery } from './hooks';
import { useSession } from './session';

export function useSiteNotices(): SiteNotice[] {
  const { client, connected, authEpoch } = useSession();
  const { data } = useQuery({
    key: `site-notices:${connected ? 'auth' : 'anon'}:${authEpoch}`,
    interval: POLL_INTERVAL_MS * 4,
    fetcher: (signal) => reads.siteNotices(client, signal),
  });
  const notices = data?.notices;
  return useMemo(
    () => (Array.isArray(notices) ? notices.filter((notice) => typeof notice?.body === 'string' && notice.body.trim()) : []),
    [notices],
  );
}

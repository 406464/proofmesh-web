/* Site notices (`GET /api/site-notices`).
 *
 * The notice feed is identity-dependent (anonymous visitors only receive public
 * notices), so the request identity follows the credential scope: an identity
 * flip revalidates with the new scope instead of keeping the previous scope's
 * notices. Any failure degrades to "no notices" — the bar is optional chrome.
 *
 * The bar shows every notice as a single-line row, so the full text lives on
 * the `/notices/:noticeId` detail page; both read this same feed.
 */

import { useMemo } from 'react';
import { POLL_INTERVAL_MS } from '@/api/config';
import { reads } from '@/api/endpoints';
import type { SiteNotice, SiteNoticesResponse } from '@/api/types';
import { useQuery } from './hooks';
import { useSession } from './session';

export type NoticeLevel = 'info' | 'warning' | 'critical';

/** Short level label shared by the bar pill and the detail page. */
export const NOTICE_LEVEL_LABEL: Record<NoticeLevel, string> = {
  info: '公告',
  warning: '注意',
  critical: '重要',
};

/** Bucket a notice level; legacy spellings and unknown values fall back to `info`. */
export function noticeLevel(level: string | undefined): NoticeLevel {
  switch ((level ?? '').toLowerCase()) {
    case 'warning':
    case 'warn':
      return 'warning';
    case 'critical':
    case 'bad':
    case 'error':
      return 'critical';
    default:
      return 'info';
  }
}

/** Session dismissal key: the id when the feed carries one, the body otherwise. */
export function noticeKey(notice: { id?: number | string; body: string }): string {
  return notice.id !== undefined ? `id:${notice.id}` : `body:${notice.body}`;
}

/** Route parameter for `/notices/:noticeId`; numeric ids stay readable. */
export function noticeDetailId(notice: { id?: number | string; body: string }): string {
  return notice.id !== undefined ? String(notice.id) : `body-${notice.body}`;
}

export function noticePath(notice: { id?: number | string; body: string }): string {
  return `/notices/${encodeURIComponent(noticeDetailId(notice))}`;
}

/** Newest first by `created_at`; the feed order (id desc) breaks ties, and
 *  notices without a timestamp keep their relative order at the end. */
export function sortNoticesByTime<T extends { id?: number | string; created_at?: number }>(notices: readonly T[]): T[] {
  return [...notices].sort((a, b) => {
    const byTime = (b.created_at ?? 0) - (a.created_at ?? 0);
    if (byTime !== 0) return byTime;
    const left = Number(a.id ?? 0);
    const right = Number(b.id ?? 0);
    return Number.isFinite(left) && Number.isFinite(right) ? right - left : 0;
  });
}

/** Feed state for the bar and the detail page (same query key → one request). */
export function useSiteNoticesFeed() {
  const { client, connected, authEpoch } = useSession();
  const query = useQuery<SiteNoticesResponse>({
    key: `site-notices:${connected ? 'auth' : 'anon'}:${authEpoch}`,
    interval: POLL_INTERVAL_MS * 4,
    fetcher: (signal) => reads.siteNotices(client, signal),
  });
  const notices = query.data?.notices;
  const list = useMemo(
    () => (Array.isArray(notices) ? notices.filter((notice) => typeof notice?.body === 'string' && notice.body.trim()) : []),
    [notices],
  );
  return { notices: list, loading: query.loading, error: query.error, refresh: query.refresh };
}

export function useSiteNotices(): SiteNotice[] {
  return useSiteNoticesFeed().notices;
}

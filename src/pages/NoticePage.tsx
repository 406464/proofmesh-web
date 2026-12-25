/* Site notice detail (`/notices/:noticeId`).
 *
 * The notice feed is small and identity-scoped, so this page picks one entry
 * out of `useSiteNoticesFeed()` — the same query the notice bar already holds
 * — instead of adding a single-notice endpoint. A notice that was revoked or
 * expired simply drops out of the feed, and the page falls back to the
 * "not found" state.
 */

import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import { formatDateTime } from '@/core/format';
import {
  NOTICE_LEVEL_LABEL,
  noticeDetailId,
  noticeLevel,
  useSiteNoticesFeed,
  type NoticeLevel,
} from '@/core/notices';

export function NoticePage() {
  const { noticeId = '' } = useParams<{ noticeId: string }>();
  const { notices, loading, error, refresh } = useSiteNoticesFeed();
  const notice = notices.find((item) => noticeDetailId(item) === noticeId);
  const level: NoticeLevel = notice ? noticeLevel(notice.level) : 'info';

  useEffect(() => {
    document.title = notice ? `${NOTICE_LEVEL_LABEL[level]} · 站点公告 · ProofMesh` : '站点公告 · ProofMesh';
  }, [notice, level]);

  if (!notice) {
    return (
      <div className="notice-page">
        <div className="page-head">
          <h1>站点公告</h1>
        </div>
        <section className="card" role={error ? 'alert' : 'status'}>
          {loading && notices.length === 0 ? (
            <p className="hint">正在读取公告…</p>
          ) : error ? (
            <>
              <p>暂时无法读取公告：{errorMessage(error)}</p>
              <div className="actions">
                <button type="button" className="button button-small" onClick={refresh}>
                  重试
                </button>
                <Link className="button button-small button-quiet" to="/">
                  返回首页
                </Link>
              </div>
            </>
          ) : (
            <>
              <p>这条公告不存在，可能已被撤回或已过期。</p>
              <div className="actions">
                <Link className="button button-small" to="/">
                  返回首页
                </Link>
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  const publishedAt = notice.created_at ? formatDateTime(notice.created_at) : '';
  const windowMeta = [
    notice.starts_at ? `生效 ${formatDateTime(notice.starts_at)}` : '',
    notice.expires_at ? `截止 ${formatDateTime(notice.expires_at)}` : '',
  ].filter(Boolean);

  return (
    <div className="notice-page">
      <div className="page-head">
        <h1>站点公告</h1>
      </div>
      <article className="card notice-detail" data-level={level} aria-labelledby="notice-detail-body">
        <div className="notice-detail-head">
          <span className="notice-bar-level">{NOTICE_LEVEL_LABEL[level]}</span>
          {publishedAt ? <span className="card-meta">发布于 {publishedAt}</span> : null}
        </div>
        <p className="notice-detail-body" id="notice-detail-body">
          {notice.body}
        </p>
        {windowMeta.length > 0 ? <p className="notice-detail-meta">{windowMeta.join(' · ')}</p> : null}
        <div className="actions">
          <Link className="button button-small" to="/">
            返回首页
          </Link>
        </div>
      </article>
    </div>
  );
}

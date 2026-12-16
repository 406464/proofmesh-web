import { useState } from 'react';
import { CloseIcon } from './Modal';

export interface SiteNotice {
  id?: string | number;
  body: string;
  level?: string;
}

type NoticeLevel = 'info' | 'warning' | 'critical';

const DEFAULT_STORAGE_KEY = 'proofmesh_dismissed_notices';

const LEVEL_LABEL: Record<NoticeLevel, string> = { info: '公告', warning: '注意', critical: '重要' };

function noticeLevel(level: string | undefined): NoticeLevel {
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

const noticeKey = (notice: SiteNotice) => (notice.id !== undefined ? `id:${notice.id}` : `body:${notice.body}`);

function readDismissed(storageKey: string): string[] {
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    /* Storage disabled or corrupt: every notice is visible again. */
    return [];
  }
}

function writeDismissed(storageKey: string, keys: string[]) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(keys));
  } catch {
    /* Storage disabled: dismissal lasts until the next reload only. */
  }
}

/** Slim site-wide notice bars; each can be hidden for the rest of the browser session. */
export function SiteNoticeBar({ notices, storageKey = DEFAULT_STORAGE_KEY }: { notices: SiteNotice[]; storageKey?: string }) {
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed(storageKey));
  const visible = notices.filter((notice) => notice.body.trim() && !dismissed.includes(noticeKey(notice)));
  if (visible.length === 0) return null;

  const dismiss = (key: string) => {
    const next = [...dismissed.filter((value) => value !== key), key];
    setDismissed(next);
    writeDismissed(storageKey, next);
  };

  return (
    <div className="notice-bars" role="region" aria-label="站点公告">
      {visible.map((notice) => {
        const key = noticeKey(notice);
        const level = noticeLevel(notice.level);
        return (
          <div key={key} className="notice-bar" data-level={level}>
            <span className="notice-bar-level">{LEVEL_LABEL[level]}</span>
            <p className="notice-bar-body">{notice.body}</p>
            <button type="button" className="notice-bar-close" aria-label="暂时隐藏此公告" onClick={() => dismiss(key)}>
              <CloseIcon />
            </button>
          </div>
        );
      })}
    </div>
  );
}

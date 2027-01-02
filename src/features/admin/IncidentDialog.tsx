import { useState } from 'react';
import { ApiError } from '@/api/client';
import { reads } from '@/api/endpoints';
import type { AlertHistoryPage, AlertHistoryQuery } from '@/api/types';
import { Modal, useToast } from '@/components/ui';
import { formatDateTime, formatDuration } from '@/core/format';
import { useRetryCountdown } from '@/core/hooks';
import { useSession } from '@/core/session';
import { checkedDetail, checkedHistory, downloadDetail } from './alertHistory';
import { AlertTimeline, IncidentLabel } from './AlertTimeline';
import { useAdminRead } from './useAdminRead';
import './incidents.css';

type Filters = { state: string; level: string; from: string; to: string; q: string };
const initial: Filters = { state: '', level: '', from: '', to: '', q: '' };

function parameters(filters: Filters): AlertHistoryQuery {
  const { state, level, from, to, q } = filters;
  return {
    state: state === 'open' || state === 'resolved' ? state : undefined,
    level: level === '2' ? 2 : level === '1' ? 1 : undefined,
    from: from ? Date.parse(from) / 1000 : undefined,
    // The picker accepts minutes, and the API's upper bound is inclusive.
    to: to ? Date.parse(to) / 1000 + 59 : undefined,
    q: q.trim(),
  };
}

function invalidRange({ from, to }: AlertHistoryQuery) {
  if ([from, to].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0 || n > 253402300799))) {
    return '请选择有效的本地时间。';
  }
  return from !== undefined && to !== undefined && from > to ? '开始时间不能晚于结束时间。' : null;
}

function IncidentFilters({ filters, change, submit, blocked, dirty }: {
  filters: Filters;
  change: (filters: Filters) => void;
  submit: (filters: Filters) => void;
  blocked: boolean;
  dirty: boolean;
}) {
  const warning = invalidRange(parameters(filters));
  const bind = (name: keyof Filters) => ({
    value: filters[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      change({ ...filters, [name]: event.target.value }),
  });
  return (
    <form className="incident-filters" onSubmit={(e) => {
      e.preventDefault();
      if (!warning && !blocked) submit(filters);
    }}>
      <label className="field incident-search">
        <span className="field-label">检索告警</span>
        <input type="search" className="input" autoComplete="off" maxLength={64}
          placeholder="来源、规则、正文、告警编号或 #通知编号" {...bind('q')} />
      </label>
      <label className="field">
        <span className="field-label">告警状态</span>
        <select className="select" {...bind('state')}>
          <option value="">全部状态</option><option value="open">未恢复</option><option value="resolved">已恢复</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">告警级别</span>
        <select className="select" {...bind('level')}>
          <option value="">全部级别</option><option value="1">预警</option><option value="2">紧急</option>
        </select>
      </label>
      {(['from', 'to'] as const).map(key => (
        <label key={key} className="field incident-time">
          <span className="field-label">{key === 'from' ? '开始时间' : '结束时间'}</span>
          <input type="datetime-local" className="input" {...bind(key)} aria-invalid={Boolean(warning)} />
        </label>
      ))}
      <div className="actions">
        <button type="submit" className="button button-primary button-small" disabled={blocked || !!warning}>查询</button>
        <button type="button" className="button button-small" disabled={blocked}
          onClick={() => { change(initial); submit(initial); }}>重置</button>
      </div>
      {warning ? <p className="field-error" role="alert">{warning}</p>
        : dirty && <p className="hint" role="status">筛选条件已修改，请查询后查看结果。</p>}
    </form>
  );
}

function IncidentList({ page, open }: { page: AlertHistoryPage; open: (id: number) => void }) {
  if (!page.items.length) return <p className="hint" role="status">此页无匹配记录。</p>;
  return (
    <ul className="incident-list">
      {page.items.map(item => (
        <li key={item.id}>
          <div className="stack" data-gap="sm">
            <IncidentLabel item={item} />
            <strong>{item.title}</strong>
            <span className="hint">
              {formatDateTime(item.started)} 起 · 持续 {formatDuration((item.resolved ?? page.now) - item.started)}
            </span>
          </div>
          <button className="button button-small" onClick={() => open(item.id)} aria-label={`查看告警 #${item.id}`}>
            详情 #{item.id}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function IncidentDialog({ initialView, days, preview, close, deny }: {
  initialView: 'history' | number;
  days: number;
  preview: boolean;
  close: () => void;
  deny: () => void;
}) {
  const { client, authEpoch, memberId } = useSession();
  const toast = useToast();
  const [view, setView] = useState(initialView);
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [cursors, setCursors] = useState<number[]>([]);
  const dirty = (Object.keys(filters) as (keyof Filters)[]).some(key => draft[key] !== filters[key]);
  const params = { ...parameters(filters), before: cursors.at(-1) };
  const query = useAdminRead({
    key: JSON.stringify(['alert-history', authEpoch, memberId, view, params, preview]),
    fetcher: async (signal) => {
      try {
        return view === 'history'
          ? checkedHistory(await reads.alertHistory(client, params, signal), params.before)
          : checkedDetail(await reads.alertDetail(client, view, signal), view, preview);
      } catch (err) {
        if (!signal.aborted && err instanceof ApiError && err.unauthorized) deny();
        throw err;
      }
    },
  });
  const retry = useRetryCountdown(query.error);
  const busy = query.loading || retry.blocked;
  const data = query.error ? null : query.data;
  const page = data && 'items' in data ? data : null;
  const detail = data && 'incident' in data ? data : null;
  const next = page?.next;
  const history = view === 'history';
  const back = !history && initialView === 'history';
  const title = history ? '告警历史' : '告警详情';
  function submit(values: Filters) {
    if (!cursors.length && JSON.stringify(parameters(values)) === JSON.stringify(params)) query.refresh();
    setCursors([]);
    setFilters(values);
  }

  return (
    <Modal open key={view} onClose={close} size="lg" title={history ? title : title + ' #' + view} footer={
      <>
        {history ? <>
          <span className="pager-status">第 {cursors.length + 1} 页</span>
          <button className="button button-small" disabled={dirty || busy || !cursors.length}
            onClick={() => setCursors(cursors.slice(0, -1))}>上一页</button>
          <button className="button button-small" disabled={dirty || busy || !next}
            onClick={() => next && setCursors([...cursors, next])}>下一页</button>
        </> : detail && (
          <button className="button button-small" disabled={busy} onClick={() => {
            try { downloadDetail(detail); } catch { toast.show('下载失败，请检查浏览器设置。', { tone: 'error' }); }
          }}>下载脱敏 JSON</button>
        )}
        <button className="button button-small" disabled={busy} onClick={query.refresh}>
          {retry.blocked ? `${retry.remainingSeconds} 秒后可刷新` : history ? '刷新历史' : '刷新详情'}
        </button>
        <button className="button button-small" onClick={back ? () => setView('history') : close}>
          {back ? '返回历史' : '返回概况'}
        </button>
      </>
    }>
      <div className="admin-alerts incident-browser stack">
        {history && <>
          <p className="hint">已恢复告警保留 {days} 天。按本地时间查找所选时段内发生或持续的告警。请勿输入凭据或个人信息。</p>
          <IncidentFilters filters={draft} change={setDraft} submit={submit} blocked={busy} dirty={dirty} />
        </>}
        {query.error && <p className="notice" role="alert">暂时无法读取{title}，请核对服务和记录保留期限。</p>}
        {query.loading && !data && <p role="status" className="hint">正在读取{title}…</p>}
        {data && <p className="hint">截至 {formatDateTime(data.now)} · 本地时间</p>}
        {page && <IncidentList page={page} open={setView} />}
        {detail && <AlertTimeline data={detail} preview={preview} />}
      </div>
    </Modal>
  );
}

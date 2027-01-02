import { useEffect, useState } from 'react';
import { ApiError } from '@/api/client';
import { POLL_INTERVAL_MS } from '@/api/config';
import { commands, reads } from '@/api/endpoints';
import type { AdminAlerts, AlertUpdate } from '@/api/types';
import { Badge, useToast } from '@/components/ui';
import { formatDateTime, formatDuration } from '@/core/format';
import { useRetryCountdown } from '@/core/hooks';
import { useSession } from '@/core/session';
import { uncertainWrite, useAdminConfirm } from './AdminPreview';
import { AlertControls, destinationLabel, destinations, validThresholds } from './AlertControls';
import { EmailReceipt, EmailSummary, validEmail, validReceipt } from './AlertEmail';
import { AlertPools, validPools } from './AlertPools';
import { AlertSources, pointsEnabled, validSources } from './AlertSources';
import { IncidentDialog } from './IncidentDialog';
import { positiveId, qqHint, qqReceiptLabel } from './alertHistory';
import { readTime, useAdminRead } from './useAdminRead';
import './alerts.css';

const deliveryStatus = new Map([
  ['untested', '暂无回执'], ['preview', '仅预览'], ['accepted', 'QQ 已确认'],
  ['config', '配置不完整'], ['limited', '限流中'], ['timeout', '响应超时'],
  ['quota', '主动消息额度已用完'],
  ['denied', '授权失败'], ['failed', '发送失败'], ['rejected', '平台拒绝'],
  ['receipt', '回执异常'], ['sdk', '机器人 SDK 不可用'],
  ['internal', '发送程序异常'], ['input', '通知内容不符合要求'],
  ['route_changed', '发送目标已变更'],
]);
const legacyStatus = new Map([
  ['offline', '网关离线'], ['identity', '发送账号不符'], ['identity_unknown', '无法核实发送账号'],
  ['proxy_blocked', '检测到代理'], ['proxy_unknown', '无法检查代理设置'],
]);

function DeliveryResult({ data }: { data: AdminAlerts }) {
  const { provider, last_qq: status, qq_target: target } = data;
  if (data.mode === 'preview') {
    return <dd>{status === 'preview' && data.relay_preview ? '模拟已确认' : '仅预览'}</dd>;
  }
  let hint;
  if (provider === 'qq_official') {
    if (target === 'unset' && data.relay_age_s === null) {
      hint = '等待桌面端连接并绑定通知目标。';
    } else if (status === 'config' || target === 'unset' || target === 'invalid') {
      hint = '请在发送端检查机器人应用凭据和通知目标。';
    } else if (status === 'denied' || status === 'rejected') {
      const permission = target === 'private' ? '私聊主动消息权限' : target === 'group' ? '目标群的主动消息权限' : '主动消息权限';
      hint = '请核对应用授权和' + permission + '。';
    } else if (status === 'quota') {
      hint = '请先确认可用额度，再由运维处理待发通知。';
    } else if (status === 'timeout' || status === 'receipt' || status === 'internal') {
      const history = target === 'private' ? '私聊记录' : target === 'group' ? '群消息记录' : '收件端消息记录';
      hint = '请先核对' + history + '，避免重复发送。';
    }
  } else if (status === 'proxy_blocked' || status === 'proxy_unknown') {
    hint = 'QQ 投递已暂停，待发通知保留在队列中。';
  }
  const label = deliveryStatus.get(status) ?? (provider ? undefined : legacyStatus.get(status));
  return (
    <>
      <dd>{label ?? '状态未知'}</dd>
      {hint && <span className="hint">{hint}</span>}
    </>
  );
}

// An empty response or unrelated JSON from a proxy must never imply that monitoring is healthy.
function checked(data: AdminAlerts) {
  if (!data || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
    !['live', 'preview', 'unknown'].includes(data.mode) || !Number.isFinite(data.now) ||
    !validThresholds(data.low_pct, data.recover_pct) || !Number.isFinite(data.muted_until) ||
    !Number.isSafeInteger(data.pending) || data.pending < 0 || !Number.isFinite(data.oldest_pending_s) ||
    (data.sample_age_s !== null && !Number.isFinite(data.sample_age_s)) ||
    (data.relay_age_s !== undefined && data.relay_age_s !== null && !Number.isFinite(data.relay_age_s)) ||
    (data.relay_preview !== undefined && typeof data.relay_preview !== 'boolean') ||
    (data.relay_preview && (data.mode !== 'preview' || data.relay_age_s === undefined)) ||
    !validEmail(data.email, data.mode === 'preview') ||
    (data.provider !== undefined && data.provider !== 'qq_official') ||
    (data.delivery_paused !== undefined && typeof data.delivery_paused !== 'boolean') ||
    (data.qq_target !== undefined && (typeof data.qq_target !== 'string' || !Object.hasOwn(destinations, data.qq_target))) ||
    typeof data.delivery_or_timer_unhealthy !== 'boolean' || typeof data.last_qq !== 'string' || !validPools(data.pools) ||
    !validSources(data.sources) || typeof data.probes?.outbox !== 'boolean' || typeof data.probes.cluster !== 'boolean' ||
    !Array.isArray(data.active) || !data.active.every((row) => row && typeof row.key === 'string' &&
      typeof row.title === 'string' && [1, 2].includes(row.level) && Number.isFinite(row.since)) ||
    !Array.isArray(data.recent) || !data.recent.every((row) => row && Number.isSafeInteger(row.seq) &&
      typeof row.body === 'string' && Number.isFinite(row.created) && (row.sent === null || Number.isFinite(row.sent))
      && (row.channel !== 'qq_uncertain' || (row.sent === null && data.mode === 'live'))
      && validReceipt(row.email, data.mode === 'preview'))
  ) throw new Error('告警快照格式异常');
  return data;
}

function DesktopRelay({ data, cached }: { data: AdminAlerts; cached: boolean }) {
  const age = data.relay_age_s;
  if (age === undefined) return null;
  const label = cached ? '当前状态未知' : age === null ? '尚未连接' : age < 0 ? '时钟异常'
    : (age >= 180 ? '已中断 · 上次 ' : '') + formatDuration(age) + '前';
  return (
    <div className="alert-pool-reading" role="group" aria-label="桌面拉取">
      <strong>桌面拉取</strong>
      <Badge tone={cached || age === null ? 'muted' : age < 0 || age >= 180 ? 'pit' : 'flesh'}>{label}</Badge>
      <span className="hint">{data.relay_preview ? '仅模拟接收，未发送 QQ 消息。' : '拉取记录不能确认消息送达。'}</span>
    </div>
  );
}

type OpenDetail = (id: number) => void;

function Summary({ data, cached, open }: { data: AdminAlerts; cached: boolean; open?: OpenDetail }) {
  const age = data.sample_age_s;
  const muted = data.muted_until > data.now;
  return (
    <>
      {data.delivery_or_timer_unhealthy && (
        <p className="admin-callout" data-tone="pit" role="alert">采集或投递异常，请检查定时任务、待发队列和发送回执。</p>
      )}
      {data.delivery_paused && (
        <p className="admin-callout" data-tone="pit" role="alert">QQ 自动发送已暂停，采集继续。请运维核对 QQ 投递结果后处理待发通知。</p>
      )}
      <dl className="alert-metrics">
        <div><dt>上次采样</dt><dd>{age === null ? '尚未采样' : age < 0 ? '时钟异常' : formatDuration(age) + '前'}</dd></div>
        <div><dt>未恢复</dt><dd data-level={cached ? undefined : Math.max(0, ...data.active.map((row) => row.level))}>
          {data.active.length} 项
        </dd></div>
        <div><dt>{data.email ? 'QQ 待发' : '待发通知'}</dt><dd>{data.pending} 条</dd>
          {data.pending > 0 && <span className="hint">最久等待 {formatDuration(data.oldest_pending_s)}</span>}
        </div>
        <div><dt>{destinationLabel(data)} · 最近一次</dt>
          <DeliveryResult data={data} />
          {muted && <span className="hint">已暂停至 {formatDateTime(data.muted_until)}</span>}
        </div>
      </dl>
      <DesktopRelay data={data} cached={cached} />
      <EmailSummary data={data} cached={cached} />
      <h3>当前告警</h3>
      {data.active.length === 0 ? <p className="hint">本次快照无未恢复告警。结果仅覆盖已接入且有可用数据的监控项。</p> :
        <ul className="alert-list">
          {data.active.map(({ key, level, title, since, incident_id: id }) => (
            <li key={key}>
              <Badge tone={level === 2 ? 'pit' : 'skin'}>{level === 2 ? '紧急' : '预警'}</Badge>
              <strong>{title}</strong>
              <span className="hint incident-link">始于 {formatDateTime(since)}
                {open && positiveId(id) && <button className="button button-small" aria-label={`查看告警 #${id}`}
                  onClick={() => open(id)}>详情 #{id}</button>}
              </span>
            </li>
          ))}
        </ul>}
      <AlertSources data={data} cached={cached} />
      {pointsEnabled(data) && <AlertPools data={data} cached={cached} />}
    </>
  );
}

function History({ data, open }: { data: AdminAlerts; open?: OpenDetail }) {
  const { recent: rows, relay_preview: simulated } = data;
  const preview = data.mode === 'preview';
  return (
    <section className="card stack" aria-label="通知记录">
      <h2>通知记录</h2>
      <p className="hint">{preview ? '此处仅记录模拟投递。' : qqHint}
        {pointsEnabled(data) && '告警恢复后，历史拒付仍需单独核账。'}</p>
      {rows.length === 0 ? <p className="hint">暂无记录。</p> :
        <ol className="alert-list">
          {rows.map(({ seq, created, body, sent, channel, email, incident_id: id }) => (
            <li key={seq}>
              <div className="alert-receipts">
                <Badge tone={channel === 'qq_uncertain' ? 'pit' : sent === null ? 'skin' : channel === 'preview' ? 'muted' : 'flesh'}>
                  {qqReceiptLabel({ sent, channel, email }, preview, simulated ? '桌面已预览' : '预览')}
                </Badge>
                {email && <EmailReceipt receipt={email} preview={preview} />}
              </div>
              <span>{body}</span>
              <span className="hint incident-link">#{seq} · {formatDateTime(created)}
                {open && positiveId(id) && <button className="button button-small" aria-label={`查看通知 #${seq} 详情`}
                  onClick={() => open(id)}>详情</button>}
              </span>
            </li>
          ))}
        </ol>}
    </section>
  );
}

export function AlertsTab() {
  const { client, authEpoch, memberId } = useSession();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [dialog, setDialog] = useState<'history' | number | null>(null);
  const { isCurrent } = useAdminConfirm('alert-write');
  // Stop polling during a mutation. Explicitly refresh in case React batches
  // the start and end of a fast write into one render.
  const query = useAdminRead({
    key: JSON.stringify(['admin-alerts', authEpoch, memberId]),
    interval: POLL_INTERVAL_MS,
    enabled: !saving,
    fetcher: async (signal) => {
      const value = checked(await reads.adminAlerts(client, signal));
      if (!signal.aborted && isCurrent()) setWithdrawn(false);
      return value;
    },
  });
  const retry = useRetryCountdown(query.error);
  const data = withdrawn ? null : query.data;
  const { error } = query;
  const days = data?.history_days;
  const open = positiveId(days) && !error ? setDialog : undefined;
  const showing = !!data && positiveId(days) && dialog !== null;
  useEffect(() => {
    // A renewed session or a service upgrade must not reopen a withdrawn record.
    if (!showing) setDialog(null);
  }, [showing]);

  async function update(change: AlertUpdate) {
    setSaving(true);
    try {
      const next = checked(await commands.updateAlerts(client, change));
      if (!isCurrent()) return false;
      // The service increments once and calculates expiry using this response's server clock.
      if (next.revision !== change.revision + 1 || (change.action === 'thresholds'
        ? next.low_pct !== change.low_pct || next.recover_pct !== change.recover_pct
        : next.muted_until !== (change.minutes ? next.now + change.minutes * 60 : 0))) {
        throw new Error('未确认告警设置');
      }
      query.mutate(next);
      toast.show('告警设置已保存。', { tone: 'success' });
      return true;
    } catch (err) {
      if (!isCurrent()) return false;
      if (err instanceof ApiError && (err.unauthorized || err.status === 404)) setWithdrawn(true);
      const conflict = err instanceof ApiError && err.status === 409;
      toast.show(conflict ? '设置已被修改，正在刷新。' : uncertainWrite(err)
        ? '提交结果尚未确认，请刷新核对后再操作。' : '保存失败，请核对权限和设置。', { tone: 'error' });
      return false;
    } finally {
      if (isCurrent()) {
        setSaving(false);
        query.refresh();
      }
    }
  }

  return (
    <div className="admin-panel admin-alerts" aria-hidden={showing || undefined}>
      <section className="card stack" aria-label="告警概况">
        <div className="alert-heading">
          <h2>告警概况</h2>
          {data && <Badge tone={data.mode === 'live' ? 'flesh' : 'muted'}>
            {data.mode === 'live' ? '实发模式' : data.mode === 'preview' ? '预览模式 · 不外发' : '尚未初始化'}
          </Badge>}
          {data && <span className="hint">读取于 {readTime(query.updatedAt)}</span>}
          {open && <button className="button button-small button-primary" onClick={() => open('history')}>告警历史</button>}
          <button className="button button-small" disabled={saving || query.loading || retry.blocked} onClick={query.refresh}>
            {retry.blocked ? retry.remainingSeconds + ' 秒后可刷新' : '刷新告警'}
          </button>
        </div>
        {error ? <p role="alert" className="notice">{data ? '告警刷新失败，正在显示上次快照，暂停编辑。'
          : '暂时无法读取告警，请核对服务接入和管理权限。'}</p> :
          !data && <p role="status" className="hint">正在读取告警…</p>}
        {withdrawn && <p role="alert" className="notice">告警访问权限已变更，请刷新告警。</p>}
        {data && <Summary data={data} cached={Boolean(error)} open={open} />}
      </section>
      {data && (
        <>
          <AlertControls data={data} disabled={saving || Boolean(error)} onSave={update} />
          <History data={data} open={open} />
        </>
      )}
      {showing && <IncidentDialog initialView={dialog} days={days} preview={data.mode === 'preview'}
        close={() => setDialog(null)} deny={() => { setDialog(null); setWithdrawn(true); }} />}
    </div>
  );
}

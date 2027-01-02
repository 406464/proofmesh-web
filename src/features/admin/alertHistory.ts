import type { AlertDetail, AlertEvent, AlertHistoryPage, AlertIncident } from '@/api/types';
import { validReceipt } from './AlertEmail';

export const eventLabels: Record<AlertEvent['kind'], string> = {
  opened: '触发', escalated: '升级', resolved: '恢复', imported: '从旧版导入',
};

export const journalLabels: Record<AlertEvent['journal']['state'], string> = {
  disabled: '该规则未接入日志',
  pending: '采集中，稍后刷新详情',
  unavailable: '日志暂不可用，请检查采集权限与服务配置',
  empty: '观测时段内无匹配摘要',
  ok: '已采集',
  partial: '仅有部分摘要，请核对原始日志',
};

export function positiveId(value: number | undefined | null): value is number {
  return value != null && Number.isSafeInteger(value) && value > 0;
}

type Delivery = Pick<AlertEvent, 'sent' | 'channel' | 'email'>;

export const qqHint = '「QQ 已确认」包括平台受理或人工核对。平台受理后仍需在目标端确认消息送达。';

export function qqReceiptLabel({ sent, channel, email }: Delivery, preview: boolean, previewLabel: string) {
  if (channel === 'qq_uncertain') return 'QQ 待核对';
  if (sent === null) return preview ? '待预览' : email ? 'QQ 待发送' : '待发送';
  if (channel === 'preview') return previewLabel;
  return channel === 'qq' ? 'QQ 已确认' : channel === 'backup' ? '备用通道受理' : '已处理';
}

const text = (s: string) => typeof s === 'string' && s.trim().length > 0;
const timestamp = (n: number) => Number.isFinite(n) && n >= 0 && n < 8.64e12;

function checkSummary({ id, key, source, level, started, updated, resolved, title }: AlertIncident) {
  if (!positiveId(id) || !text(key) || !text(source) || !text(title) || ![1, 2].includes(level)
    || !timestamp(started) || !timestamp(updated) || updated < started
    || (resolved !== null && (!timestamp(resolved) || resolved < started))) {
    throw new Error('告警记录格式异常');
  }
  return { id, key, source, level, started, updated, resolved, title };
}

export function checkedHistory({ now, items, next }: AlertHistoryPage, before?: number): AlertHistoryPage {
  if (!timestamp(now) || !Array.isArray(items) || items.length > 15
    || new Set(items.map(row => row.id)).size !== items.length
    || (next !== null && (!positiveId(next) || !items.length || (before !== undefined && next >= before)))) {
    throw new Error('告警历史格式异常');
  }
  return { now, items: items.map(checkSummary), next };
}

// Only explicitly projected fields may reach the display or the offline export.
function checkEvent({ seq, created, kind, body, sent, channel, journal, email }: AlertEvent, preview: boolean): AlertEvent {
  const { state, entries } = journal;
  if ((seq !== null && !positiveId(seq)) || !timestamp(created) || !text(body)
    || typeof kind !== 'string' || !Object.hasOwn(eventLabels, kind)
    || (sent !== null && !timestamp(sent)) || (channel !== null && !text(channel))
    || (channel === 'qq_uncertain' && (sent !== null || preview || seq === null || kind === 'imported'))
    || !validReceipt(email, preview) || (email && (seq === null || kind === 'imported'))
    || typeof state !== 'string' || !Object.hasOwn(journalLabels, state)
    || !Array.isArray(entries) || entries.length > 16) {
    throw new Error('告警时间线格式异常');
  }
  const rows = entries.map(({ ts, priority, summary, unit }) => {
    if (!timestamp(ts) || !Number.isInteger(priority) || priority < 0 || priority > 7 || !text(summary) || !text(unit)) {
      throw new Error('日志摘要格式异常');
    }
    return { ts, priority, summary, unit };
  });
  const result: AlertEvent = { seq, created, kind, body, sent, channel, journal: { state, entries: rows } };
  if (email) result.email = { status: email.status, sent: email.sent, attempts: email.attempts };
  return result;
}

export function checkedDetail({ now, incident, advice, events }: AlertDetail, id: number, preview: boolean): AlertDetail {
  if (!timestamp(now) || incident.id !== id || !Array.isArray(advice) || !advice.every(text)
    || !Array.isArray(events) || !events.length) {
    throw new Error('告警详情不匹配');
  }
  return { now, incident: checkSummary(incident), advice, events: events.map(event => checkEvent(event, preview)) };
}

export function downloadDetail(data: AlertDetail) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const link = document.createElement('a');
  link.download = `proofmesh-incident-${data.incident.id}.json`;
  link.href = URL.createObjectURL(blob);
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(link.href);
  }
}

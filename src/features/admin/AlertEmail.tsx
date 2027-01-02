import type { AdminAlerts, AlertEmailReceipt, AlertEmailSummary } from '@/api/types';
import { Badge, type BadgeTone } from '@/components/ui';
import { formatDateTime, formatDuration } from '@/core/format';

const workerLabels: Record<AlertEmailSummary['status'], string> = {
  untested: '暂无 SMTP 回执', preview: '仅预览', accepted: '上次 SMTP 已受理', sending: '发送中',
  config: '邮件配置异常', failed: '邮件发送失败', uncertain: '邮件回执待核对', route_changed: '邮件目标已变更',
};
const receiptLabels: Record<AlertEmailReceipt['status'], [BadgeTone, string]> = {
  pending: ['skin', '邮件待发送'], sending: ['skin', '邮件发送中'], retry: ['skin', '邮件待重试'],
  uncertain: ['pit', '邮件待核对'], accepted: ['flesh', 'SMTP 已受理'], preview: ['muted', '邮件已预览'],
  confirmed: ['flesh', '邮件人工确认'],
};

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function validEmail(email: AdminAlerts['email'], preview: boolean) {
  if (email === undefined) return true;
  return email && typeof email.status === 'string' && Object.hasOwn(workerLabels, email.status)
    && (preview ? ['untested', 'preview'].includes(email.status) && !email.uncertain && !email.retrying
      : email.status !== 'preview')
    && (email.worker_age_s === null || Number.isFinite(email.worker_age_s))
    && [email.pending, email.uncertain, email.retrying, email.oldest_pending_s].every(count)
    && email.uncertain + email.retrying <= email.pending
    && (email.first_uncertain_seq === undefined ||
      (email.uncertain > 0 && count(email.first_uncertain_seq) && email.first_uncertain_seq > 0));
}

export function validReceipt(receipt: AlertEmailReceipt | undefined, preview: boolean) {
  if (receipt === undefined) return true;
  if (!receipt) return false;
  const { status, attempts, sent } = receipt;
  return typeof status === 'string' && Object.hasOwn(receiptLabels, status)
    && count(attempts) && (preview ? attempts === 0 && (status === 'pending' || status === 'preview')
      : status !== 'preview' && (status === 'pending' || attempts > 0))
    && (status === 'accepted' || status === 'confirmed' || status === 'preview'
      ? sent !== null && Number.isFinite(sent) && sent >= 0 && sent < 8.64e12 : sent === null);
}

export function EmailReceipt({ receipt, preview }: { receipt: AlertEmailReceipt; preview: boolean }) {
  const [tone, label] = receiptLabels[receipt.status];
  return <Badge tone={tone}>{preview && receipt.status === 'pending' ? '邮件待预览' : label}</Badge>;
}

export function EmailSummary({ data, cached }: { data: AdminAlerts; cached: boolean }) {
  if (!data.email) return null;
  const { status, worker_age_s: age, pending, oldest_pending_s: delay, retrying, uncertain } = data.email;
  const first = data.email.first_uncertain_seq;
  const muted = data.muted_until > data.now;
  const heartbeat = age === null ? '暂无心跳' : age < 0 ? '时钟异常'
    : (age >= 180 ? '心跳中断 · 上次 ' : '心跳 ') + formatDuration(age) + '前';
  const stale = age === null || age < 0 || age >= 180;
  const issue = stale || retrying > 0 || uncertain > 0 || ['config', 'failed', 'uncertain', 'route_changed'].includes(status)
    || (pending > 0 && delay >= 180 && !muted);
  const state = pending && (status === 'accepted' || status === 'untested' || status === 'preview')
    ? (data.mode === 'preview' ? '待预览' : '待发送') : workerLabels[status];
  return (
    <div role="group" aria-label="邮件通知" className="alert-pool" data-status={cached ? 'muted' : issue ? 'alert' : undefined}>
      <div className="alert-pool-reading">
        <h4>邮件通知</h4>
        <Badge tone={cached ? 'muted' : stale ? 'pit' : 'flesh'}>{cached ? '当前状态未知' : heartbeat}</Badge>
      </div>
      {!cached && <>
        {muted && <span>邮件已暂停至 {formatDateTime(data.muted_until)}</span>}
        <div>邮件待发 {pending} 封{pending > 0 && ' · 最久等待 ' + formatDuration(delay)}
          {retrying > 0 && ' · 待重试 ' + retrying + ' 封'}{uncertain > 0 && ' · 待核对 ' + uncertain + ' 封'}
        </div>
        <span className="hint">投递状态 · {state}
          {first !== undefined && `。在「告警历史」中检索 #${first}，查看首封待核对邮件`}
          {uncertain > 0 && '。请运维核对邮件投递记录，避免重复发送。'}
        </span>
      </>}
    </div>
  );
}

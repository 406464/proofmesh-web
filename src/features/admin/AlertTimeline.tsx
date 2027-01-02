import type { AlertDetail, AlertEvent, AlertIncident } from '@/api/types';
import { Badge } from '@/components/ui';
import { formatDateTime, formatDuration } from '@/core/format';
import { eventLabels, journalLabels } from './alertHistory';
import { EmailReceipt } from './AlertEmail';

function stamp(seconds: number) {
  return formatDateTime(seconds) + ':' + String(Math.floor(seconds) % 60).padStart(2, '0');
}

export function IncidentLabel({ item }: { item: AlertIncident }) {
  const urgent = item.level === 2;
  return (
    <div className="incident-label">
      <Badge tone={item.resolved === null ? (urgent ? 'pit' : 'skin') : 'flesh'}>
        {item.resolved === null ? '未恢复' : '已恢复'}
      </Badge>
      <span data-level={item.resolved === null ? item.level : undefined}>{urgent ? '紧急' : '预警'}</span>
      <span>{item.source}</span>
    </div>
  );
}

function Delivery({ event, preview }: { event: AlertEvent; preview: boolean }) {
  if (event.kind === 'imported') return <span className="hint">迁移前的投递记录不可用</span>;
  const { sent, seq, channel, email } = event;
  const status = sent === null ? (preview ? '待预览' : email ? 'QQ 待发送' : '待发送')
    : channel === 'preview' ? '已预览' : channel === 'qq' ? 'QQ 已受理'
    : channel === 'backup' ? '备用通道受理' : '已处理';
  return (
    <>
      <span className="hint">
        {seq !== null && `通知 #${seq} · `}{status}{sent !== null && ' · ' + stamp(sent)}
      </span>
      {email && <div className="incident-label">
        <EmailReceipt receipt={email} preview={preview} />
        <span>{email.sent !== null && stamp(email.sent) + ' · '}尝试 {email.attempts} 次</span>
      </div>}
    </>
  );
}

const priorities = ['紧急', '警报', '严重', '错误', '警告', '通知', '信息', '调试'];

function Journal({ journal }: { journal: AlertEvent['journal'] }) {
  return (
    <section className="incident-logs">
      <div className="incident-label"><strong>关联日志</strong><span className="hint">{journalLabels[journal.state]}</span></div>
      {journal.entries.length > 0 && <ul>
        {journal.entries.map(({ ts, priority, unit, summary }, i) => (
          <li key={i}>
            <span className="hint">{stamp(ts)} · {unit} · {priorities[priority]}</span>
            <span>{summary}</span>
          </li>
        ))}
      </ul>}
    </section>
  );
}

export function AlertTimeline({ data, preview }: { data: AlertDetail; preview: boolean }) {
  const { now, incident, advice, events } = data;
  return (
    <>
      <div className="stack" data-gap="sm">
        <IncidentLabel item={incident} />
        <h3>{incident.title}</h3>
        <span className="hint">规则 {incident.key} · 最新记录 {stamp(incident.updated)}</span>
        <dl className="incident-facts">
          <div><dt>开始时间</dt><dd>{stamp(incident.started)}</dd></div>
          <div><dt>恢复时间</dt><dd>{incident.resolved === null ? '未恢复' : stamp(incident.resolved)}</dd></div>
          <div><dt>持续时间</dt><dd>{formatDuration((incident.resolved ?? now) - incident.started)}</dd></div>
        </dl>
      </div>
      <section className="stack" data-gap="sm" aria-label="排查建议">
        <h3>排查建议</h3>
        {advice.length ? <ol className="incident-advice">
          {advice.map((entry, i) => <li key={i}>{entry}</li>)}
        </ol> : <p className="hint">暂无建议。</p>}
      </section>
      <section className="stack" data-gap="sm" aria-label="告警时间线">
        <h3>告警时间线</h3>
        <p className="hint">
          {preview ? '本次为预览，未对外发送通知。' : '平台受理后仍需确认收件人是否收到。'}
          日志仅显示事件前后各 2 分钟内的脱敏摘要，时间接近并不能确定故障原因。
        </p>
        <ol className="incident-events">
          {events.map((event, index) => (
            <li key={event.seq ?? 'import-' + index} data-kind={event.kind}>
              <div className="incident-label"><strong>{eventLabels[event.kind]}</strong><span>{stamp(event.created)}</span></div>
              <p>{event.body}</p>
              <Delivery event={event} preview={preview} />
              <Journal journal={event.journal} />
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

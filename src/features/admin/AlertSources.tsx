import type { AdminAlerts, AdminAlertSource } from '@/api/types';
import { Badge, type BadgeTone } from '@/components/ui';

const states: Record<AdminAlertSource['state'], [BadgeTone, string]> = {
  ok: ['flesh', '采集正常'],
  alert: ['pit', '有异常'],
  unknown: ['skin', '数据不可用'],
  disabled: ['muted', '未接入'],
  maintenance: ['muted', '维护中'],
};

export function validSources(rows: AdminAlerts['sources']) {
  if (rows === undefined) return true;
  return Array.isArray(rows) && rows.length > 0 && rows.every((row) =>
    row && typeof row.id === 'string' && row.id.trim() && typeof row.label === 'string' && row.label.trim() &&
    typeof row.state === 'string' && Object.hasOwn(states, row.state) && typeof row.detail === 'string'
  ) && new Set(rows.map((row) => row.id)).size === rows.length;
}

export function pointsEnabled(data: AdminAlerts) {
  // Only the old monitor required a Points file on every deployment.
  return !data.sources || data.sources.some((row) => row.id === 'points' && row.state !== 'disabled');
}

function sourceStatus({ id, state }: AdminAlertSource, active: AdminAlerts['active'], stale: boolean) {
  if (stale || state === 'disabled' || state === 'maintenance') return 'muted';
  // A probe failure is both an incident and an absence of measurements.
  if (state === 'unknown') {
    return active.some((item) => item.key === id && item.level === 2) ? 'alert' : 'warning';
  }
  return state;
}

export function AlertSources({ data, cached }: { data: AdminAlerts; cached: boolean }) {
  if (!data.sources) return (
    <p className="hint">
      积分出站查询{data.probes.outbox ? '已启用' : '未启用'} · 核验队列采集{data.probes.cluster ? '已启用' : '未启用'}
    </p>
  );
  const age = data.sample_age_s;
  const stale = cached || age === null || age < 0 || age >= 180;
  return (
    <section className="stack" data-gap="sm" aria-label="关键数据监控">
      <h3>关键数据监控</h3>
      {stale && <p className="hint">无法获得最新采样，当前状态未知。</p>}
      <div className="alert-pools">
        {data.sources.map((source) => {
          const { id, label, state, detail } = source;
          const [tone, description] = states[state];
          return (
            <div key={id} className="alert-pool" data-status={sourceStatus(source, data.active, stale)}>
              <div className="alert-pool-reading">
                <h4>{label}</h4>
                <Badge tone={stale ? 'muted' : tone}>{stale ? '待刷新' : description}</Badge>
              </div>
              {!stale && detail && <span className="hint">{detail}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

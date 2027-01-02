import type { AdminAlertPool, AdminAlerts } from '@/api/types';
import { Badge } from '@/components/ui';
import { formatDuration, formatInteger, formatPercent } from '@/core/format';

const names: Record<AdminAlertPool['id'], string> = {
  solve_pool: '解题池', compute_pool: '算力池', experiment_pool: '实验池',
};

export function validPools(rows: AdminAlerts['pools']) {
  if (rows === undefined) return true; // Older monitor without pool telemetry.
  return Array.isArray(rows) && rows.length <= Object.keys(names).length &&
    rows.every((row) => row && typeof row.id === 'string' && Object.hasOwn(names, row.id) &&
      (row.ratio === null || Number.isFinite(row.ratio)) &&
      (row.age_s === null || Number.isFinite(row.age_s)) &&
      Number.isSafeInteger(row.rejected) && row.rejected >= 0 &&
      Number.isSafeInteger(row.retry) && row.retry >= 0 && typeof row.covered === 'boolean') &&
    new Set(rows.map((row) => row.id)).size === rows.length;
}

function fresh(age: number | null) {
  return age !== null && age >= 0 && age < 180;
}

function poolStatus(pool: AdminAlertPool | undefined, data: AdminAlerts, stale: boolean) {
  if (stale || !pool) return 'muted';
  // A pool can have open rejections even after its balance has been replenished.
  const keys = new Set(['level', 'rejected', 'retry', 'heartbeat'].map((kind) => kind + '.' + pool.id));
  if (pool.id === 'experiment_pool') keys.add('breaker');
  const incidents = data.active.filter(({ key }) => keys.has(key));
  if (incidents.some(({ level }) => level === 2)) return 'alert';
  if (pool.ratio === null || !fresh(pool.age_s)) return 'muted';
  if (pool.ratio <= 0) return 'alert';
  if (incidents.length || pool.ratio < data.low_pct / 100 || !pool.covered) return 'warning';
  return 'ok';
}

function percent(ratio: number) {
  // Do not round a small positive balance down to zero.
  if (ratio > 0 && ratio < 0.001) return '< 0.1%';
  if (ratio < 0 && ratio > -0.001) return (ratio * 100).toPrecision(2) + '%';
  return formatPercent(ratio * 100);
}

function PoolLevel({ pool, low, stale }: { pool: AdminAlertPool; low: number; stale: boolean }) {
  const { ratio, age_s: age, rejected, retry, covered } = pool;
  const missing = age === null || ratio === null;
  const expired = stale || !fresh(age);
  const current = !missing && !expired;
  const below = current && ratio < low / 100;
  return (
    <>
      <div className="alert-pool-reading">
        {current ? <>
          <strong>{below && percent(ratio) === low + '%' ? '< ' + low + '%' : percent(ratio)}</strong>
          {below ? <Badge tone="pit">{ratio <= 0 ? '余额非正' : '低于阈值'}</Badge> :
            <span className="hint">{formatDuration(age)}前</span>}
        </> : <span className="hint">{missing ? '暂无心跳' : '已过期 · 上次 ' + percent(ratio)}</span>}
      </div>
      <div aria-hidden="true" className="alert-pool-track" data-low={below}>
        {current && <span style={{ width: Math.max(0, Math.min(100, ratio * 100)) + '%' }} />}
      </div>
      <div>拒付 <b>{formatInteger(rejected)}</b> 次 · 缺水重试 <b>{formatInteger(retry)}</b> 次</div>
      {(!covered || !current) && <div className="hint">数据不完整，仅列已观测事件</div>}
    </>
  );
}

export function AlertPools({ data, cached }: { data: AdminAlerts; cached: boolean }) {
  if (!data.pools) return <p className="hint">本次快照未提供各池水位和事件统计。</p>;
  const stale = cached || !fresh(data.sample_age_s);
  return (
    <section className="stack" data-gap="sm" aria-label="积分池概况">
      <h3>积分池概况</h3>
      <p className="hint">{stale ? '采样不可用，以下仅为上次记录。' : ''}水位按目标余额计算，事件统计最近 5 分钟。</p>
      <div className="alert-pools">
        {Object.entries(names).map(([id, name]) => {
          const pool = data.pools?.find((row) => row.id === id);
          return (
            <section key={id} aria-label={name} className="alert-pool" data-status={poolStatus(pool, data, stale)}>
              <h4>{name}</h4>
              {pool ? <PoolLevel pool={pool} low={data.low_pct} stale={stale} /> : <p className="hint">未上报</p>}
            </section>
          );
        })}
      </div>
    </section>
  );
}

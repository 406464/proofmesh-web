import type { LiveCapacityTier } from '@/api/live';
import { formatInteger } from '@/core/format';

interface Props {
  capacity?: Record<string, LiveCapacityTier>;
  caption?: string;
}

export function VerifierCapacityTable({ capacity, caption = '各验证档位' }: Props) {
  const tiers = Object.entries(capacity ?? {});
  if (!tiers.length) return null;
  const legacy = tiers.some(([, row]) => row.reported === undefined);
  const partial = tiers.some(([, row]) => row.reported === false || row.free_slots == null || row.workers == null);
  const missingQueue = tiers.some(([, row]) => row.queue_reported === false);
  return (
    <div className="stack" data-gap="sm">
      <table className="capacity">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">档位</th>
            <th scope="col">Worker</th>
            <th scope="col">空闲槽位</th>
            <th scope="col">排队</th>
          </tr>
        </thead>
        <tbody>
          {tiers.map(([tier, row]) => (
            <tr key={tier} data-idle={row.reported === false || !row.workers ? 'true' : undefined}>
              <th scope="row">{tier}</th>
              {row.reported === false ? (
                <td colSpan={2}>未上报</td>
              ) : (
                <>
                  <td>{formatInteger(row.workers)}</td>
                  <td>{formatInteger(row.free_slots)}</td>
                </>
              )}
              <td>{row.queue_reported === false ? '—' : formatInteger(row.queued)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        各档位可能共用槽位，请勿相加。
        {partial && '部分档位数据不完整，未上报的容量无法判断。'}
        {missingQueue && '“—”表示未提供该档位的排队数。'}
        {legacy && '旧版数据未区分零值和未上报。'}
      </p>
    </div>
  );
}

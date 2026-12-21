import type { LiveVerifiers } from '@/api/live';
import { formatInteger } from './format';

export const EMPTY_VERIFIER_POOL_HINT = '旧接口返回空池，无法据此判断独立 Verifier 在线数。';

// A zero total can be the compatibility response. Zero online with a nonzero
// registered count is a real measurement and must stay visible.
export function verifierPoolStats(pool?: LiveVerifiers) {
  const empty = pool?.total_workers === 0;
  return {
    empty,
    online: empty ? '—' : formatInteger(pool?.online_workers),
    registration: empty ? EMPTY_VERIFIER_POOL_HINT : `已登记 ${formatInteger(pool?.total_workers)}`,
    slots: empty ? '—' : `${formatInteger(pool?.busy_slots)} / ${formatInteger(pool?.total_slots)}`,
  };
}

/* Number and duration formatting (zh-CN). Missing values render as an em dash. */

const DASH = '—';

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatInteger(value: number | null | undefined): string {
  return isNumber(value) ? Math.round(value).toLocaleString('zh-CN') : DASH;
}

/** 12,345 → "1.2 万", 259,053,267 → "2.59 亿". */
export function formatCompact(value: number | null | undefined): string {
  if (!isNumber(value)) return DASH;
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${trim(value / 1e8, 2)} 亿`;
  if (abs >= 1e4) return `${trim(value / 1e4, 1)} 万`;
  return formatInteger(value);
}

export function formatPercent(value: number | null | undefined): string {
  return isNumber(value) ? `${trim(value, 1)}%` : DASH;
}

/** Seconds → "45 秒" / "12 分" / "6.1 小时" / "3.6 天" (one unit, fits a stat tile). */
export function formatDuration(seconds: number | null | undefined): string {
  if (!isNumber(seconds) || seconds < 0) return DASH;
  if (seconds < 60) return `${Math.floor(seconds)} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分`;
  if (seconds < 48 * 3600) return `${trim(seconds / 3600, 1)} 小时`;
  return `${trim(seconds / 86400, 1)} 天`;
}

/** Milliseconds → "480 ms" / "7.4 s" / "2.3 min". */
export function formatMillis(value: number | null | undefined): string {
  if (!isNumber(value) || value < 0) return DASH;
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${trim(value / 1000, 1)} s`;
  return `${trim(value / 60_000, 1)} min`;
}

/** Unix seconds → "HH:MM:SS" in local time. */
export function formatClock(unixSeconds: number | null | undefined, withOffset = false): string {
  if (!isNumber(unixSeconds)) return DASH;
  return new Date(unixSeconds * 1000).toLocaleTimeString('zh-CN', {
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: withOffset ? 'shortOffset' : undefined,
  });
}

/** Unix seconds → "YYYY-MM-DD HH:MM" in local time (the admin notice table's stamp). */
export function formatDateTime(unixSeconds: number | null | undefined): string {
  if (!isNumber(unixSeconds) || unixSeconds <= 0) return DASH;
  const date = new Date(unixSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A finished task with no open leaves does not indicate an environment failure. */
export function formatSolvabilityTag(tag: string): string {
  return tag === 'no_open_nodes' ? '无开放节点' : tag;
}

function trim(value: number, digits: number): string {
  return Number(value.toFixed(digits)).toString();
}

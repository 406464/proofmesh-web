/* Patrol queue labels and pure formatting helpers (issue #642 slice 3).
 *
 * Wording stays neutral: classes and review states are described by what they
 * are, never by novelty or ownership claims (issue #642 discipline).
 */

import type { BadgeTone } from '@/components/ui';
import type { PatrolReviewState, PatrolStatusClass } from '@/api/types';

export const PATROL_STATUS_META: Record<PatrolStatusClass, { label: string; tone: BadgeTone }> = {
  goldbach_proved: { label: 'Goldbach 已证', tone: 'skin' },
  merged: { label: '已合并', tone: 'skin' },
  preflight_passed: { label: '预检通过', tone: 'flesh' },
  closed_subtree: { label: '子树闭合', tone: 'muted' },
};

export const PATROL_REVIEW_META: Record<PatrolReviewState, { label: string; tone: BadgeTone }> = {
  pending: { label: '待复核', tone: 'flesh' },
  reviewed: { label: '已复核', tone: 'skin' },
  literature_covered: { label: '文献覆盖', tone: 'muted' },
  needs_recheck: { label: '需补充验证', tone: 'pit' },
  hold_publication: { label: '暂缓公开', tone: 'pit' },
};

/** Review states a human can record; `pending` is only a starting value. */
export const PATROL_REVIEW_CHOICES: PatrolReviewState[] = [
  'reviewed',
  'literature_covered',
  'needs_recheck',
  'hold_publication',
];

export function patrolStatusInfo(status: string | null | undefined): { label: string; tone: BadgeTone } {
  const meta = status ? PATROL_STATUS_META[status as PatrolStatusClass] : undefined;
  return meta ?? { label: status || '未知', tone: 'muted' };
}

export function patrolReviewInfo(state: string | null | undefined): { label: string; tone: BadgeTone } {
  const meta = state ? PATROL_REVIEW_META[state as PatrolReviewState] : undefined;
  return meta ?? { label: state || '未知', tone: 'muted' };
}

/** Unix seconds → local `MM-DD HH:MM` (patrol timestamps are `now_seconds()`). */
export function formatPatrolTime(seconds: number | null | undefined): string {
  if (!seconds) return '—';
  const date = new Date(seconds * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Whether a fetch failure means "the patrol route group is not enabled":
 *  404 when the request falls through to the Python Host, 503 while unwired. */
export function isPatrolUnavailable(error: unknown): boolean {
  const status = (error as { status?: number } | null | undefined)?.status;
  return status === 404 || status === 503;
}

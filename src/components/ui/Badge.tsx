import type { ReactNode } from 'react';

export type BadgeTone = 'flesh' | 'skin' | 'pit' | 'muted';

/** Small status pill; colour comes from the shared `[data-tone]` palette. */
export function Badge({ tone = 'muted', children, title }: { tone?: BadgeTone; children: ReactNode; title?: string }) {
  return (
    <span className="badge" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

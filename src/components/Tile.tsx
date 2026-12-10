/* Shared presentational primitives.
 *
 * Each one reproduces an Engine helper so feature code stays declarative:
 *   Tile    → the Metro live tile (window/track/peek/metric face/footer)
 *   Badge   → `badge(text)` chips
 *   CopyButton / useCopy → `data-copy` + #copy-banner feedback
 *   FeedRow → `feed(id, rows)` result feed
 */

import { useCallback, type ReactNode } from 'react';
import { useUI } from '@/core/ui';
import type { Tone } from './tone';
import { MergedTileArt } from './icons';

export interface TileProps {
  href: string;
  title: ReactNode;
  /** Element id of the anchor (the Engine put `id="open-task-link"` on one tile). */
  id?: string;
  /** Element id of the sliding second face. */
  peekId?: string;
  /** Secondary face that slides in under the metric (`.tile-peek`). */
  peek?: ReactNode;
  footer: string;
  art?: ReactNode;
  children: ReactNode;
  onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}

export function Tile({ href, title, id, peekId, peek, footer, art, children, onNavigate }: TileProps) {
  return (
    <article>
      <a className="tile" href={href} id={id} onClick={onNavigate}>
        <h3>{title}</h3>
        <div className="tile-window">
          <div className="tile-track">
            <div className="metric-face">{children}</div>
            <div className="tile-peek" id={peekId} aria-hidden="true">
              {peek}
            </div>
          </div>
        </div>
        <span className="tile-footer">
          <span className="tile-destination">{footer}</span>
          {art ?? null}
        </span>
      </a>
    </article>
  );
}

export function MergedTileIcon() {
  return <MergedTileArt className="tile-art" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" focusable="false" />;
}

export function Badge({ children, tone }: { children: ReactNode; tone?: Tone }) {
  return <span className={tone ? `badge ${tone}` : 'badge'}>{children}</span>;
}

/** Clipboard helper with the Engine's banner feedback. */
export function useCopy() {
  const { toast } = useUI();
  return useCallback(
    async (text: string, label = '已复制') => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else {
          const area = document.createElement('textarea');
          area.value = text;
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.append(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }
        toast(label, 'accent');
        return true;
      } catch {
        toast('复制失败，请手动选择文本', 'danger');
        return false;
      }
    },
    [toast],
  );
}

export function CopyButton({
  value,
  children = '复制',
  className,
  label,
  disabled,
}: {
  value: string | (() => string);
  children?: ReactNode;
  className?: string;
  label?: string;
  disabled?: boolean;
}) {
  const copy = useCopy();
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onClick={() => void copy(typeof value === 'function' ? value() : value, label ?? '已复制')}
    >
      {children}
    </button>
  );
}

export function FeedRow({ title, detail, outcome }: { title: string; detail: string; outcome?: string }) {
  return (
    <div className={outcome ? `feed ${outcome}` : 'feed'}>
      {title}
      <small>{detail}</small>
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="note">{children}</p>;
}

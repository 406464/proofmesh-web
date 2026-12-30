import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CopyButton } from './CopyButton';
import { Modal } from './Modal';
import { leanReaderLines, leanTokenClass } from '@/core/lean';
import './LeanCode.css';

export interface LeanCodeProps {
  code: string;
  title?: ReactNode;
  /** Number shown for the first line. */
  startLine?: number;
  /** Initial soft-wrap state; the reader can toggle it. */
  wrap?: boolean;
  /** Maximum body height in px before it scrolls. */
  maxHeight?: number;
  /** Accessible name of the copy button. */
  copyLabel?: string;
  /** Allow opening the full code in an unconstrained modal on demand. */
  expandable?: boolean;
  /** Optional download callback (e.g. downloading a .lean file). */
  onDownload?: () => void;
  /** Button text for the download action (default: "下载 .lean"). */
  downloadLabel?: string;
}

/** CopyButton prefixes its label with “复制”, so pass only the object noun. */
const copyNoun = (label: string) => (label.startsWith('复制') ? label.slice(2) || label : label);

const GROUP_SIZE = 50;

function renderSource(code: string, startLine: number) {
  const lines = leanReaderLines(code);
  const rows = lines.map((line, index) => (
    <span className="lean-line" key={index}>
      <span className="lean-ln" aria-hidden="true">{startLine + index}</span>
      <span className="lean-src">
        {typeof line === 'string' ? line : line.map((token, position) => {
          const className = leanTokenClass(token.kind);
          return className ? <span key={position} className={className}>{token.text}</span> : token.text;
        })}
      </span>
    </span>
  ));
  // Group plain-text rows for browser-managed offscreen layout. All the text
  // stays in the DOM for find-in-page, selection and assistive technology.
  const content = typeof lines[0] === 'string' && rows.length > GROUP_SIZE
    ? Array.from({ length: Math.ceil(rows.length / GROUP_SIZE) }, (_, index) => {
        const group = rows.slice(index * GROUP_SIZE, (index + 1) * GROUP_SIZE);
        return (
          <span className="lean-line-group" key={index}
            style={{ '--lean-group-size': `${group.length * 1.65}em` } as CSSProperties}>
            {group}
          </span>
        );
      })
    : rows;
  return { content: <code>{content}</code>, lastLine: startLine + rows.length - 1 };
}

/** Read-only Lean 4 source with a line-number gutter. Text only: no HTML injection. */
export function LeanCode({
  code,
  title,
  startLine = 1,
  wrap = true,
  maxHeight,
  copyLabel = '复制代码',
  expandable = false,
  onDownload,
  downloadLabel = '下载 .lean',
}: LeanCodeProps) {
  const [wrapped, setWrapped] = useState(wrap);
  const [expandedHeight, setExpandedHeight] = useState<number | null>(null);
  const expanded = expandable && expandedHeight !== null;
  const { content, lastLine } = useMemo(() => renderSource(code, startLine), [code, startLine]);
  // A stable portal target lets the dialog borrow the original <pre>. Only
  // the surrounding scroll region changes, even for a multi-thousand-line file.
  const [pre] = useState(() => expandable && typeof document !== 'undefined' ? document.createElement('pre') : null);
  const scroll = useRef({ top: 0, left: 0 });
  const attach = useCallback((region: HTMLDivElement | null) => {
    if (!pre || !region) return;
    region.append(pre);
    if (scroll.current.top) region.scrollTop = scroll.current.top;
    if (scroll.current.left) region.scrollLeft = scroll.current.left;
    return () => {
      scroll.current = { top: region.scrollTop, left: region.scrollLeft };
    };
  }, [pre]);
  const bodyStyle = {
    '--lean-gutter': `${String(lastLine).length}ch`,
    maxHeight: expanded ? '65vh' : maxHeight,
  } as CSSProperties;
  const regionLabel = typeof title === 'string' ? `${title}（Lean 源码）` : 'Lean 源码';
  const reader = (
    <div ref={attach} className="lean-code-body" style={bodyStyle} role="region" aria-label={regionLabel} tabIndex={0}>
      {pre ? null : <pre>{content}</pre>}
    </div>
  );
  const wrapToggle = (
    <button
      type="button"
      className="lean-code-toggle"
      aria-pressed={wrapped}
      onClick={() => setWrapped((value) => !value)}
    >
      自动换行
    </button>
  );
  const close = () => setExpandedHeight(null);

  return (
    <>
      {pre ? createPortal(content, pre) : null}
      <figure className="lean-code" data-wrap={wrapped ? 'true' : 'false'}>
        {title ? <figcaption className="lean-code-title">{title}</figcaption> : null}
        <div className="lean-code-actions">
          {wrapToggle}
          {expandable ? (
            <button
              type="button"
              className="lean-code-toggle"
              aria-haspopup="dialog"
              onClick={() => setExpandedHeight(pre?.parentElement?.offsetHeight ?? 0)}
            >
              查看完整
            </button>
          ) : null}
          {onDownload ? (
            <button
              type="button"
              className="lean-code-toggle"
              onClick={onDownload}
            >
              {downloadLabel}
            </button>
          ) : null}
          <CopyButton text={code} label={copyNoun(copyLabel)} />
        </div>
        {expanded ? <div aria-hidden="true" style={{ gridColumn: '1 / -1', height: expandedHeight }} /> : reader}
      </figure>
      {expandable ? (
        <Modal
          open={expanded}
          onClose={close}
          title={typeof title === 'string' ? title : '完整 Lean 源码'}
          size="lg"
          footer={
            <>
              {onDownload ? (
                <button type="button" className="button button-small button-quiet" onClick={onDownload}>
                  {downloadLabel}
                </button>
              ) : null}
              <CopyButton text={code} label={copyNoun(copyLabel)} />
              <button type="button" className="button button-small button-primary" onClick={close}>
                关闭
              </button>
            </>
          }
        >
          <figure className="lean-code" data-wrap={wrapped ? 'true' : 'false'}>
            <div className="lean-code-actions">{wrapToggle}</div>
            {reader}
          </figure>
        </Modal>
      ) : null}
    </>
  );
}

/* Collapsible Lean source block with token highlighting and wrap toggle.
 *
 * Replaces the Engine's createLeanBlock/updateLeanPre DOM helpers. Used by the
 * merged proof, the shared prelude and announcement Lean snippets.
 */

import { useMemo, useState } from 'react';
import { leanDisplay, tokenizeLean, wrapLabel } from '@/core/lean';
import { MarkdownBody } from './MarkdownPreview';

export interface LeanBlockProps {
  id?: string;
  /** Toggle label, e.g. "共享前置声明 · shared_prelude（Lean 4）". */
  title: string;
  source: string;
  defaultOpen?: boolean;
  /** Show the "复制源码" control (defaults to true). */
  copyable?: boolean;
  onCopy?: () => void;
  className?: string;
  /** DOM ids kept for stylesheet parity (`#toggle-prelude`, `#prelude`, ...). */
  ids?: { toggle?: string; copy?: string; wrap?: string; pre?: string };
}

export function LeanBlock({
  id,
  title,
  source,
  defaultOpen = false,
  copyable = true,
  onCopy,
  className,
  ids,
}: LeanBlockProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [smartWrap, setSmartWrap] = useState(true);
  const view = useMemo(() => leanDisplay(source ?? '', smartWrap), [source, smartWrap]);
  const tokens = useMemo(() => tokenizeLean(view.display), [view.display]);

  return (
    <div className={className ? `lean-block ${className}` : 'lean-block'} id={id}>
      <div className="lean-header">
        <button
          type="button"
          className="lean-toggle"
          id={ids?.toggle}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {(open ? '▾ ' : '▸ ') + title}
        </button>
        {copyable ? (
          <div className="lean-cmd-bar">
            <button type="button" className="lean-cmd" id={ids?.copy} onClick={onCopy}>
              复制源码
            </button>
            <button
              type="button"
              className="lean-cmd"
              id={ids?.wrap}
              aria-pressed={smartWrap}
              onClick={() => setSmartWrap((value) => !value)}
            >
              {wrapLabel(source ?? '', smartWrap)}
            </button>
          </div>
        ) : null}
      </div>
      <pre
        className={`lean-code${smartWrap ? '' : ' is-raw'}`}
        id={ids?.pre}
        tabIndex={0}
        hidden={!open}
      >
        {tokens.map((token, index) =>
          token.className ? (
            <span key={index} className={token.className}>
              {token.text}
            </span>
          ) : (
            token.text
          ),
        )}
      </pre>
    </div>
  );
}

/** Inline Lean snippet inside notes/announcements (fenced ```lean blocks). */
export function LeanSnippet({ source }: { source: string }) {
  return <MarkdownBody source={`\`\`\`lean\n${source}\n\`\`\``} />;
}

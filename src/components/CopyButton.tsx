import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon } from './icons';

type CopyState = 'idle' | 'copied' | 'failed';

const RESET_MS = 2000;

/** Copies `text` to the clipboard and announces the result to screen readers. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<CopyState>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), RESET_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      /* Clipboard API needs a secure context; the text stays selectable. */
      setState('failed');
    }
  };

  return (
    <>
      <button
        type="button"
        className="copy-button"
        data-state={state}
        aria-label={`复制${label}`}
        onClick={() => void copy()}
      >
        {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
        <span>{state === 'copied' ? '已复制' : state === 'failed' ? '请手动复制' : '复制'}</span>
      </button>
      <span className="sr-only" role="status">
        {state === 'copied' ? `${label}已复制` : state === 'failed' ? `无法访问剪贴板，请手动复制${label}` : ''}
      </span>
    </>
  );
}

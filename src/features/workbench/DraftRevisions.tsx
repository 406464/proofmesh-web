import { useLayoutEffect, useState } from 'react';
import type { NodeRow } from '@/api/types';
import { CopyButton } from '@/components/ui';
import { useUnsavedDraftGuard } from '@/core/chunkRecovery';

const emptyText = { proofBody: '', helpers: '', importsRaw: '' };
type DraftText = typeof emptyText;
interface Draft extends DraftText {
  nodeId: string;
  version?: number;
  revision: number;
}

function hasText(draft: Draft) {
  return Boolean(draft.proofBody || draft.helpers || draft.importsRaw);
}

// The editor is keyed by task and signed-in session. Keep private text only in
// that editor, independently of which lease is currently eligible to verify it.
export function useDraftRevisions(
  nodeId: string, selected: NodeRow | null, setDraftDirty?: (dirty: boolean) => void,
) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const version = selected?.version;
  const matches = (draft: Draft) => draft.nodeId === nodeId && draft.version === version;
  const current = selected && drafts.find(matches);
  // Keep a removed or superseded draft selectable for copying, but never send
  // it as the proof of a different proposition without an explicit decision.
  const previous = !current ? drafts.find((draft) => draft.nodeId === nodeId && hasText(draft)) : undefined;
  const draft = current ?? previous ?? { ...emptyText, nodeId, version, revision: 0 };
  const readOnly = !selected || Boolean(previous);
  const dirty = drafts.some(hasText);
  useUnsavedDraftGuard(dirty);
  useLayoutEffect(() => { setDraftDirty?.(dirty); }, [dirty, setDraftDirty]);

  function write(changes: Partial<DraftText>) {
    if (!selected) return;
    setDrafts((all) => {
      const existing = all.find(matches);
      const next = {
        ...emptyText, ...existing, ...changes, nodeId, version, revision: (existing?.revision ?? 0) + 1,
      };
      return [next, ...all.filter((item) => !matches(item))];
    });
  }

  function updateDraft(field: keyof DraftText, value: string) {
    if (!readOnly) write({ [field]: value });
  }

  function startVersion(reuse: boolean) {
    if (!previous) return;
    const { proofBody, helpers, importsRaw } = previous;
    write(reuse ? { proofBody, helpers, importsRaw } : emptyText);
  }

  return {
    draft, previous, readOnly, updateDraft, startVersion,
    others: drafts.filter((item) => item !== draft && hasText(item)),
  };
}

export function DraftCopies({ draft, preview = false }: { draft: Draft; preview?: boolean }) {
  const fields = [
    ['草稿正文', draft.proofBody], ['辅助引理', draft.helpers], ['额外导入', draft.importsRaw],
  ];
  return (
    <div className={preview ? 'stack' : 'cluster'}>
      {fields.map(([label, text]) => text && (
        <div key={label}>
          <div className="cluster">
            <span className="hint">{label}</span>
            <CopyButton text={text} label={label} />
          </div>
          {preview && <pre className="wb-pre-plain wb-scroll-pre">{text}</pre>}
        </div>
      ))}
    </div>
  );
}

export function OtherDrafts({ drafts }: { drafts: Draft[] }) {
  if (!drafts.length) return null;
  return (
    <details className="wb-disclosure">
      <summary>其他未保存的草稿（{drafts.length}）</summary>
      {drafts.map((draft) => (
        <details key={JSON.stringify([draft.nodeId, draft.version])} className="wb-disclosure">
          <summary>节点 {draft.nodeId} · 版本 {draft.version ?? '未知'}</summary>
          <DraftCopies draft={draft} preview />
        </details>
      ))}
    </details>
  );
}

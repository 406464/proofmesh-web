/* Review-conclusion dialog for one patrol candidate (issue #642 item 5).
 *
 * Records the human conclusion (confirmed scope is free text, literature
 * coverage, recheck need, publication hold) through the Host review endpoint.
 * The dialog is only mounted for planner/admin callers; the Host enforces the
 * same gate server-side.
 */

import { useState } from 'react';
import { errorMessage } from '@/api/client';
import { commands } from '@/api/endpoints';
import type { PatrolCandidate, PatrolReviewState } from '@/api/types';
import { Modal, useToast } from '@/components/ui';
import { useSession } from '@/core/session';
import { PATROL_REVIEW_CHOICES, PATROL_REVIEW_META, patrolReviewInfo } from './patrol-meta';

export function ReviewModal({
  candidate,
  onClose,
  onDone,
}: {
  candidate: PatrolCandidate;
  onClose: () => void;
  onDone: () => void;
}) {
  const session = useSession();
  const toast = useToast();
  // #99 review: the dialog opens on the candidate's current conclusion.
  // 'pending' is not a reviewable option, so an unreviewed candidate defaults
  // to 'reviewed' — otherwise the select shows no matching option and
  // submitting would silently post the unusable 'pending' state.
  const [state, setState] = useState<PatrolReviewState>(
    PATROL_REVIEW_CHOICES.includes(candidate.review_state)
      ? candidate.review_state
      : 'reviewed',
  );
  const [note, setNote] = useState(candidate.review_note || '');
  const [busy, setBusy] = useState(false);
  const current = patrolReviewInfo(candidate.review_state);

  const submit = async () => {
    // #99 review round 2: re-entry guard before React re-renders the disabled
    // button; a fast double click must not post the review twice.
    if (busy) return;
    setBusy(true);
    try {
      await commands.patrolReview(session.client, {
        task_id: candidate.task_id,
        node_id: candidate.node_id || undefined,
        state,
        note: note.trim() || undefined,
      });
      toast.show('审阅结论已记录', { tone: 'success' });
      onDone();
      onClose();
    } catch (caught) {
      toast.show(errorMessage(caught), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      // #99 review: mask/Esc close is blocked while a submit is in flight so
      // the refresh callback cannot race an unmounted dialog.
      onClose={() => {
        if (!busy) onClose();
      }}
      title={`记录审阅结论 · ${candidate.task_id}${candidate.node_id ? ` / ${candidate.node_id}` : ''}`}
      footer={
        <>
          <button type="button" className="button button-small button-quiet" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="button button-small button-primary"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? '正在记录…' : '记录结论'}
          </button>
        </>
      }
    >
      {/* #99 review round 2: .stack instead of the two-column .form-grid, so
          the hint paragraph keeps full width and no field needs field-wide. */}
      <div className="stack">
        <p className="field-hint">
          当前状态：{current.label}。结论只对巡检队列生效，后续摘要会尊重它，不再重复提醒。
        </p>
        <div className="field">
          <label className="field-label" htmlFor="patrol-review-state">审阅结论</label>
          <select
            className="select"
            id="patrol-review-state"
            value={state}
            onChange={(event) => setState(event.target.value as PatrolReviewState)}
            disabled={busy}
          >
            {PATROL_REVIEW_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {PATROL_REVIEW_META[choice].label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="patrol-review-note">备注（可选）</label>
          <textarea
            className="textarea"
            id="patrol-review-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={busy}
            rows={3}
            placeholder="确认的数学范围、文献对照、是否需要独立重编译、负责跟进的人…"
          />
        </div>
      </div>
    </Modal>
  );
}

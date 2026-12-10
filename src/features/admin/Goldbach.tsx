/* 无 Planner 自动攻关 — Goldbach focus editor (Engine `goldbachEditor`). */

import { useEffect, useState } from 'react';
import { useApi } from '@/core/session';
import { errorMessage } from '@/api/client';
import { commands } from '@/api/endpoints';
import { useUI } from '@/core/ui';
import type { GoldbachFocusState } from './types';

export function GoldbachEditor({
  state,
  onSaved,
}: {
  state: GoldbachFocusState;
  onSaved: () => void;
}) {
  const api = useApi();
  const { toast, setStatus } = useUI();
  const [enabled, setEnabled] = useState(state.value.enabled);
  const [limit, setLimit] = useState(String(state.value.focus_limit));
  const [mode, setMode] = useState(state.value.mode);
  const [taskIds, setTaskIds] = useState(state.value.task_ids.join('\n'));
  const [candidates, setCandidates] = useState<string[]>(state.candidates);
  const [choice, setChoice] = useState('');
  const [expected, setExpected] = useState(state.value);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setCandidates(state.candidates);
    if (choice && !state.candidates.includes(choice)) setChoice('');
    if (!dirty && !busy) {
      setExpected(state.value);
      setEnabled(state.value.enabled);
      setLimit(String(state.value.focus_limit));
      setMode(state.value.mode);
      setTaskIds(state.value.task_ids.join('\n'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.value, state.candidates]);

  const selection = () => taskIds.split(/\s+/).filter(Boolean);

  const missing = state.registered
    ? expected.task_ids.filter((id) => !candidates.includes(id))
    : [];
  const poolStatus = !state.registered
    ? '可提前保存策略，网关首次同步时使用。手动选题请填写 Goldbach 题号。'
    : missing.length
      ? `清单中尚未登记到网关候选池的题号：${missing.join('、')}`
      : '';

  const write = async (value: unknown) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = (await commands.updateSetting(api, {
        key: 'goldbach_focus',
        expected,
        value,
      })) as { value?: typeof expected };
      if (result?.value) setExpected(result.value);
      setDirty(false);
      setFeedback('已保存，下次网关同步时生效。');
      toast('自动攻关设置已保存');
      onSaved();
    } catch (error) {
      if (error instanceof Error && 'status' in error && (error as { status: number }).status === 409) {
        setDirty(false);
      }
      setFeedback(errorMessage(error));
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const manual = mode === 'manual';

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void write({
          enabled,
          focus_limit: Number(limit),
          mode,
          task_ids: selection(),
        });
      }}
      onInput={() => setDirty(true)}
    >
      <p className="note" hidden={!poolStatus}>
        {poolStatus}
      </p>
      <fieldset disabled={busy || !state.editable}>
        <legend>Goldbach 重点题设置</legend>
        <span>
          <label htmlFor="goldbach-enabled">启用自动攻关 </label>
          <input
            id="goldbach-enabled"
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
        </span>
        <span>
          <label htmlFor="goldbach-limit">同时攻关题数 </label>
          <input
            id="goldbach-limit"
            type="number"
            min={1}
            max={100}
            required
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
        </span>
        <span>
          <label htmlFor="goldbach-mode">选题方式 </label>
          <select id="goldbach-mode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="auto">自动从候选池补位</option>
            <option value="manual">仅攻关手动指定的题目</option>
          </select>
        </span>
        <div hidden={!manual}>
          <span>
            <label htmlFor="goldbach-candidates">候选题 </label>
            <select
              id="goldbach-candidates"
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
              {candidates.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </span>
          <button
            type="button"
            disabled={!candidates.length}
            onClick={() => {
              if (!choice) return;
              setTaskIds([...new Set([...selection(), choice])].join('\n'));
              setDirty(true);
            }}
          >
            加入清单
          </button>
          <span>
            <label htmlFor="goldbach-ids">按优先顺序填写题号 </label>
            <textarea
              id="goldbach-ids"
              rows={4}
              placeholder="每行一个候选题号，排在前面的优先"
              required={enabled && manual}
              value={taskIds}
              onChange={(event) => setTaskIds(event.target.value)}
            />
          </span>
        </div>
        <button type="submit">保存攻关设置</button>
        <button
          type="button"
          disabled={!state.overridden}
          onClick={() => {
            setDirty(false);
            void write(null);
          }}
        >
          恢复网关默认值
        </button>
      </fieldset>
      <small>下一轮网关同步时生效。暂停自动攻关后仍同步主站已证题。</small>
      <output id="goldbach-feedback" aria-live="polite">
        {feedback}
      </output>
      <span hidden>{state.value.task_ids.length}</span>
    </form>
  );
}

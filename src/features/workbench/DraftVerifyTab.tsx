/* Sub-tab 7: Draft Lean proof verification via MCP `verify_draft`. */

import { useMemo, useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/client';
import { commands, mcpToolResult } from '@/api/endpoints';
import type { Json, TaskDetail } from '@/api/types';
import { Badge, LeanCode, useToast } from '@/components/ui';
import { formatMillis } from '@/core/format';
import { useSession } from '@/core/session';
import { isVerifierOnlyRoles, parseListInput } from './utils';

interface DraftDiagnostic {
  severity?: string;
  line?: number;
  column?: number;
  message?: string;
}

interface DraftVerifyResult {
  ok?: boolean;
  diagnostics?: DraftDiagnostic[];
  backend?: string;
  duration_ms?: number;
  error?: string;
  stderr?: string;
  stdout?: string;
  output?: string;
  [key: string]: unknown;
}

interface DraftResponse extends DraftVerifyResult {
  job_id?: string;
  pending?: boolean;
  result?: DraftVerifyResult | null;
}

export interface DraftVerifyTabProps {
  task: TaskDetail;
  initialNodeId?: string | null;
  onVerified?: () => void;
}

export function DraftVerifyTab({ task, initialNodeId, onVerified }: DraftVerifyTabProps) {
  const { client, connected, roles, rolesReady } = useSession();
  const toast = useToast();
  const nodes = task.nodes ?? [];
  const canVerify = connected && rolesReady && !isVerifierOnlyRoles(roles);

  const defaultNodeId = useMemo(() => {
    if (initialNodeId && nodes.some((node) => node.node_id === initialNodeId)) return initialNodeId;
    return (
      nodes.find((node) => node.status === 'OPEN' || node.status === 'LEASED' || node.status === 'NEEDS_REPLAN')
        ?.node_id ??
      nodes[0]?.node_id ??
      ''
    );
  }, [initialNodeId, nodes]);

  const [chosenNodeId, setChosenNodeId] = useState('');
  const nodeId = nodes.some((node) => node.node_id === chosenNodeId) ? chosenNodeId : defaultNodeId;
  const [proofBody, setProofBody] = useState('');
  const [helpers, setHelpers] = useState('');
  const [importsRaw, setImportsRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [parsedResult, setParsedResult] = useState<DraftVerifyResult | string | null>(null);
  const [pendingJob, setPendingJob] = useState<string | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((node) => node.node_id === nodeId) ?? null,
    [nodes, nodeId],
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canVerify || busy || pendingJob) return;
    if (!nodeId) {
      setError('请选择目标证明节点');
      return;
    }
    if (!proofBody.trim()) {
      setError('请输入待验证的 Lean 草稿代码');
      return;
    }

    const args: Json = {
      task_id: task.task_id,
      node_id: nodeId,
      proof_body: proofBody,
    };
    const imports = parseListInput(importsRaw);
    if (imports.length) args.imports = imports;
    if (helpers.trim()) args.helpers = helpers;

    await requestVerification('verify_draft', args);
  };

  const requestVerification = async (tool: 'verify_draft' | 'get_verification_job', args: Json) => {
    setBusy(true);
    setError('');
    setParsedResult(null);
    try {
      const response = await commands.callMcpTool(client, tool, args);
      const payload = mcpToolResult<DraftResponse>(response);
      // Native Host returns a job envelope. Older hosts may return a direct result.
      if (payload && typeof payload === 'object' && payload.pending) {
        if (!payload.job_id) throw new Error('验证作业缺少作业 ID');
        setPendingJob(payload.job_id);
        return;
      }
      const unwrapped = payload && typeof payload === 'object' && 'result' in payload
        ? payload.result
        : payload;
      if (!unwrapped) throw new Error('Host 未返回草稿验证结果');
      setPendingJob(null);
      setParsedResult(unwrapped);
      if (unwrapped && typeof unwrapped === 'object' && unwrapped.ok === true) {
        toast.show(`草稿编译通过（${nodeId}）`, { tone: 'success' });
      } else if (unwrapped && typeof unwrapped === 'object' && unwrapped.ok === false) {
        toast.show(`草稿编译未通过，请查看诊断信息`, { tone: 'error' });
      } else {
        toast.show('草稿验证已返回结果', { tone: 'info' });
      }
      onVerified?.();
    } catch (caught) {
      const msg = errorMessage(caught);
      setError(msg);
      toast.show(msg, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="card stack" aria-label="草稿验证">
        <div className="section-head">
          <div>
            <h2>Lean 草稿验证（MCP verify_draft）</h2>
            <p className="hint">仅编译校验草稿，不会正式提交证明或变更节点状态。</p>
          </div>
        </div>

        {!canVerify ? (
          <div className="wb-callout">
            <strong>需要成员身份方可调用草稿验证</strong>
            <p className="hint">请使用 Prover、Planner 或管理员账号登录后使用远程 Lean 编译草稿校验。</p>
          </div>
        ) : (
          <form
            className="stack"
            onSubmit={(event) => void submit(event)}
            onChange={() => {
              setParsedResult(null);
              setError('');
            }}
          >
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="wb-draft-node">
                  目标节点 *
                </label>
                <select
                  id="wb-draft-node"
                  disabled={busy || Boolean(pendingJob)}
                  className="select"
                  value={nodeId}
                  onChange={(event) => setChosenNodeId(event.target.value)}
                >
                  {nodes.map((node) => (
                    <option key={node.node_id} value={node.node_id}>
                      {node.node_id} · {node.status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="wb-draft-imports">
                  额外导入（imports，可选）
                </label>
                <input
                  id="wb-draft-imports"
                  disabled={busy || Boolean(pendingJob)}
                  className="input wb-mono-input"
                  placeholder="例如 Mathlib.Data.Nat.Prime.Basic"
                  value={importsRaw}
                  onChange={(event) => setImportsRaw(event.target.value)}
                />
              </div>
            </div>

            {selectedNode ? (
              <LeanCode
                code={selectedNode.statement || ''}
                title={`目标命题 · ${selectedNode.node_id}`}
                maxHeight={180}
              />
            ) : null}

            <div className="field">
              <label className="field-label" htmlFor="wb-draft-code">
                草稿 Lean 代码（proof_body）*
              </label>
              <textarea
                id="wb-draft-code"
                disabled={busy || Boolean(pendingJob)}
                className="textarea wb-code-input"
                rows={8}
                required
                placeholder="by&#10;  intro n hn&#10;  omega"
                value={proofBody}
                onChange={(event) => setProofBody(event.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="wb-draft-helpers">
                辅助引理（helpers，可选）
              </label>
              <textarea
                id="wb-draft-helpers"
                disabled={busy || Boolean(pendingJob)}
                className="textarea wb-code-input"
                rows={3}
                placeholder="private lemma aux_step : ..."
                value={helpers}
                onChange={(event) => setHelpers(event.target.value)}
              />
            </div>

            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="cluster">
              {pendingJob ? (
                <>
                  <span role="status">等待验证结果 · {pendingJob}</span>
                  <button
                    type="button"
                    className="button button-small button-primary"
                    disabled={busy}
                    onClick={() => void requestVerification('get_verification_job', { job_id: pendingJob })}
                  >
                    {busy ? '查询中…' : '查询验证结果'}
                  </button>
                  <button
                    type="button"
                    className="button button-small button-quiet"
                    disabled={busy}
                    onClick={() => {
                      setPendingJob(null);
                      setError('');
                    }}
                  >
                    继续编辑（不取消作业）
                  </button>
                </>
              ) : (
                <button type="submit" className="button button-small button-primary" disabled={busy}>
                  {busy ? '正在编译验证…' : '提交草稿验证'}
                </button>
              )}
              {parsedResult !== null ? (
                <button
                  type="button"
                  className="button button-small button-quiet"
                  onClick={() => setParsedResult(null)}
                >
                  清空结果
                </button>
              ) : null}
            </div>
          </form>
        )}
      </section>

      {parsedResult !== null ? <DraftResultPanel result={parsedResult} /> : null}
    </div>
  );
}

function DraftResultPanel({ result }: { result: DraftVerifyResult | string }) {
  if (typeof result === 'string') {
    return (
      <section className="card stack" aria-label="草稿验证结果">
        <div className="section-head">
          <h2>验证返回</h2>
        </div>
        <pre className="wb-pre-plain">{result}</pre>
      </section>
    );
  }

  const ok = result.ok === true;
  const verdict = ok ? '编译通过' : result.ok === false ? '编译未通过' : '未返回编译结论';
  const diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];
  const rawOutput = [result.error, result.stderr, result.stdout, result.output]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n\n');

  return (
    <section className="card stack" aria-label="草稿验证结果">
      <div className="section-head">
        <div className="cluster">
          <h2>验证结果</h2>
          <Badge tone={ok ? 'skin' : 'pit'}>{verdict}</Badge>
          {result.backend ? <Badge tone="muted">后端 {result.backend}</Badge> : null}
          {typeof result.duration_ms === 'number' ? (
            <Badge tone="muted">耗时 {formatMillis(result.duration_ms)}</Badge>
          ) : null}
        </div>
      </div>

      {ok && diagnostics.length === 0 ? (
        <div className="wb-callout">
          <strong>草稿编译通过，无报错或 sorry 诊断。</strong>
        </div>
      ) : null}

      {diagnostics.length > 0 ? (
        <div className="stack" data-gap="sm" role="list" aria-label="编译诊断列表">
          {diagnostics.map((diag, idx) => (
            <div key={idx} className="wb-subcard wb-diagnostic" role="listitem">
              <div className="cluster" style={{ gap: 6 }}>
                <Badge tone={diag.severity === 'warning' ? 'flesh' : 'pit'}>
                  {diag.severity || 'error'}
                </Badge>
                {typeof diag.line === 'number' ? (
                  <span className="wb-mono hint">
                    第 {diag.line} 行{typeof diag.column === 'number' ? `:${diag.column}` : ''}
                  </span>
                ) : null}
              </div>
              <pre className="wb-pre-plain">{diag.message || JSON.stringify(diag)}</pre>
            </div>
          ))}
        </div>
      ) : null}

      {rawOutput ? <pre className="wb-pre-plain">{rawOutput}</pre> : null}
    </section>
  );
}

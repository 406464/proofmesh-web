import { useCallback, useLayoutEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiError, errorMessage } from '@/api/client';
import { hasAgentsCapability, POLL_INTERVAL_MS } from '@/api/config';
import { commands, reads } from '@/api/endpoints';
import type { AgentSlot, AgentsReport } from '@/api/types';
import { formatInteger } from '@/core/format';
import { useQuery } from '@/core/hooks';
import { useSession } from '@/core/session';
import { Badge, CopyButton, DataTable, useConfirm, useToast, type DataColumn } from '@/components/ui';
import {
  agentStatusMeta,
  formatTimestamp,
  isFiniteNumber,
  normalizeAgentQuotaSummary,
  sanitizeSecretError,
  verifyingQuotaMeta,
} from './format';

export interface AgentsSectionProps {
  /** Cache-busting key reflecting current member/session identity. */
  identityKey: string;
  onAccessRevoked: () => void;
}

function onlineAgents(report: AgentsReport) {
  return isFiniteNumber(report.online_count)
    ? report.online_count
    : report.agents.filter((agent) => agent.status === 'working' || agent.status === 'idle').length;
}

export function AgentsSection({ identityKey, onAccessRevoked }: AgentsSectionProps) {
  const { client, bootstrap, memberId, token } = useSession();
  const agentsEnabled = hasAgentsCapability(bootstrap);
  const confirm = useConfirm();
  const toast = useToast();
  const countInputId = useId();

  const agentsQuery = useQuery<AgentsReport>({
    key: agentsEnabled ? `account-agents:${identityKey}` : null,
    enabled: agentsEnabled,
    interval: POLL_INTERVAL_MS,
    fetcher: async (signal) => {
      try {
        return await reads.meAgentsActivity(client, signal);
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 400 || (error.status === 404 && bootstrap.capabilities === undefined))
        ) {
          return await reads.meAgents(client, signal);
        }
        throw error;
      }
    },
  });

  const report = agentsQuery.error instanceof ApiError && agentsQuery.error.unauthorized ? null : agentsQuery.data;
  const maxInstances = report?.max_instances ?? 0;

  const [desiredDraft, setDesiredDraft] = useState<string>('0');
  const [countError, setCountError] = useState('');
  const [busy, setBusy] = useState<'count' | 'stop' | 'revoke' | null>(null);
  const [busySlot, setBusySlot] = useState<number | null>(null);
  // The shared modal serializes confirmations. Guard the actual write synchronously
  // so cancellation can be followed immediately by a new user action.
  const actionPending = useRef(false);
  const [checkingStop, setCheckingStop] = useState(false);
  const latest = useRef<AgentsReport | null>(report);
  useLayoutEffect(() => {
    latest.current = agentsQuery.error ? null : report;
    setCheckingStop(false);
    return () => { latest.current = null; };
  }, [report, agentsQuery.error, agentsQuery.updatedAt]);
  const blocked = busy !== null || checkingStop || Boolean(agentsQuery.error);

  useLayoutEffect(() => {
    if (report && isFiniteNumber(report.desired_count)) {
      setDesiredDraft(String(report.desired_count));
      setCountError('');
    }
  }, [report?.desired_count]);

  const parsedDraft = desiredDraft.trim() === '' ? Number.NaN : Number(desiredDraft);
  const draftValid =
    Number.isInteger(parsedDraft) && parsedDraft >= 0 && parsedDraft <= maxInstances;
  const draftChanged = report !== null && draftValid && parsedDraft !== report.desired_count;

  const changeSlots = useCallback(
    async (target: number | AgentSlot) => {
      const snapshot = latest.current;
      if (actionPending.current || !snapshot) return;
      const slot = typeof target === 'number' ? null : target;
      const next = typeof target === 'number' ? target : snapshot.desired_count - 1;
      if (!Number.isInteger(next) || next < 0 || next > snapshot.max_instances ||
          next === snapshot.desired_count) return;
      setCountError('');
      if (next === 0) {
        const ok = await confirm({
          title: '停用全部并行 Prover 槽位',
          body: (
            <div className="account-impact">
              <strong>期望并行数将从 {snapshot.desired_count} 调整为 0</strong>
              <p>当前在线 {onlineAgents(snapshot)} 个实例，活跃租约 {formatInteger(snapshot.active_leases)} 个。</p>
              <p>所有槽位将停止领取新节点。已有租约不会立即释放，持有有效租约的实例仍可发送心跳。</p>
            </div>
          ),
          confirmLabel: '确认全部停止',
          cancelLabel: '取消',
          tone: 'danger',
        });
        if (!ok || !latest.current || actionPending.current) return;
        if (latest.current.desired_count !== snapshot.desired_count ||
            onlineAgents(latest.current) !== onlineAgents(snapshot) ||
            latest.current.active_leases !== snapshot.active_leases) {
          setCountError('在线节点或租约已变化，请核对后重新确认。');
          return;
        }
      }
      if (slot && !latest.current?.agents.some((row) =>
        row.slot === slot.slot && row.agent_id === slot.agent_id && row.enabled)) {
        setCountError('槽位状态已变化，请刷新后重试。');
        return;
      }
      actionPending.current = true;
      try {
        setBusy(slot ? 'stop' : 'count');
        setBusySlot(slot?.slot ?? null);
        const updated = await commands.setAgents(client, slot ? { stop: [slot.slot] } : { count: next });
        if (!latest.current) return;
        if (updated.desired_count !== next) {
          setCountError('Host 返回的并行数与预期不同，请核对最新节点状态。');
          return;
        }
        toast.show(
          slot ? `槽位 #${slot.slot}（${slot.agent_id}）已停止接收新任务` :
            next === 0 ? '已停用全部并行 Prover 槽位' : `已将期望并行 Prover 数量调整为 ${next}`,
          { tone: 'success' },
        );
      } catch (error) {
        if (!latest.current) return;
        setCountError(sanitizeSecretError(errorMessage(error), token));
      } finally {
        // Configuration responses omit activity IDs. Keep the zero action
        // locked through the activity read so a repeat can't submit it twice.
        if (latest.current) {
          if (next === 0) {
            latest.current = null;
            setCheckingStop(true);
          }
          agentsQuery.refresh();
        }
        actionPending.current = false;
        setBusy(null);
        setBusySlot(null);
      }
    },
    [client, confirm, toast, token, agentsQuery.refresh],
  );

  const onCountSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!report) return;
    if (!draftValid) {
      setCountError(`请输入 0 至 ${maxInstances} 之间的整数。`);
      return;
    }
    if (draftChanged) void changeSlots(parsedDraft);
  };

  const revokeAgent = useCallback(
    async (slot: AgentSlot) => {
      if (actionPending.current || !latest.current || !String(slot.access_id ?? '').trim()) return;
      const ok = await confirm({
        title: '撤销 Agent 访问授权',
        body: (
          <div className="account-impact">
            <strong>槽位 #{slot.slot} · {slot.agent_id}</strong>
            <p>最后心跳 {slot.last_seen_at ? formatTimestamp(slot.last_seen_at) : '尚未连接'}</p>
            {slot.node_id ? <p>当前任务 {slot.node_id}</p> : null}
            <p>该 Agent 当前会话将立即失效，正在解题的租约会被释放。其他槽位和个人访问令牌保留。</p>
          </div>
        ),
        confirmLabel: '确认撤销',
        cancelLabel: '取消',
        tone: 'danger',
      });
      if (!ok || !latest.current || actionPending.current) return;
      const current = latest.current.agents.find((row) => row.slot === slot.slot);
      if (current?.agent_id !== slot.agent_id || current.access_id !== slot.access_id ||
          current.node_id !== slot.node_id) {
        toast.show('该槽位的授权或任务已变化，请核对刷新后的节点。', { tone: 'error' });
        agentsQuery.refresh();
        return;
      }
      actionPending.current = true;
      try {
        setBusy('revoke');
        setBusySlot(slot.slot);
        await commands.revokeAgentAccess(client, {
          agent_id: slot.agent_id,
          access_id: slot.access_id,
        });
        if (!latest.current) return;
        onAccessRevoked();
        agentsQuery.refresh();
        toast.show(`已撤销 ${slot.agent_id} 的访问授权`, { tone: 'success' });
      } catch (error) {
        if (!latest.current) return;
        agentsQuery.refresh();
        const message = sanitizeSecretError(errorMessage(error), String(slot.access_id));
        toast.show(sanitizeSecretError(message, token), { tone: 'error' });
      } finally {
        actionPending.current = false;
        setBusy(null);
        setBusySlot(null);
      }
    },
    [client, confirm, toast, token, agentsQuery.refresh, onAccessRevoked],
  );

  const columns = useMemo<Array<DataColumn<AgentSlot>>>(
    () => [
      {
        key: 'slot',
        header: '槽位',
        mono: true,
        width: '72px',
        hideOnMobile: true,
        sortValue: (row) => row.slot,
        render: (row) => `#${row.slot}`,
      },
      {
        key: 'agent_id',
        header: 'Agent',
        mono: true,
        sortValue: (row) => row.agent_id,
        render: (row) => (
          <>
            {row.agent_id}
            <span className="account-mobile-detail">槽位 #{row.slot}</span>
            <span className="account-mobile-detail">任务 {row.node_id || '—'}</span>
            <span className="account-mobile-detail">心跳 {row.last_seen_at ? formatTimestamp(row.last_seen_at) : '尚未连接'}</span>
          </>
        ),
      },
      {
        key: 'status',
        header: '状态',
        sortValue: (row) => row.status,
        render: (row) => {
          const meta = agentStatusMeta(row.status);
          return (
            <span className="account-status-badges">
              <Badge tone={meta.tone}>{meta.label}</Badge>
              <Badge tone={row.enabled ? 'flesh' : 'muted'}>{row.enabled ? '已启用' : '已停用'}</Badge>
            </span>
          );
        },
      },
      {
        key: 'node_id',
        header: '当前任务 / 租约',
        mono: true,
        hideOnMobile: true,
        render: (row) => (row.node_id ? row.node_id : <span className="muted">—</span>),
      },
      {
        key: 'last_seen_at',
        header: '最后心跳',
        hideOnMobile: true,
        sortValue: (row) => row.last_seen_at ?? 0,
        render: (row) => (row.last_seen_at ? formatTimestamp(row.last_seen_at) : '尚未连接'),
      },
      {
        key: 'solved_hour',
        header: '近一小时',
        align: 'right',
        hideOnMobile: true,
        sortValue: (row) => (isFiniteNumber(row.solved_hour) ? row.solved_hour : -1),
        render: (row) => (isFiniteNumber(row.solved_hour) ? formatInteger(row.solved_hour) : '—'),
      },
      {
        key: 'actions',
        header: '操作',
        align: 'right',
        render: (row) => {
          const hasAccess =
            row.access_id !== null && row.access_id !== undefined && String(row.access_id).trim() !== '';
          const stopping = busy === 'stop' && busySlot === row.slot;
          const revoking = busy === 'revoke' && busySlot === row.slot;
          return (
            <div className="account-row-actions">
              <CopyButton text={row.agent_id} label={`槽位 #${row.slot} 的 Agent ID`} />
              {row.enabled ? (
                <button
                  type="button"
                  className="button button-small button-quiet"
                  disabled={blocked}
                  onClick={() => void changeSlots(row)}
                >
                  {stopping ? '停止中…' : '停止槽位'}
                </button>
              ) : null}
              {hasAccess ? (
                <button
                  type="button"
                  className="button button-small button-quiet account-danger-outline"
                  disabled={blocked}
                  onClick={() => void revokeAgent(row)}
                >
                  {revoking ? '撤销中…' : '撤销授权'}
                </button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [busySlot, busy, blocked, changeSlots, revokeAgent],
  );

  const onlineCount = report ? onlineAgents(report) : null;

  const solvedHour = report
    ? isFiniteNumber(report.solved_hour)
      ? report.solved_hour
      : report.agents.some((agent) => isFiniteNumber(agent.solved_hour))
        ? report.agents.reduce((sum, agent) => sum + (isFiniteNumber(agent.solved_hour) ? agent.solved_hour : 0), 0)
        : null
    : null;

  const quota = useMemo(() => (report ? normalizeAgentQuotaSummary(report) : null), [report]);

  const stepBy = (delta: number) => {
    const base = Number.isInteger(parsedDraft) ? parsedDraft : (report?.desired_count ?? 0);
    const next = Math.min(maxInstances, Math.max(0, base + delta));
    setDesiredDraft(String(next));
    setCountError('');
  };

  if (!agentsEnabled) {
    return (
      <section className="card account-section" aria-label="我的在线节点与 Agent 管理">
        <div className="account-section-head">
          <div className="account-section-title">
            <h2>我的在线节点</h2>
            <Badge tone="muted">未启用</Badge>
          </div>
        </div>
        <div className="empty-state" role="status">
          <p className="muted">
            当前 Host 未启用在线 Prover 实例管理能力组（agents），暂不可查看或调整并行节点槽位。
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="card account-section" aria-label="我的在线节点与 Agent 管理">
      <div className="account-section-head">
        <div className="account-section-title">
          <h2>我的在线节点</h2>
          {onlineCount !== null ? (
            <Badge tone={onlineCount > 0 ? 'flesh' : 'muted'}>在线 {formatInteger(onlineCount)}</Badge>
          ) : null}
        </div>
        <button
          type="button"
          className="button button-small button-quiet"
          onClick={agentsQuery.refresh}
          disabled={agentsQuery.loading}
        >
          {agentsQuery.loading ? '刷新中…' : '刷新节点'}
        </button>
      </div>

      {agentsQuery.error && !report ? (
        <AgentsError error={agentsQuery.error} onRetry={agentsQuery.refresh} />
      ) : !report ? (
        <div className="skeleton-card" aria-busy="true">
          <span className="sr-only">正在读取在线节点…</span>
        </div>
      ) : (
        <>
          {agentsQuery.error ? (
            <p className="field-error" role="alert">
              刷新节点状态失败：{sanitizeSecretError(errorMessage(agentsQuery.error), token)}
            </p>
          ) : null}
          {checkingStop ? <p className="hint" role="status">正在核对槽位、在线状态与租约…</p> : null}

          <dl className="stats account-agents-stats">
            <div className="stat">
              <dt>在线节点</dt>
              <dd>
                <span className="stat-value">{formatInteger(onlineCount)}</span>
              </dd>
            </div>
            <div className="stat">
              <dt>期望并行数</dt>
              <dd>
                <span className="stat-value">
                  {`${formatInteger(report.desired_count)} / ${formatInteger(report.max_instances)}`}
                </span>
              </dd>
            </div>
            {quota?.supportsVerifyingSplit ? (
              <>
                <div className="stat">
                  <dt>解题中</dt>
                  <dd>
                    <span className="stat-value">{formatInteger(quota.solvingCount)}</span>
                  </dd>
                </div>
                <div className="stat">
                  <dt>验证中</dt>
                  <dd>
                    <span className="stat-value">{formatInteger(quota.verifyingCount)}</span>
                  </dd>
                </div>
                <div className="stat">
                  <dt>可用名额</dt>
                  <dd>
                    <span className="stat-value">
                      {`${formatInteger(quota.remainingLeases)} / ${formatInteger(quota.leaseLimit)}`}
                    </span>
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div className="stat">
                  <dt>活跃租约</dt>
                  <dd>
                    <span className="stat-value">
                      {`${formatInteger(quota?.activeLeases)} / ${formatInteger(quota?.leaseLimit)}`}
                    </span>
                  </dd>
                </div>
                <div className="stat">
                  <dt>可用名额</dt>
                  <dd>
                    <span className="stat-value">
                      {`${formatInteger(quota?.remainingLeases)} / ${formatInteger(quota?.leaseLimit)}`}
                    </span>
                  </dd>
                </div>
              </>
            )}
            <div className="stat">
              <dt>近一小时解决</dt>
              <dd>
                <span className="stat-value">{formatInteger(solvedHour)}</span>
              </dd>
            </div>
          </dl>

          {quota && quota.verifying.length > 0 ? (
            <div className="account-verifying" aria-label="验证中节点">
              <div className="account-subhead">
                <h3>验证中节点</h3>
                <span className="account-verifying-summary">
                  {`占名额 ${formatInteger(quota.verifyingOccupiedCount)} · 已归还 ${formatInteger(quota.verifyingReleasedCount)}`}
                </span>
              </div>
              <ul className="account-verifying-list" tabIndex={0} aria-label="验证中节点列表">
                {quota.verifying.map((entry, idx) => {
                  const meta = verifyingQuotaMeta(entry.quota_occupied);
                  const nodeLabel = entry.task_id ? `${entry.task_id} / ${entry.node_id}` : entry.node_id;
                  return (
                    <li
                      key={`${entry.task_id ?? ''}:${entry.node_id}:${entry.claimed_by ?? ''}:${idx}`}
                      className="account-verifying-row"
                    >
                      <div className="account-verifying-node">
                        <span className="account-verifying-id">{nodeLabel}</span>
                        {entry.claimed_by ? (
                          <span className="account-verifying-agent">{entry.claimed_by}</span>
                        ) : null}
                      </div>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <form className="account-agents-control" onSubmit={onCountSubmit}>
            <div className="account-agents-control-copy">
              <label className="account-agents-control-label" htmlFor={countInputId}>
                并行 Prover 数量
              </label>
              <span className="field-hint">
                {maxInstances > 0
                  ? `最多启用 ${formatInteger(maxInstances)} 个槽位。设为 0 将停止领取新任务。`
                  : '当前成员暂未分配 Prover 并行实例配额。'}
              </span>
              {countError ? (
                <span className="field-error" id={`${countInputId}-error`} role="alert">
                  {countError}
                </span>
              ) : null}
            </div>

            <div className="account-agents-control-actions">
              <div className="account-stepper">
                <button
                  type="button"
                  className="account-stepper-btn"
                  aria-label="减少并行数量"
                  disabled={blocked || maxInstances === 0 || (Number.isInteger(parsedDraft) && parsedDraft <= 0)}
                  onClick={() => stepBy(-1)}
                >
                  −
                </button>
                <input
                  id={countInputId}
                  className="account-stepper-input"
                  aria-invalid={!draftValid || undefined}
                  aria-describedby={countError ? `${countInputId}-error` : undefined}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={maxInstances}
                  step={1}
                  disabled={blocked || maxInstances === 0}
                  value={desiredDraft}
                  onChange={(event) => {
                    setDesiredDraft(event.target.value);
                    if (countError) setCountError('');
                  }}
                />
                <button
                  type="button"
                  className="account-stepper-btn"
                  aria-label="增加并行数量"
                  disabled={
                    blocked ||
                    maxInstances === 0 ||
                    (Number.isInteger(parsedDraft) && parsedDraft >= maxInstances)
                  }
                  onClick={() => stepBy(1)}
                >
                  +
                </button>
              </div>
              <button
                type="submit"
                className="button button-primary button-small"
                disabled={blocked || maxInstances === 0 || !draftChanged}
              >
                {busy === 'count' ? '应用中…' : '应用并行数'}
              </button>
              {report.desired_count > 0 ? (
                <button
                  type="button"
                  className="button button-small button-danger"
                  disabled={blocked}
                  onClick={() => void changeSlots(0)}
                >
                  全部停止
                </button>
              ) : null}
            </div>
          </form>

          <p className="hint">
            <strong>成员 {memberId}</strong> 的 Agent ID 随槽位保留，换机后请核对心跳和任务。
            停止槽位只停止接新任务。撤销授权会断开该会话并释放解题中的租约。
          </p>
          <DataTable
            rows={report.agents}
            columns={columns}
            rowKey={(row) => `${row.slot}:${row.agent_id}`}
            label="在线 Prover 节点列表"
            pageSize={10}
            maxHeight="360px"
            empty="暂无 Prover 节点槽位，可先调整上方并行数量或连接客户端。"
          />
        </>
      )}
    </section>
  );
}

function AgentsError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { token } = useSession();
  if (error instanceof ApiError && error.status === 401) {
    return (
      <div className="empty-state" role="alert">
        <p className="muted">当前凭据无效或已过期，请重新连接成员令牌或重新登录。</p>
      </div>
    );
  }
  if (error instanceof ApiError && error.status === 403) {
    return (
      <div className="empty-state">
        <p className="muted">当前账号角色无权查看或管理 Prover 并行节点。</p>
      </div>
    );
  }
  return (
    <div className="empty-state" role="alert">
      <p>暂时无法读取节点状态：{sanitizeSecretError(errorMessage(error), token)}</p>
      <button type="button" className="button button-small" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}

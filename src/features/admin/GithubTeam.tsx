/* GitHub 成员迁移 panel (Engine `renderGithubTeam`). */

import { useState } from 'react';
import { useApi } from '@/core/session';
import { errorMessage } from '@/api/client';
import { commands } from '@/api/endpoints';
import { useUI } from '@/core/ui';
import { DataTable } from '@/components/Pager';
import { formatTimestamp } from '@/core/format';
import type { GithubBinding, GithubReport } from './types';

export function GithubTeam({ report }: { report: GithubReport }) {
  const api = useApi();
  const { toast, confirm, setStatus } = useUI();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState('');

  const post = async (body: Record<string, unknown>, success: string) => {
    try {
      await commands.githubAdmin(api, body);
      toast(success);
    } catch (error) {
      setFeedback(errorMessage(error));
      setStatus(errorMessage(error));
    }
  };

  const manage = (label: string, action: string, row: { github_id: number; request_id?: number }) => (
    <button
      type="button"
      key={`${row.github_id}-${action}`}
      disabled={busy === `${row.github_id}-${action}`}
      onClick={async () => {
        setBusy(`${row.github_id}-${action}`);
        await post({ action, github_id: row.github_id, request_id: row.request_id }, `${label}已完成`);
        setBusy('');
      }}
    >
      {label}
    </button>
  );

  const memberActions = (row: GithubBinding) => <MemberActions key={row.github_id} row={row} />;

  function MemberActions({ row }: { row: GithubBinding }) {
    const roles = JSON.parse(row.roles) as string[];
    const [primary, setPrimary] = useState(
      roles.find((role) => ['prover', 'planner', 'admin'].includes(role)) || '',
    );
    const [verifier, setVerifier] = useState(
      roles.find((role) => ['draft_verifier', 'trusted_verifier'].includes(role)) || '',
    );
    return (
      <div>
        <select aria-label="成员角色" value={primary} onChange={(event) => setPrimary(event.target.value)}>
          {['', 'prover', 'planner', 'admin'].map((role) => (
            <option key={role || 'none'} value={role}>
              {role || '无成员角色'}
            </option>
          ))}
        </select>
        <select aria-label="验证权限" value={verifier} onChange={(event) => setVerifier(event.target.value)}>
          {['', 'draft_verifier', 'trusted_verifier'].map((role) => (
            <option key={role || 'none'} value={role}>
              {role || '无验证权限'}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={async () => {
            const next = [primary, verifier].filter(Boolean);
            if (!next.length) {
              setFeedback('请选择角色或移除成员');
              return;
            }
            const ok = await confirm('保存成员角色', `保存 ${row.member_id} 的角色并停用其旧令牌？`, {
              confirmLabel: '保存角色',
            });
            if (!ok) return;
            await post({ action: 'roles', github_id: row.github_id, roles: next }, '角色已保存');
          }}
        >
          保存角色
        </button>
        <button
          type="button"
          onClick={async () => {
            const ok = await confirm('移除成员', `移除成员 ${row.member_id} 并停用其凭据？`, {
              confirmLabel: '移除成员',
              danger: true,
            });
            if (!ok) return;
            await post({ action: 'remove', github_id: row.github_id }, '成员已移除');
          }}
        >
          移除
        </button>
      </div>
    );
  }

  const bindings = new Map(report.members.map((member) => [member.member_id, member]));

  return (
    <section id="github-team">
      <h2>GitHub 成员迁移</h2>
      <p id="github-state">
        {report.deadline ? `旧令牌截止 ${formatTimestamp(report.deadline)}` : '旧令牌兼容模式'}
      </p>
      <h3>待审核绑定申请</h3>
      <DataTable
        id="github-requests"
        columns={['GitHub', '数字 ID', '申请绑定成员', '角色', '核准', '拒绝']}
        rows={report.requests.map((request) => [
          request.login,
          request.github_id,
          request.member_id,
          JSON.parse(request.roles).join(', '),
          manage('核准', 'approve', request),
          manage('拒绝', 'reject', request),
        ])}
      />
      <h3>已绑定成员</h3>
      <DataTable
        id="github-members"
        columns={['GitHub', '数字 ID', '成员', '角色', '操作']}
        rows={report.members.map((member) => [
          member.login,
          member.github_id,
          member.member_id,
          JSON.parse(member.roles).join(', '),
          memberActions(member),
        ])}
      />
      <h3>旧凭据迁移状态</h3>
      <DataTable
        id="github-legacy"
        columns={['旧凭据', '持有人', '提示', '最近使用', '迁移状态']}
        rows={report.legacy.map((row) => {
          const member = row.member_id ? bindings.get(row.member_id) : undefined;
          const status = row.revoked_at
            ? '已撤销'
            : report.deadline && report.deadline * 1000 <= Date.now()
              ? '已截止'
              : (member as unknown as { legacy_blocked?: boolean } | undefined)?.legacy_blocked
                ? '已停用'
                : member
                  ? '已绑定'
                  : '待迁移';
          return [
            row.source,
            row.member_id || '共享 Host',
            row.token_hint,
            row.last_used_at ? formatTimestamp(row.last_used_at) : '—',
            status,
          ];
        })}
      />
      <details>
        <summary>最近管理操作</summary>
        <DataTable
          id="github-audit"
          columns={['时间', '操作者', '操作', 'GitHub ID', '成员']}
          rows={report.audit.map((row) => [
            formatTimestamp(row.at),
            row.actor,
            row.action,
            row.github_id,
            row.member_id,
          ])}
        />
      </details>
      <div className="row">
        <button
          id="github-migrate"
          type="button"
          disabled={Boolean(report.deadline)}
          onClick={async () => {
            const ok = await confirm(
              '开始旧令牌迁移？',
              '立即停止旧式邀请码兑换，30 天后停用旧成员令牌。',
              { confirmLabel: '开始迁移', danger: true },
            );
            if (!ok) return;
            await post({ action: 'start_migration' }, '已启动 30 天迁移过渡期');
          }}
        >
          开始 30 天旧令牌过渡期
        </button>
        <output id="github-feedback">{feedback}</output>
      </div>
    </section>
  );
}

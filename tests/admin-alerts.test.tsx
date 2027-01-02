import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAlerts } from '../src/api/types';
import { ToastProvider } from '../src/components/ui';
import { SessionProvider } from '../src/core/session';
import { AdminPage } from '../src/pages/AdminPage';
import { mockHost, type Route } from './helpers';
import preview from './fixtures/alerts-preview.json';

const path = '/api/admin/alerts';
const now = 1_800_000_000;
const sample: AdminAlerts = {
  revision: 7, mode: 'live', sample_age_s: 12, pending: 1, oldest_pending_s: 72,
  last_qq: 'timeout', delivery_or_timer_unhealthy: true, low_pct: 10, recover_pct: 15,
  muted_until: 0, now, probes: { outbox: true, cluster: false },
  active: [{ key: 'level.solve_pool', level: 2, since: now - 72, title: '解题池余额非正' }],
  recent: [{ seq: 8, created: now - 72, body: '【紧急】核对解题池', sent: null, channel: null }],
};
const email: NonNullable<AdminAlerts['email']> = {
  pending: 0, oldest_pending_s: 0, retrying: 0, uncertain: 0, worker_age_s: 5, status: 'accepted',
};
const sources: NonNullable<AdminAlerts['sources']> = [
  { id: 'health', label: '主站健康', state: 'ok', detail: '主站接口可用' },
  { id: 'cluster', label: '核验队列', state: 'maintenance', detail: '暂停判定' },
  { id: 'outbox', label: '积分出站', state: 'disabled', detail: '未配置只读查询' },
  { id: 'points', label: '积分事件', state: 'disabled', detail: '未配置事件文件' },
  { id: 'metrics', label: '自定义指标', state: 'unknown', detail: '数据已过期' },
  { id: 'delivery', label: '通知投递', state: 'alert', detail: '回执异常，等待核对' },
];

function mount(routes: Record<string, Route> = {}) {
  const host = mockHost({
    '/api/web/bootstrap': { body: { github_enabled: true, github_bound: true, github_username: 'operator' } },
    '/api/health': { body: { ok: true, role: 'admin', roles: ['admin'], member_id: 'operator' } },
    '/api/admin/overview': { body: { live: { workers: [] }, config: { controls: [] }, maintenance: { enabled: false } } },
    [path]: { body: sample },
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={['/admin?tab=alerts']}>
      <SessionProvider><ToastProvider><AdminPage /></ToastProvider></SessionProvider>
    </MemoryRouter>,
  );
  return {
    requests: () => host.calls.filter((call) => call.path === path),
    writes: () => host.calls.filter((call) => call.method === 'POST'),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const low = () => screen.getByLabelText('低水位（%）');
async function confirm(label: string) {
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: label }));
}

beforeEach(() => {
  localStorage.clear();
  delete window.__PROOFMESH_CONFIG__;
  vi.stubEnv('VITE_PM_ALERTS', 'true');
});
afterEach(() => {
  delete window.__PROOFMESH_CONFIG__;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Admin alerts', () => {
  it('keeps SMTP acceptance separate from an unconfirmed QQ batch', async () => {
    const { writes } = mount({ [path]: { body: {
      ...sample, delivery_paused: true, email: { ...email, recipient: 'unexpected-address' },
      recent: [{ ...sample.recent[0], email: { status: 'accepted', sent: now, attempts: 1 } }],
    } } });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveTextContent('邮件待发 0 封');
    expect(mail).toHaveTextContent('上次 SMTP 已受理');
    expect(screen.getByText(/QQ 自动发送已暂停/)).toBeVisible();
    const history = screen.getByRole('region', { name: '通知记录' });
    expect(history).toHaveTextContent('QQ 待发送');
    expect(history).toHaveTextContent('SMTP 已受理');
    expect(screen.queryByText(/unexpected-address/)).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('distinguishes a QQ batch to reconcile from later queued messages and manual email confirmation', async () => {
    mount({ [path]: { body: {
      ...sample, pending: 2, delivery_paused: true, email: { ...email, status: 'untested' },
      recent: [
        { ...sample.recent[0], channel: 'qq_uncertain', email: { status: 'confirmed', sent: now, attempts: 1 } },
        { ...sample.recent[0], seq: 9, email: { status: 'confirmed', sent: now, attempts: 1 } },
      ],
    } } });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveTextContent('暂无 SMTP 回执');
    const history = within(screen.getByRole('region', { name: '通知记录' }));
    expect(history.getByText('QQ 待核对')).toBeVisible();
    expect(history.getByText('QQ 待发送')).toBeVisible();
    expect(history.getAllByText('邮件人工确认')).toHaveLength(2);
    expect(screen.queryByText(/SMTP 已受理/)).toBeNull();
  });

  it('points to the oldest unconfirmed email even beyond the recent notification list', async () => {
    mount({ [path]: { body: {
      ...sample, recent: [], history_days: 30,
      email: { ...email, status: 'uncertain', pending: 2, uncertain: 2, first_uncertain_seq: 23 },
    } } });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveTextContent('在「告警历史」中检索 #23');
    expect(mail).toHaveAttribute('data-status', 'alert');
  });

  it('reports email retries and uncertain deliveries even after QQ acceptance', async () => {
    mount({ [path]: { body: {
      ...sample, pending: 0, last_qq: 'accepted',
      email: { ...email, status: 'uncertain', pending: 2, uncertain: 1, retrying: 1, oldest_pending_s: 320 },
      recent: ['retry', 'uncertain'].map((status, seq) => ({
        ...sample.recent[0], seq: seq + 1, sent: now, channel: 'qq', email: { status, sent: null, attempts: 1 },
      })),
    } } });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveAttribute('data-status', 'alert');
    expect(mail).toHaveTextContent('邮件待发 2 封 · 最久等待 5 分 · 待重试 1 封 · 待核对 1 封');
    const history = screen.getByRole('region', { name: '通知记录' });
    expect(within(history).getAllByText('QQ 已确认')).toHaveLength(2);
    expect(history).toHaveTextContent('邮件待核对');
    expect(history).toHaveTextContent('邮件待重试');
  });

  it('distinguishes preview receipts and stale email workers from live mail', async () => {
    let age = 179;
    mount({ [path]: () => age > 180 ? { status: 503 } : { body: {
      ...preview, email: { ...email, status: 'preview', worker_age_s: age },
      recent: [{ ...preview.recent[0], email: { status: 'preview', attempts: 0, sent: now } }],
    } } });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveTextContent('心跳 2 分前');
    expect(screen.getByText('邮件已预览')).toBeVisible();
    expect(screen.queryByText(/SMTP 已受理/)).toBeNull();
    age++;
    fireEvent.click(button('刷新告警'));
    await within(mail).findByText(/心跳中断/);
    expect(mail).toHaveAttribute('data-status', 'alert');
    age++;
    fireEvent.click(button('刷新告警'));
    await within(mail).findByText('当前状态未知');
    expect(mail).not.toHaveTextContent('心跳中断');
  });

  it('confirms both queues and retires consent on an email-only queue change', async () => {
    let pending = 2;
    const { writes } = mount({ [path]: () => ({ body: {
      ...sample, muted_until: now + 600, email: { ...email, pending },
    } }) });
    const mail = await screen.findByRole('group', { name: '邮件通知' });
    expect(mail).toHaveTextContent('邮件已暂停至');
    expect(mail).toHaveTextContent('投递状态 · 待发送');
    expect(mail).not.toHaveTextContent('SMTP 已受理');
    fireEvent.click(await screen.findByRole('button', { name: '恢复通知' }));
    const modal = await screen.findByRole('dialog');
    expect(modal).toHaveTextContent('QQ 和邮件');
    expect(modal).toHaveTextContent('QQ 1 条，邮件 2 封');
    pending++;
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText(/邮件待发 3 封/);
    await confirm('确认恢复');
    expect(await screen.findByText(/操作对象或内容已变更/)).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it.each([
    { email: { ...email, pending: -1 } }, { email: { ...email, retrying: 1 } },
    { email: { ...email, status: 'unrecognized' } }, { mode: 'preview', email },
    { email: { ...email, first_uncertain_seq: 23 } },
    { email: { ...email, pending: 1, uncertain: 1, first_uncertain_seq: 0 } },
    { email: { ...email, pending: 1, uncertain: 1, first_uncertain_seq: 1.5 } },
    { recent: [{ ...sample.recent[0], channel: 'qq_uncertain', sent: now }] },
    { mode: 'preview', recent: [{ ...sample.recent[0], channel: 'qq_uncertain' }] },
    { mode: 'preview', recent: [{ ...sample.recent[0], email: { status: 'confirmed', attempts: 1, sent: now } }] },
    { recent: [{ ...sample.recent[0], email: { status: 'confirmed', attempts: 0, sent: now } }] },
    { recent: [{ ...sample.recent[0], email: { status: 'confirmed', attempts: 1, sent: null } }] },
    { recent: [{ ...sample.recent[0], email: { status: 'accepted', attempts: 0, sent: null } }] },
    { recent: [{ ...sample.recent[0], email: { status: 'accepted', attempts: 0, sent: now } }] },
    { mode: 'preview', recent: [{ ...sample.recent[0], email: { status: 'sending', attempts: 1, sent: null } }] },
  ])('does not trust malformed email telemetry %j', async (fields) => {
    mount({ [path]: { body: { ...sample, ...fields } } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText(/SMTP 已受理/)).toBeNull();
  });

  it('highlights failed probes and pool incidents independently and clears on recovery', async () => {
    let failed = false;
    const card = (label: string) => screen.getByText(label).closest('.alert-pool');
    mount({ [path]: () => ({ body: {
      ...preview,
      active: failed ? [...preview.active,
        { key: 'health', level: 2, title: '主站运行接口无法读取', since: now },
        { key: 'metrics.compute_pool', level: 2, title: '同名扩展指标越界', since: now },
      ] : [],
      pools: preview.pools.map((p) => ({ ...p, covered: true,
        rejected: failed ? p.rejected : 0, retry: failed ? p.retry : 0 })),
      sources: [
        { ...sources[0], state: failed ? 'unknown' : 'ok', detail: '' },
        { ...sources[3], state: failed ? 'alert' : 'ok', detail: '' },
        sources[4],
      ],
    } }) });
    await screen.findByText('主站健康');
    expect(card('自定义指标')).toHaveAttribute('data-status', 'warning');
    for (const status of ['ok', 'alert', 'ok']) {
      if (failed !== (status === 'alert')) {
        failed = !failed;
        fireEvent.click(button('刷新告警'));
      }
      await waitFor(() => expect(card('主站健康')).toHaveAttribute('data-status', status));
      expect(card('积分事件')).toHaveAttribute('data-status', status);
      expect(card('解题池')).toHaveAttribute('data-status', status);
      expect(card('算力池')).toHaveAttribute('data-status', 'ok');
      if (failed) expect(card('主站健康')).toHaveTextContent('数据不可用');
    }
  });

  it('prioritizes the source list and keeps mute available without a Points feed', async () => {
    const { writes } = mount({ [path]: { body: { ...sample, active: [], sources } } });
    const health = await screen.findByRole('region', { name: '关键数据监控' });
    for (const { label, detail } of sources) {
      expect(health).toHaveTextContent(label);
      expect(health).toHaveTextContent(detail);
    }
    expect(within(health).getAllByText('未接入')).toHaveLength(2);
    for (const status of ['采集正常', '有异常', '数据不可用', '维护中']) {
      expect(within(health).getByText(status)).toBeVisible();
    }
    expect(screen.queryByText(/积分出站查询已启用/)).toBeNull();
    expect(screen.queryByLabelText('积分池概况')).toBeNull();
    expect(screen.queryByText('保存阈值')).toBeNull();
    expect(screen.getByText(/仅覆盖已接入且有可用数据的监控项/)).toBeVisible();
    fireEvent.click(button('暂停 15 分钟'));
    await confirm('取消');
    expect(writes()).toEqual([]);
  });

  it.each([null, -1, 180])('does not present a stale source snapshot (age %s) as healthy', async (sample_age_s) => {
    mount({ [path]: { body: { ...sample, sources, sample_age_s } } });
    const health = await screen.findByRole('region', { name: '关键数据监控' });
    expect(health).toHaveTextContent('当前状态未知');
    expect(health).not.toHaveTextContent('采集正常');
    expect(health).not.toHaveTextContent('主站接口可用');
    expect(screen.getByText('主站健康').closest('.alert-pool')).toHaveAttribute('data-status', 'muted');
  });

  it('withdraws current source status on a failed refresh', async () => {
    let offline = false;
    mount({ [path]: () => offline ? { status: 503 } : { body: { ...sample, sources } } });
    const health = await screen.findByRole('region', { name: '关键数据监控' });
    expect(health).toHaveTextContent('采集正常');
    offline = true;
    fireEvent.click(button('刷新告警'));
    await screen.findByText(/告警刷新失败/);
    expect(health).toHaveTextContent('当前状态未知');
    expect(health).not.toHaveTextContent('采集正常');
  });

  it('retires a threshold confirmation if Points is disconnected mid-edit', async () => {
    let connected = true;
    const { writes } = mount({ [path]: () => ({ body: {
      ...sample, sources: connected ? [{ ...sources[3], state: 'ok', detail: '' }] : sources,
    } }) });
    fireEvent.change(await screen.findByLabelText('低水位（%）'), { target: { value: '11' } });
    fireEvent.click(button('保存阈值'));
    await screen.findByRole('dialog');
    connected = false;
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText('未配置事件文件');
    await confirm('确认保存');
    await screen.findByText(/操作对象或内容已变更/);
    expect(writes()).toEqual([]);
  });

  it.each([
    [sources[0], sources[0]], [{ ...sources[0], state: 'unrecognized' }], [{ ...sources[0], label: '' }],
  ])('rejects invalid or repeated monitor sources %j', async (...rows) => {
    mount({ [path]: { body: { ...sample, sources: rows } } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText('保存阈值')).toBeNull();
  });

  it('ignores a deep link on sites without the optional monitor', async () => {
    vi.stubEnv('VITE_PM_ALERTS', undefined);
    const { requests } = mount();
    expect(await screen.findByRole('tab', { name: '总览与运维', selected: true })).toBeVisible();
    expect(screen.queryByRole('tab', { name: '告警' })).toBeNull();
    expect(requests()).toEqual([]);
  });

  it('accepts a runtime opt-in on builds without a monitor flag', async () => {
    vi.stubEnv('VITE_PM_ALERTS', undefined);
    window.__PROOFMESH_CONFIG__ = { admin_alerts: true };
    const { requests } = mount();
    expect(await screen.findByText(sample.active[0].title)).toBeVisible();
    expect(requests()).toHaveLength(1);
  });

  it.each([false, 'true', 1, null])('requires a boolean runtime opt-in when provided (%j)', async (value) => {
    window.__PROOFMESH_CONFIG__ = { admin_alerts: value as boolean };
    const { requests } = mount();
    expect(await screen.findByRole('tab', { name: '总览与运维', selected: true })).toBeVisible();
    expect(screen.queryByRole('tab', { name: '告警' })).toBeNull();
    expect(requests()).toEqual([]);
  });

  it('does not query the monitor as a non-admin', async () => {
    const { requests } = mount({
      '/api/health': { body: { ok: true, role: 'prover', roles: ['prover'], member_id: 'operator' } },
    });
    expect(await screen.findByText('403 · 权限不足')).toBeVisible();
    expect(requests()).toEqual([]);
  });

  it('honors a Host with admin-control switched off', async () => {
    window.__PROOFMESH_CONFIG__ = { admin_alerts: true };
    const { requests } = mount({
      '/api/web/bootstrap': { body: { github_enabled: true, github_bound: true, github_username: 'operator', capabilities: ['verifiers'] } },
    });
    expect(await screen.findByText('管理控制面未启用')).toBeVisible();
    expect(screen.queryByRole('tab', { name: '告警' })).toBeNull();
    expect(requests()).toEqual([]);
  });

  it('shows events, refreshes without reusing ETags and clears results on withdrawal', async () => {
    const headers: Headers[] = [];
    mount({
      [path]: (init) => {
        headers.push(new Headers(init?.headers));
        return headers.length === 1
          ? { body: sample, headers: { ETag: '"v1"' } }
          : { status: 404, body: { error: 'disabled' } };
      },
    });
    expect(await screen.findByText(sample.active[0].title)).toBeVisible();
    expect(screen.getByRole('tab', { name: '告警', selected: true })).toBeVisible();
    expect(screen.getByText(sample.recent[0].body)).toBeVisible();
    expect(screen.getByText('QQ · 最近一次')).toBeVisible();
    expect(screen.queryByText('桌面拉取')).toBeNull();
    expect(screen.getByText('响应超时')).toBeVisible();
    expect(screen.getByText(/本次快照未提供各池水位/)).toBeVisible();
    expect(screen.getByText('待发送')).toBeVisible();
    fireEvent.click(button('刷新告警'));
    await waitFor(() => expect(screen.queryByText(sample.active[0].title)).toBeNull());
    expect(headers).toHaveLength(2);
    expect(headers[1].has('If-None-Match')).toBe(false);
    expect(screen.queryByText(sample.recent[0].body)).toBeNull();
  });

  it.each([
    ['private', '私聊', 'denied', '授权失败', '私聊主动消息权限'],
    ['group', '群聊', 'rejected', '平台拒绝', '目标群的主动消息权限'],
    ['private', '私聊', 'receipt', '回执异常', '核对私聊记录'],
    ['group', '群聊', 'timeout', '响应超时', '核对群消息记录'],
    ['relay', '桌面端投递', 'quota', '主动消息额度已用完', '请先确认可用额度'],
  ] as const)('shows official bot %s delivery and %s instructions for %s',
    async (qq_target, kind, last_qq, label, hint) => {
      const { writes } = mount({ [path]: { body: {
        ...sample, provider: 'qq_official', qq_target, last_qq, relay_age_s: 3, delivery_paused: true,
      } } });
      const summary = await screen.findByRole('region', { name: '告警概况' });
      const destination = 'QQ 官方机器人 · ' + kind;
      expect(await within(summary).findByText(destination + ' · 最近一次')).toBeVisible();
      expect(within(summary).getByText(label)).toBeVisible();
      expect(summary).toHaveTextContent(hint);
      expect(summary).toHaveTextContent('自动发送已暂停');
      if (qq_target !== 'group') expect(summary).not.toHaveTextContent('群');
      fireEvent.click(button('暂停 15 分钟'));
      expect(within(await screen.findByRole('dialog')).getByText(destination)).toBeVisible();
      await confirm('取消');
      expect(writes()).toEqual([]);
    });

  it('distinguishes an accepted private notification from verified delivery', async () => {
    mount({ [path]: { body: {
      ...sample, provider: 'qq_official', qq_target: 'private', last_qq: 'accepted', pending: 0,
      delivery_or_timer_unhealthy: false, delivery_paused: false,
      recent: [{ ...sample.recent[0], sent: now, channel: 'qq' }],
    } } });
    const summary = await screen.findByRole('region', { name: '告警概况' });
    expect(await within(summary).findByText('QQ 已确认')).toBeVisible();
    const history = screen.getByRole('region', { name: '通知记录' });
    expect(within(history).getByText('QQ 已确认')).toBeVisible();
    expect(history).toHaveTextContent('包括平台受理或人工核对');
    expect(history).toHaveTextContent('仍需在目标端确认消息送达');
    expect(screen.queryByText('桌面拉取')).toBeNull();
  });

  it('does not assume group delivery while waiting for an official relay to pair', async () => {
    mount({ [path]: { body: {
      ...sample, provider: 'qq_official', qq_target: 'unset', last_qq: 'untested', relay_age_s: null,
    } } });
    expect(await screen.findByText('等待桌面端连接并绑定通知目标。')).toBeVisible();
    expect(screen.getByText('QQ 官方机器人 · 未绑定 · 最近一次')).toBeVisible();
    expect(screen.queryByText(/群/)).toBeNull();
  });

  it.each([
    ['private', 'proxy_blocked', '检测到代理'],
    ['group', 'proxy_unknown', '无法检查代理设置'],
  ] as const)('explains why %s notifications remain queued for %s', async (qq_target, last_qq, reason) => {
    const { writes } = mount({ [path]: { body: { ...sample, qq_target, last_qq } } });
    const summary = await screen.findByRole('region', { name: '告警概况' });
    expect(await within(summary).findByText(reason)).toBeVisible();
    expect(within(summary).getByText('QQ 投递已暂停，待发通知保留在队列中。')).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it.each([
    ['private', 'QQ 私聊', 'identity', '发送账号不符'],
    ['private', 'QQ 私聊', 'identity_unknown', '无法核实发送账号'],
    ['group', 'QQ 群', 'route_changed', '发送目标已变更'],
    ['unset', 'QQ 未配置', 'config', '配置不完整'],
    ['invalid', 'QQ 配置异常', 'config', '配置不完整'],
  ] as const)('reports %s delivery (%s, %s) without making the destination editable', async (qq_target, label, last_qq, status) => {
    const { writes } = mount({ [path]: { body: { ...sample, qq_target, last_qq } } });
    const summary = await screen.findByRole('region', { name: '告警概况' });
    expect(await within(summary).findByText(label + ' · 最近一次')).toBeVisible();
    expect(within(summary).getByText(status)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it.each([
    [null, '尚未连接'], [-1, '时钟异常'], [179, '2 分前'], [180, '已中断 · 上次 3 分前'],
  ] as const)('separates desktop polling (%s) from QQ delivery', async (relay_age_s, expected) => {
    mount({ [path]: { body: { ...sample, relay_age_s, last_qq: 'offline' } } });
    const relay = await screen.findByRole('group', { name: '桌面拉取' });
    expect(within(relay).getByText(expected)).toBeVisible();
    expect(relay).toHaveTextContent('拉取记录不能确认消息送达');
    expect(screen.getByText('网关离线')).toBeVisible();
  });

  it('does not present a cached desktop heartbeat as current after a failed refresh', async () => {
    let offline = false;
    mount({ [path]: () => offline ? { status: 503 } : { body: { ...sample, relay_age_s: 25 } } });
    const relay = await screen.findByRole('group', { name: '桌面拉取' });
    expect(relay).toHaveTextContent('25 秒前');
    offline = true;
    fireEvent.click(button('刷新告警'));
    await screen.findByText(/告警刷新失败/);
    expect(relay).toHaveTextContent('当前状态未知');
    expect(relay).not.toHaveTextContent('25 秒前');
  });

  it('identifies desktop preview receipts and never presents them as QQ delivery', async () => {
    const { writes } = mount({ [path]: { body: { ...preview, relay_age_s: 0, relay_preview: true } } });
    expect(await screen.findByText('桌面模拟 · 最近一次')).toBeVisible();
    expect(screen.getByText('模拟已确认')).toBeVisible();
    expect(screen.getByText('预览模式 · 不外发')).toBeVisible();
    const history = screen.getByRole('region', { name: '通知记录' });
    expect(within(history).getAllByText('桌面已预览')).toHaveLength(2);
    expect(within(history).queryByText('QQ 已确认')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it.each([
    { relay_age_s: '180' }, { relay_age_s: 0, relay_preview: 'false' },
    { relay_age_s: 0, relay_preview: true }, { provider: 'unknown', qq_target: 'private' },
  ])('rejects a malformed or contradictory relay state %j', async (fields) => {
    mount({ [path]: { body: { ...sample, ...fields } } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText('保存阈值')).toBeNull();
  });

  it('rejects unexpected destination values without rendering them', async () => {
    mount({ [path]: { body: { ...sample, qq_target: 'unexpected-destination' } } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText(/unexpected-destination/)).toBeNull();
  });

  it('retires a private resume confirmation if the next poll shows group delivery', async () => {
    let qq_target = 'private';
    const { writes } = mount({ [path]: () => ({ body: { ...sample, qq_target, muted_until: now + 600 } }) });
    fireEvent.click(await screen.findByRole('button', { name: '恢复通知' }));
    expect(within(await screen.findByRole('dialog')).getByText('QQ 私聊')).toBeVisible();
    qq_target = 'group';
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText('QQ 群 · 最近一次');
    await confirm('确认恢复');
    await screen.findByText(/操作对象或内容已变更/);
    expect(writes()).toEqual([]);
  });

  it('retires a resume confirmation if more messages arrive while the queue is paused', async () => {
    let pending = 1;
    const { writes } = mount({ [path]: () => ({ body: { ...sample, pending, muted_until: now + 600 } }) });
    fireEvent.click(await screen.findByRole('button', { name: '恢复通知' }));
    expect(within(await screen.findByRole('dialog')).getByText('1 条')).toBeVisible();
    pending = 8;
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText('8 条');
    await confirm('确认恢复');
    expect(await screen.findByText(/操作对象或内容已变更/)).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it('refuses to render an empty 200 response as a healthy service', async () => {
    mount({ [path]: { body: {} } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText('保存阈值')).toBeNull();
    expect(screen.queryByText('暂停 15 分钟')).toBeNull();
  });

  it('replays a monitor snapshot built from both Points log versions without capping the reported balance', async () => {
    mount({ [path]: { body: preview } });
    const solve = await screen.findByRole('region', { name: '解题池' });
    expect(solve).toHaveTextContent('166.7%');
    expect(solve).toHaveTextContent('拒付 2 次 · 缺水重试 5 次');
    expect(solve).toHaveTextContent('数据不完整');
    expect(screen.getByRole('region', { name: '实验池' })).toHaveTextContent('拒付 0 次');
    expect(screen.getByRole('region', { name: '算力池' })).toHaveTextContent('拒付 0 次');
    expect(screen.getByText('预览模式 · 不外发')).toBeVisible();
    expect(screen.getByText(preview.recent[0].body)).toBeVisible();
  });

  it('distinguishes low balances, missing beats and stale samples, including on failed refresh', async () => {
    const pools = [
      { ...preview.pools[0], ratio: 0.00001, age_s: 179, covered: true },
      { ...preview.pools[1], ratio: null, age_s: null },
      { ...preview.pools[2], ratio: 0.75, age_s: 180 },
    ];
    let failed = false;
    mount({ [path]: () => failed ? { status: 503 } : { body: { ...sample, pools } } });
    const solve = await screen.findByRole('region', { name: '解题池' });
    expect(solve).toHaveTextContent('< 0.1%');
    expect(solve).toHaveTextContent('低于阈值');
    expect(solve).not.toHaveTextContent('数据不完整');
    expect(screen.getByRole('region', { name: '算力池' })).toHaveTextContent('暂无心跳');
    expect(screen.getByRole('region', { name: '实验池' })).toHaveTextContent('已过期 · 上次 75%');
    failed = true;
    fireEvent.click(button('刷新告警'));
    await screen.findByText(/告警刷新失败/);
    expect(solve).toHaveTextContent('已过期');
    expect(solve).toHaveAttribute('data-status', 'muted');
    expect(solve).not.toHaveTextContent('低于阈值');
    expect(button('暂停 15 分钟')).toBeDisabled();
  });

  it.each([null, -1, 180])('marks readings stale when sample age is %s', async (age) => {
    mount({ [path]: { body: { ...preview, sample_age_s: age } } });
    expect(await screen.findByText(/采样不可用/)).toBeVisible();
    expect(screen.getAllByText(/已过期 · 上次/)).toHaveLength(3);
  });

  it('keeps missing pools separate from a zero balance', async () => {
    mount({ [path]: { body: { ...preview, pools: [{ ...preview.pools[0], ratio: 0 }] } } });
    expect(await screen.findByRole('region', { name: '解题池' })).toHaveTextContent('余额非正');
    expect(screen.getAllByText('未上报')).toHaveLength(2);
  });

  it('does not round a low balance up to the threshold', async () => {
    const pools = [{ ...preview.pools[0], ratio: 0.09999 }];
    mount({ [path]: { body: { ...preview, pools } } });
    const solve = await screen.findByRole('region', { name: '解题池' });
    expect(solve).toHaveTextContent('< 10%');
    expect(solve).toHaveTextContent('低于阈值');
  });

  it('rejects duplicate pool rows instead of quietly picking one', async () => {
    mount({ [path]: { body: { ...preview, pools: [preview.pools[0], preview.pools[0]] } } });
    expect(await screen.findByText(/暂时无法读取告警/)).toBeVisible();
    expect(screen.queryByText('保存阈值')).toBeNull();
  });

  it('requires ordered integer thresholds and preserves the draft when another operator wins', async () => {
    let latest = sample;
    const { writes, requests } = mount({
      [path]: () => ({ body: latest }),
      [`POST ${path}`]: () => {
        if (latest.revision === 8) {
          latest = { ...sample, revision: 9, low_pct: 12, recover_pct: 21 };
          return { body: latest };
        }
        latest = { ...sample, revision: 8, low_pct: 9 };
        return { status: 409, body: { error: 'conflict' } };
      },
    });
    await screen.findByText(sample.active[0].title);
    for (const value of ['0', '1.5', '15', '16']) {
      fireEvent.change(low(), { target: { value } });
      expect(button('保存阈值')).toBeDisabled();
    }
    fireEvent.change(low(), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('恢复水位（%）'), { target: { value: '21' } });
    fireEvent.click(button('保存阈值'));
    await confirm('取消');
    expect(writes()).toEqual([]);
    fireEvent.click(button('保存阈值'));
    await confirm('确认保存');
    expect(await screen.findByText(/当前低水位 9%/)).toBeVisible();
    expect(requests().map(({ method }) => method)).toEqual(['GET', 'POST', 'GET']);
    expect(writes()).toEqual([{ method: 'POST', path, body: { revision: 7, action: 'thresholds', low_pct: 12, recover_pct: 21 } }]);
    expect(low()).toHaveValue(12);
    expect(screen.getByLabelText('恢复水位（%）')).toHaveValue(21);
    expect(button('保存阈值')).toBeDisabled();
    fireEvent.click(button('基于新版本继续编辑'));
    fireEvent.click(button('保存阈值'));
    await confirm('确认保存');
    await waitFor(() => expect(screen.queryByText('放弃草稿')).toBeNull());
    expect(writes().map((call) => call.body)).toEqual([7, 8].map((revision) => ({
      revision, action: 'thresholds', low_pct: 12, recover_pct: 21,
    })));
  });

  it('does not confirm a mute when the response indicates a different duration', async () => {
    const { writes } = mount({
      [`POST ${path}`]: { body: { ...sample, revision: 8, muted_until: now + 3600 } },
    });
    fireEvent.click(await screen.findByRole('button', { name: '暂停 15 分钟' }));
    await confirm('确认暂停');
    expect(await screen.findByText(/提交结果尚未确认/)).toBeVisible();
    expect(screen.queryByText('告警设置已保存。')).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it.each([
    ['暂停 15 分钟', '确认暂停', 15],
    ['暂停 1 小时', '确认暂停', 60],
    ['恢复通知', '确认恢复', 0],
  ] as const)('confirms %s before sending a scoped, versioned request', async (label, confirmation, minutes) => {
    let latest = { ...sample, muted_until: minutes ? 0 : now + 600 };
    const { writes } = mount({
      [path]: () => ({ body: latest }),
      [`POST ${path}`]: () => {
        latest = { ...sample, revision: 8, muted_until: minutes ? now + minutes * 60 : 0 };
        return { body: latest };
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: label }));
    expect(writes()).toEqual([]);
    await confirm(confirmation);
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', path, body: { revision: 7, action: 'mute', minutes } }]));
    await waitFor(() => expect(button(minutes ? '恢复通知' : '暂停 15 分钟')).toBeEnabled());
  });
});

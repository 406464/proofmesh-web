import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAlerts, AlertDetail, AlertEvent, AlertIncident } from '../src/api/types';
import { ToastProvider } from '../src/components/ui';
import { SessionProvider } from '../src/core/session';
import { AdminPage } from '../src/pages/AdminPage';
import { mockHost, type Route } from './helpers';
import replay from './fixtures/alerts-history.json';

const base = '/api/admin/alerts';
const history = base + '?view=history';
const incident = base + '?view=incident&id=12';
const now = 1_800_000_000;
const open: AlertIncident = {
  id: 12, key: 'verifier.wait', source: '任务与核验', level: 2,
  started: now - 660, updated: now - 60, resolved: null, title: '核验排队 8 单，最长等待 900 秒',
};
const resolved = {
  ...open, id: 10, title: '核验排队 #10', started: now - 1200, updated: now - 900, resolved: now - 900,
};
const snapshot: AdminAlerts = {
  revision: 1, mode: 'live', sample_age_s: 10, pending: 0, oldest_pending_s: 0, last_qq: 'accepted',
  delivery_or_timer_unhealthy: false, low_pct: 10, recover_pct: 15, muted_until: 0, now,
  probes: { outbox: false, cluster: true }, history_days: 30,
  active: [{ key: open.key, level: 2, since: open.started, title: open.title, incident_id: open.id }],
  recent: [{ seq: 8, created: open.started, body: '【紧急】排队超时', sent: now - 659, channel: 'qq', incident_id: 12 }],
};
const entry = { ts: open.started - 5, unit: 'pm-host.service', priority: 4, summary: '核验服务等待超时' };
const event: AlertEvent = {
  seq: 8, kind: 'opened', body: '【紧急】核验等待达到 300 秒', created: open.started,
  sent: now - 659, channel: 'qq', journal: { state: 'ok', entries: [entry] },
};
const detail: AlertDetail = { now, incident: open, advice: ['检查核验池在线节点'], events: [event] };

function mount(routes: Record<string, Route> = {}) {
  const host = mockHost({
    '/api/web/bootstrap': { body: { github_enabled: true, github_bound: true, github_username: 'operator' } },
    '/api/health': { body: { ok: true, role: 'admin', roles: ['admin'], member_id: 'operator' } },
    '/api/admin/overview': { body: { live: { workers: [] }, config: { controls: [] }, maintenance: { enabled: false } } },
    [base]: { body: snapshot },
    [history]: { body: { now, items: [open, resolved], next: null } },
    [incident]: { body: detail },
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={['/admin?tab=alerts']}>
      <SessionProvider><ToastProvider><AdminPage /></ToastProvider></SessionProvider>
    </MemoryRouter>,
  );
  return () => host.calls.filter((call) => call.path.startsWith(base + '?'));
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function show(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
  return within(await screen.findByRole('dialog'));
}

beforeEach(() => {
  localStorage.clear();
  window.__PROOFMESH_CONFIG__ = { admin_alerts: true };
});
afterEach(() => {
  delete window.__PROOFMESH_CONFIG__;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Admin incident history', () => {
  it('replays the collector and journal preview through the real admin page', async () => {
    mount({
      [base]: { body: replay.snapshot },
      [history]: { body: replay.history },
      [base + '?view=incident&id=4']: { body: replay.detail },
    });
    const list = await show('告警历史');
    await list.findByText(replay.detail.incident.title);
    click('查看告警 #4');
    const modal = within(await screen.findByRole('dialog'));
    expect(await modal.findByText('核验任务心跳失败')).toBeVisible();
    expect(modal.getByText('HTTP 503')).toBeVisible();
    expect(modal.getByText(/通知 #8 · 已预览/)).toBeVisible();
    expect(modal.getByText('【恢复】核验队列已低于等待阈值')).toBeVisible();
    expect(modal.queryByText(/QQ 已确认/)).toBeNull();
  });

  it('keeps older services usable without probing historical data', async () => {
    const calls = mount({ [base]: { body: { ...snapshot, history_days: undefined } } });
    expect(await screen.findByText(open.title)).toBeVisible();
    expect(screen.queryByRole('button', { name: /告警历史|查看告警 #12/ })).toBeNull();
    expect(calls()).toHaveLength(0);
  });

  it('applies filters before paging, keeps them when returning from detail and resets the cursor on search', async () => {
    const start = '2027-01-14T09:20';
    const end = '2027-01-16T11:30';
    const q = '排队 #';
    const filtered = history + '&' + new URLSearchParams({
      state: 'resolved', level: '2', from: String(Date.parse(start) / 1000), to: String(Date.parse(end) / 1000 + 59), q,
    });
    const older = { ...resolved, id: 9, title: '核验排队 #9' };
    const calls = mount({
      [filtered]: { body: { now, items: [resolved], next: 10 } },
      [filtered + '&before=10']: { body: { now, items: [older], next: null } },
      [base + '?view=incident&id=9']: { body: {
        now, incident: older, advice: ['复核队列状态'], events: [
          { ...event, created: older.started, sent: older.started + 1, seq: 5, journal: { state: 'disabled', entries: [] } },
          { ...event, created: older.resolved, sent: null, seq: 6, channel: null, kind: 'resolved',
            body: '【恢复】已低于等待阈值', journal: { state: 'empty', entries: [] } },
        ],
      } },
    });
    await screen.findByText(open.title);
    expect(calls()).toHaveLength(0);
    const list = await show('告警历史');
    await list.findByText(resolved.title);
    change('告警状态', 'resolved');
    change('告警级别', '2');
    change('开始时间', start);
    change('结束时间', end);
    change('检索告警', q);
    click('查询');
    await waitFor(() => expect(list.getByRole('button', { name: '下一页' })).toBeEnabled());
    expect(list.queryByText(open.title)).toBeNull();
    click('下一页');
    expect(await list.findByText(older.title)).toBeVisible();
    expect(list.getByRole('button', { name: '下一页' })).toBeDisabled();
    click('查看告警 #9');
    expect(await screen.findByText('【恢复】已低于等待阈值')).toBeVisible();
    expect(screen.getByText(event.body)).toBeVisible();
    click('返回历史');
    expect(await screen.findByText(older.title)).toBeVisible();
    expect(screen.getByLabelText('检索告警')).toHaveValue(q);
    click('上一页');
    await screen.findByText(resolved.title);
    click('下一页');
    await screen.findByText(older.title);
    click('查询');
    expect(await screen.findByText(resolved.title)).toBeVisible();
    expect(calls().at(-1)?.path).toBe(filtered);
    expect(calls().every((item) => item.method === 'GET')).toBe(true);
  });

  it('blocks an inverted time range before making a request', async () => {
    const calls = mount();
    const list = await show('告警历史');
    await list.findByText(resolved.title);
    change('开始时间', '2027-01-10T10:00');
    change('结束时间', '2027-01-10T09:59');
    click('查询');
    expect(await list.findByText(/开始时间不能晚于结束时间/)).toBeVisible();
    expect(calls().map((item) => item.path)).toEqual([history]);
  });

  it.each([
    ['accepted', 'SMTP 已受理', 'qq', 'QQ 已确认'],
    ['confirmed', '邮件人工确认', 'qq_uncertain', 'QQ 待核对'],
  ])('opens the diagnostic timeline and exports only the projected fields (%s)', async (status, emailLabel, channel, qqLabel) => {
    const create = vi.fn((_blob: Blob) => 'blob:alert-download');
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const calls = mount({ [incident]: { body: {
      ...detail, raw: 'unexpected-raw-field', events: [{ ...event, channel, sent: channel === 'qq' ? event.sent : null,
        email: { status, sent: now, attempts: 2, recipient: 'unexpected-raw-recipient' }, journal: {
        ...event.journal, entries: [{ ...entry, MESSAGE: 'unexpected-raw-journal' }],
      } }],
    } } });
    const modal = await show('查看告警 #12');
    expect(await modal.findByText(entry.summary)).toBeVisible();
    expect(modal.getByText(event.body)).toBeVisible();
    expect(modal.getByText(detail.advice[0])).toBeVisible();
    expect(modal.getByText(new RegExp('通知 #8 · ' + qqLabel))).toBeVisible();
    expect(modal.getByText(emailLabel)).toBeVisible();
    if (status === 'confirmed') {
      expect(modal.getByText(/确认时间/)).toBeVisible();
      expect(modal.queryByText('SMTP 已受理')).toBeNull();
    }
    expect(modal.getByText(/尝试 2 次/)).toBeVisible();
    expect(screen.queryByText(/unexpected-raw/)).toBeNull();
    click('下载脱敏 JSON');
    expect(save).toHaveBeenCalledOnce();
    const reader = new FileReader();
    const json = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(create.mock.calls[0][0]);
    });
    expect(json).not.toContain('unexpected-raw');
    expect(JSON.parse(json).events[0].journal.entries[0].summary).toBe(entry.summary);
    expect(JSON.parse(json).events[0].channel).toBe(channel);
    expect(JSON.parse(json).events[0].email).toEqual({ status, sent: now, attempts: 2 });
    click('返回概况');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls().map((item) => item.path)).toEqual([incident]);
  });

  it('opens the parent incident from a notification, distinguishing imports and missing logs from delivery', async () => {
    const calls = mount({ [incident]: { body: { ...detail, events: [
      { ...event, kind: 'imported', seq: null, sent: null, channel: null,
        body: '从原服务迁入的排队告警', journal: { state: 'disabled', entries: [] } },
      { ...event, kind: 'escalated', created: now - 300, sent: now - 290, journal: { state: 'unavailable', entries: [] } },
    ] } } });
    const modal = await show('查看通知 #8 详情');
    expect(await modal.findByText('从旧版导入')).toBeVisible();
    expect(modal.getByText(/迁移前的投递记录不可用/)).toBeVisible();
    expect(modal.queryByText(/待发送/)).toBeNull();
    expect(modal.getByText('升级')).toBeVisible();
    expect(modal.getByText(/日志暂不可用/)).toBeVisible();
    expect(calls().map((item) => item.path)).toEqual([incident]);
  });

  it('does not reopen an incident after the service withdraws and restores history', async () => {
    let enabled = true;
    mount({ [base]: () => ({ body: { ...snapshot, history_days: enabled ? 30 : undefined } }) });
    const modal = await show('查看告警 #12');
    await modal.findByText(entry.summary);
    enabled = false;
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: '告警历史' })).toBeNull();
    enabled = true;
    click('刷新告警');
    await waitFor(() => expect(document.querySelector('.admin-alerts')).toHaveTextContent('告警历史'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(entry.summary)).toBeNull();
  });

  it.each([
    ['incorrect ID', { ...detail, incident: { ...open, id: 11 } }],
    ['unconfirmed QQ delivery with a timestamp', { ...detail, events: [{ ...event, channel: 'qq_uncertain' }] }],
    ['contradictory mail receipt', { ...detail, events: [{ ...event, email: { status: 'retry', sent: now, attempts: 1 } }] }],
    ['unknown journal state', { ...detail, events: [{ ...event, journal: { ...event.journal, state: 'unknown' } }] }],
  ] as const)('withholds invalid incident data (%s)', async (_, body) => {
    mount({ [incident]: { body } });
    const modal = await show('查看告警 #12');
    expect(await modal.findByText(/暂时无法读取告警详情/)).toBeVisible();
    expect(modal.queryByText(entry.summary)).toBeNull();
    expect(modal.queryByRole('button', { name: '下载脱敏 JSON' })).toBeNull();
  });

  it.each([
    ['an overview', snapshot], ['a negative cursor', { now, items: [resolved], next: -1 }],
  ] as const)('does not mistake %s for a valid history', async (_, body) => {
    mount({ [history]: { body } });
    const list = await show('告警历史');
    expect(await list.findByText(/暂时无法读取告警历史/)).toBeVisible();
    expect(list.queryByText(resolved.title)).toBeNull();
  });

  it.each([404, 503])('withdraws stale details on %i and refreshes without cached ETags', async (code) => {
    let offline = false;
    const headers: Headers[] = [];
    mount({ [incident]: (init) => {
      headers.push(new Headers(init?.headers));
      return offline ? { status: code } : { body: detail, headers: { ETag: '"alert"' } };
    } });
    const modal = await show('查看告警 #12');
    await modal.findByText(entry.summary);
    offline = true;
    click('刷新详情');
    await modal.findByText(/暂时无法读取告警详情/);
    expect(modal.queryByText(entry.summary)).toBeNull();
    offline = false;
    click('刷新详情');
    expect(await modal.findByText(entry.summary)).toBeVisible();
    expect(headers).toHaveLength(3);
    expect(headers.every((header) => !header.has('If-None-Match'))).toBe(true);
  });

  it('withdraws the dialog and the underlying snapshot when permissions change', async () => {
    let revoked = false;
    mount({
      '/api/health': () => ({ body: { ok: true, role: revoked ? 'prover' : 'admin', member_id: 'operator' } }),
      [incident]: () => revoked ? { status: 403 } : { body: detail },
    });
    const modal = await show('查看告警 #12');
    await modal.findByText(entry.summary);
    revoked = true;
    click('刷新详情');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(open.title)).toBeNull();
    expect(screen.queryByText(entry.summary)).toBeNull();
  });
});

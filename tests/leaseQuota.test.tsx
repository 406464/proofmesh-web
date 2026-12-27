import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminOverview } from '../src/api/types';
import { ConfirmProvider, ToastProvider } from '../src/components/ui';
import { hasUnsavedDrafts } from '../src/core/chunkRecovery';
import { SessionProvider } from '../src/core/session';
import { ConfigTab } from '../src/features/admin/ConfigTab';
import { previewQuota, toDraft, type LeaseQuota } from '../src/features/admin/leaseQuota';
import { mockHost, type Route } from './helpers';

const key = 'active_lease_quota';
const startup = { coefficient: 0, base: 4, cap: 20 };
const proposed = { ...startup, coefficient: 0.02 };
const setting = (value = startup, version = 0, overridden = version > 0) => ({ value, startup, version, overridden });

afterEach(() => vi.unstubAllGlobals());

describe('active lease quota experiment', () => {
  it.each([
    // score, coefficient, base, cap, before cap, final
    [0, 0, 4, 20, 4, 4],
    [1000, 0, 4, 20, 4, 4],
    [100, 0.02, 4, 20, 6, 6],
    [100, 0.02, 6, 20, 8, 8],
    [800, 0.02, 4, 20, 20, 20],
    [1000, 0.02, 4, 20, 24, 20],
    [1000, 0.02, 4, 30, 24, 24],
    [1000, 0, 30, 20, 30, 20],
    [100, 0.29, 4, 100, 33, 33],
    [99.99, 0.02, 4, 20, 5, 5],
    [15.55, 2, 4, 50, 35, 35],
    [1_000_000, 0.000001, 4, 20, 5, 5],
  ])('floors %s × %s, adds %s and caps at %s', (score, coefficient, base, cap, beforeCap, limit) => {
    const draft = toDraft({ coefficient, base, cap });
    expect(previewQuota(draft, String(score)).result).toMatchObject({ uncapped: BigInt(beforeCap), limit });
  });

  it('keeps the uncapped count exact beyond Number.MAX_SAFE_INTEGER', () => {
    const draft = toDraft({ coefficient: 1_000_000, base: 1, cap: 1_000_000 });
    expect(previewQuota(draft, '1000000000000').result).toMatchObject({
      uncapped: 1_000_000_000_000_000_001n, limit: 1_000_000,
    });
  });
});

function renderSettings(get: Route, post: Route = { status: 500 }) {
  const { calls } = mockHost({
    '/api/web/bootstrap': { body: { github_enabled: true, github_username: 'admin', github_bound: true } },
    '/api/health': { body: { role: 'admin', roles: ['admin'], member_id: 'admin' } },
    '/api/site-notices': { body: { notices: [] } },
    '/api/admin/settings': get,
    'POST /api/admin/settings': post,
  });
  // An overview-only control must never expose a second JSON editor.
  const overview = { config: { persistent: true, controls: [{ key, label: '通用 JSON 编辑', json: true }] } };
  render(
    <SessionProvider>
      <ToastProvider>
        <ConfirmProvider>
          <ConfigTab overview={overview as unknown as AdminOverview} overviewReady overviewError={null} onRefreshOverview={() => {}} />
        </ConfirmProvider>
      </ToastProvider>
    </SessionProvider>,
  );
  return () => calls.filter((c) => c.path === '/api/admin/settings');
}

async function editor() {
  const card = within(await screen.findByRole('article', { name: '活跃租约配额' }));
  const input = (name: string) => card.getByRole('spinbutton', { name });
  const change = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
  const button = (name: string) => card.getByRole('button', { name });
  return { card, input, change, button, preview: card.getByLabelText('配额预览') };
}

describe('admin active lease quota card', () => {
  it.each([
    {},
    { [key]: { ...setting(), version: null } },
    { [key]: { ...setting(), value: { cap: 20 } } },
    { [key]: setting(proposed, 0, true) },
    { [key]: setting(proposed, 1, false) },
  ])(
    'does not render a generic or writable quota on older or malformed hosts (%j)', async (extra) => {
      renderSettings({ body: { ...extra, planner_can_create_tasks: { value: true, startup: true, overridden: false, version: 0 } } });
      expect(await screen.findByRole('switch')).toBeVisible();
      expect(screen.queryByText('活跃租约配额')).toBeNull();
      expect(screen.queryByText('通用 JSON 编辑')).toBeNull();
    },
  );

  it('previews, saves all three fields with one CAS, reads back and resets with the new version', async () => {
    let entry = setting();
    const requests = renderSettings(() => ({ body: { [key]: entry } }), (init) => {
      const { value } = JSON.parse(String(init?.body)) as { value: LeaseQuota | null };
      entry = setting(value ?? startup, entry.version + 1, value !== null);
      return { body: entry };
    });
    const { card, input, change, button, preview } = await editor();
    expect(card.getAllByRole('spinbutton')).toHaveLength(4);
    expect(screen.queryByText('通用 JSON 编辑')).toBeNull();
    expect(preview).toHaveTextContent(/最终可持有 4 个/);
    change('示例积分', '1000');
    expect(hasUnsavedDrafts()).toBe(false);
    change('积分系数', '0.02');
    expect(hasUnsavedDrafts()).toBe(true);
    expect(preview).toHaveTextContent(/封顶前 24 个.*封顶名额 20 个.*最终可持有 20 个/);
    change('封顶名额', '30');
    expect(preview).toHaveTextContent('最终可持有 24 个');
    change('示例积分', '100');
    expect(preview).toHaveTextContent('最终可持有 6 个');
    fireEvent.click(button('保存配额'));
    expect(await card.findByText(/已保存并回读（v1）/)).toBeVisible();
    expect(requests().map((c) => c.method)).toEqual(['GET', 'POST', 'GET']);
    expect(requests()[1].body).toEqual({ key, expected: 0, value: { ...proposed, cap: 30 } });
    expect(hasUnsavedDrafts()).toBe(false);
    fireEvent.click(button('恢复启动值'));
    expect(await card.findByText(/已保存并回读（v2）/)).toBeVisible();
    expect(requests()[3].body).toEqual({ key, expected: 1, value: null });
    expect(input('积分系数')).toHaveValue(0);
    expect(input('封顶名额')).toHaveValue(20);
    expect(preview).toHaveTextContent('最终可持有 4 个');
  });

  it('rejects invalid counts, out-of-range or overprecise decimals without a write', async () => {
    const requests = renderSettings({ body: { [key]: setting() } });
    const { input, change, button } = await editor();
    for (const [label, invalid] of [
      ['积分系数', '-1'], ['积分系数', '0.0000001'], ['积分系数', '1000001'], ['基础名额', '0'],
      ['基础名额', '1.5'], ['封顶名额', ''], ['封顶名额', '1000001'], ['示例积分', '0.001'],
    ]) {
      const original = (input(label) as HTMLInputElement).value;
      change(label, invalid);
      expect(input(label)).toBeInvalid();
      expect(button('保存配额')).toBeDisabled();
      fireEvent.submit(button('保存配额').closest('form')!);
      change(label, original);
    }
    expect(requests()).toHaveLength(1);
  });

  it('preserves the draft across a 409 and a visibility refresh until explicit reapplication', async () => {
    let entry = setting();
    const requests = renderSettings(() => ({ body: { [key]: entry } }), (init) => {
      const { expected } = JSON.parse(String(init?.body));
      if (expected !== entry.version) return { status: 409 };
      entry = setting(proposed, expected + 1);
      return { body: entry };
    });
    const { card, change, input, button } = await editor();
    change('积分系数', '0.02');
    entry = setting({ ...startup, base: 6 }, 1);
    fireEvent.click(button('保存配额'));
    expect(await card.findByText(/409 冲突/)).toBeVisible();
    expect(await card.findByText('v1')).toBeVisible();
    entry = setting(startup, 2);
    fireEvent(document, new Event('visibilitychange'));
    expect(await card.findByText('v2')).toBeVisible();
    expect(input('积分系数')).toHaveValue(0.02);
    expect(button('保存配额')).toBeDisabled();
    fireEvent.click(button('重新应用草稿'));
    expect(requests().filter((c) => c.method === 'POST')).toHaveLength(1);
    fireEvent.click(button('保存配额'));
    expect(await card.findByText(/已保存并回读（v3）/)).toBeVisible();
    expect(requests().filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { key, expected: 0, value: proposed }, { key, expected: 2, value: proposed },
    ]);
  });

  it.each([
    ['post', '保存配额失败'],
    ['read', '回读失败'],
    ['mismatch', '回读结果与保存请求不一致'],
    ['startup', '回读结果与保存请求不一致'],
    ['newer', '保存后配额又被更新'],
  ])('does not claim success after %s failure and discards only on successful reload', async (fault, message) => {
    let posted = false;
    let reload = false;
    const requests = renderSettings(() => {
      if (!posted) return { body: { [key]: setting() } };
      if (reload) return { body: { [key]: setting(startup, 3) } };
      if (fault === 'read' || fault === 'post') return { status: 500 };
      if (fault === 'startup') return { body: { [key]: { ...setting(proposed, 1), startup: { ...startup, base: 9 } } } };
      return { body: { [key]: setting(startup, fault === 'newer' ? 2 : 1) } };
    }, () => {
      posted = true;
      return fault === 'post' ? { status: 500 } : { body: setting(proposed, 1) };
    });
    const { card, change, input, button } = await editor();
    change('积分系数', '0.02');
    fireEvent.click(button('保存配额'));
    expect(await card.findByText(new RegExp(message))).toBeVisible();
    expect(card.queryByText(/已保存并回读/)).toBeNull();
    if (fault === 'read') {
      fireEvent.click(button('重新加载生效值'));
      expect(await card.findByText(/重新加载失败/)).toBeVisible();
    }
    expect(input('积分系数')).toHaveValue(0.02);
    expect(hasUnsavedDrafts()).toBe(true);
    reload = true;
    fireEvent.click(button('重新加载生效值'));
    await waitFor(() => expect(input('积分系数')).toHaveValue(0));
    expect(card.queryByRole('alert')).toBeNull();
    expect(hasUnsavedDrafts()).toBe(false);
    expect(requests().filter((c) => c.method === 'POST')).toHaveLength(1);
  });
});

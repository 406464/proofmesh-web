import assert from 'node:assert/strict';
import { journey } from './offline.mjs';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const task = '/workbench/L-task-001';
const panel = (page, name) => page.getByRole('region', { name, exact: true });
const proofRead = (url) => url.searchParams.get('include_proofs') === '1';

async function assertNoProof(page) {
  const view = panel(page, '合并证明');
  assert.ok(!/syntheticMarker|Snapshot\.lean/.test(await page.locator('body').textContent()),
    'Old proof is still mounted');
  assert.equal(await view.getByRole('button', { name: /下载|复制|查看完整/ }).count(), 0,
    'Old export controls are still available');
}

for (const fault of ['403', 'omitted source', 'version mismatch']) {
  journey('A01 · retire proof and exports after ' + fault, async (s) => {
    const { go, page } = s;
    let fail = false;
    s.transform = ({ url, reply }) => {
      if (!url.searchParams.has('include_proofs')) return;
      const data = reply.json;
      data.module_name = 'Snapshot';
      if (!proofRead(url)) return;
      data.merged_source = '-- syntheticMarker';
      if (!fail) return;
      if (fault === '403') Object.assign(reply, { status: 403, json: { error: 'denied' } });
      else if (fault === 'omitted source') delete data.merged_source;
      else data.merge_version++;
    };
    await go(task + '?tab=merged');
    const view = panel(page, '合并证明');
    await button(view, '下载 .lean').waitFor();
    await view.getByText('Snapshot.lean').waitFor();
    assert.ok((await view.innerText()).includes('syntheticMarker'));
    fail = true;
    await button(view, '刷新').click();
    await view.getByText(fault === 'version mismatch' ? /版本.*不一致/ : /当前身份无权/).waitFor();
    await assertNoProof(page);
  }, { token: 'dev-admin' });
}

journey('A01 · a late read cannot restore another member’s proof', async (s) => {
  const { page, go } = s;
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  let pause = false;
  s.transform = async ({ url, reply }) => {
    if (!proofRead(url) || !Object.hasOwn(reply.json, 'merged_source')) return;
    reply.json.merged_source = '-- syntheticMarker';
    if (pause) {
      held.resolve();
      await release.promise;
    }
  };
  await go(task + '?tab=merged');
  const view = panel(page, '合并证明');
  await button(view, '下载 .lean').waitFor();
  pause = true;
  await button(view, '刷新').click();
  await held.promise;
  await button(view, '读取中…').waitFor();
  await assertNoProof(page);
  await button(page, '退出').click();
  const banner = page.getByRole('banner');
  await button(banner, '令牌登录').click();
  await banner.getByLabel('成员令牌', { exact: true }).fill('dev-prover');
  await button(banner, '连接').click();
  await page.getByRole('link', { name: 'bob', exact: true }).waitFor();
  release.resolve();
  await view.getByText(/当前身份无权/).waitFor();
  await assertNoProof(page);
}, { token: 'dev-admin' });

const draftText = ['by exact aux', 'lemma aux : True := trivial', 'Mathlib'];
const draftFields = (view) => [/草稿 Lean/, /^辅助引理/, /^额外导入/].map((name) =>
  view.getByRole('textbox', { name }));

async function fillDraft(view) {
  for (const [index, field] of draftFields(view).entries()) await field.fill(draftText[index]);
}

async function assertDraft(view) {
  for (const [index, field] of draftFields(view).entries()) assert.equal(await field.inputValue(), draftText[index]);
}

journey('A02 · unresolved link stays inert until a deliberate selection', async (s) => {
  const { go, page, writes } = s;
  // The legacy mock omits this newer lease field. Preserve the seeded agent.
  s.transform = ({ url, reply }) => {
    if (url.searchParams.get('include_proofs') === '0') {
      reply.json.nodes.find((n) => n.node_id === 'child-3').draft_lease_matches = true;
    }
  };
  await go(task + '?tab=draft&node=removed');
  const view = panel(page, '草稿验证');
  const select = view.getByLabel(/目标节点/);
  const submit = button(view, '提交草稿验证');
  assert.equal(await select.inputValue(), 'removed');
  assert.equal(new URL(page.url()).searchParams.get('node'), 'removed');
  assert.match(await view.getByRole('alert').innerText(), /removed/);
  assert.ok(await submit.isDisabled());
  assert.equal(await button(view, '认领此节点').count(), 0);
  assert.equal(writes.length, 0);
  await select.selectOption('child-3');
  await view.getByText(/目标命题 · child-3/).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), 'child-3');
  assert.equal(await select.inputValue(), 'child-3');
  await fillDraft(view);
  await submit.click();
  await panel(page, '草稿验证结果').getByText('编译通过', { exact: true }).waitFor();
  assert.equal(writes.length, 1);
  const args = writes[0].body.params.arguments;
  assert.equal(args.node_id, 'child-3');
  assert.deepEqual([args.proof_body, args.helpers, ...args.imports], draftText);
  await assertDraft(view);
});

journey('A03 · node, tab, Back and task switch retain each draft field', async ({ page, go, writes }) => {
  await go(task + '?tab=draft&node=child-1');
  const view = panel(page, '草稿验证');
  await fillDraft(view);
  const select = view.getByLabel(/目标节点/);
  await select.selectOption('child-2');
  for (const field of draftFields(view)) assert.equal(await field.inputValue(), '');
  await select.selectOption('child-1');
  const policy = page.getByRole('tab', { name: /提案与策略/ });
  await policy.click();
  const tags = page.getByLabel(/任务标签/);
  await tags.fill('local-edit');
  await page.goBack();
  await view.waitFor();
  await page.getByLabel('快速切换任务').selectOption('L-task-002');
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/Lean 草稿.*策略/).waitFor();
  await button(dialog, '留在任务').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, task);
  await assertDraft(view);
  await policy.click();
  assert.equal(await tags.inputValue(), 'local-edit');
  assert.equal(writes.length, 0);
}, { token: 'dev-admin' });

journey('A04 · a nonzero adjustment needs no stop confirmation', async ({ page, go, writes }) => {
  await go('/account');
  const count = page.getByRole('spinbutton', { name: '并行 Prover 数量' });
  await count.fill('1');
  await count.press('Enter');
  await page.getByText(/已将期望并行 Prover 数量调整为 1/).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.deepEqual(writes, [{ path: '/api/me/agents', body: { count: 1 } }]);
});

for (const path of ['input', 'stepper', 'Enter', 'stop all', 'lost reply']) {
  journey('A04 · cancel and double-confirm zero via ' + path, async (s) => {
    const { go, page, writes } = s;
    let readBack = false;
    s.transform = ({ url, method, reply }) => {
      if (url.pathname !== '/api/me/agents' || !writes.length) return;
      if (method === 'POST' && path === 'lost reply') reply.drop = true;
      if (method === 'GET' && reply.json.desired_count === 0) readBack = true;
    };
    await go('/account');
    const count = page.getByRole('spinbutton', { name: '并行 Prover 数量' });
    assert.equal(await count.inputValue(), '2');
    if (path === 'stepper') await button(page, '减少并行数量').dblclick();
    else if (path !== 'stop all') await count.fill('0');
    const submit = () => path === 'Enter' ? count.press('Enter')
      : button(page, path === 'stop all' ? '全部停止' : '应用并行数').click();
    await submit();
    const dialog = page.getByRole('dialog');
    assert.match(await dialog.innerText(), /从 2 调整为 0/);
    assert.match(await dialog.innerText(), /在线 2 个实例，活跃租约 1 个/);
    await button(dialog, '取消').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(writes.length, 0);
    await submit();
    await button(dialog, '确认全部停止').dblclick();
    await button(page, '全部停止').waitFor({ state: 'hidden' });
    assert.ok(readBack, 'Expected a fresh activity report after the write');
    assert.deepEqual(writes, [{ path: '/api/me/agents', body: { count: 0 } }]);
    assert.equal(await count.inputValue(), '0');
    if (path === 'lost reply') assert.equal(await page.getByText(/已停用全部并行/).count(), 0);
  });
}

journey('B05 · token panel fits narrow viewports, returns focus and recovers from 401', async ({ page, go }) => {
  await go('/');
  const trigger = button(page, '令牌登录');
  const form = page.locator('#token-form');
  const input = page.getByLabel('成员令牌', { exact: true });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && scrollX === 0 &&
    Array.from(document.querySelectorAll('#token-form, #token-form input, #token-form button')).every((e) => {
      const { left, right } = e.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    }));
  for (const width of [320, 360, 375, 390, 520, 768]) {
    await page.setViewportSize({ width, height: 780 });
    await trigger.click();
    await input.waitFor();
    assert.ok(await fits(), 'Panel overflow at ' + width);
    await page.keyboard.press('Escape');
    await form.waitFor({ state: 'hidden' });
    assert.ok(await trigger.evaluate((e) => document.activeElement === e));
    assert.ok(await fits(), 'Page shifted at ' + width);
  }
  await page.setViewportSize({ width: 320, height: 780 });
  await trigger.click();
  await input.fill('invalid-test');
  await input.press('Enter');
  await form.getByText(/令牌无效或已过期/).waitFor();
  assert.equal(await input.inputValue(), '');
  assert.ok(await fits());
  await input.fill('dev-prover');
  await button(form, '更换令牌').click();
  await page.getByRole('link', { name: 'bob', exact: true }).waitFor();
}, { token: null, width: 320 });

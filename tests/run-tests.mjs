#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// Lightweight DOM mock for testing pagination.js + scroll-rail sibling ordering
function createMiniDom() {
  class MiniElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.className = '';
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.textContent = '';
      this.id = '';
      this.classList = {
        contains: (cls) => this.className.split(/\s+/).filter(Boolean).includes(cls),
        add: (cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          set.add(cls);
          this.className = [...set].join(' ');
        },
      };
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          this.textContent += n;
        } else if (n) {
          if (n.parentNode) n.parentNode.removeChild(n);
          n.parentNode = this;
          this.children.push(n);
        }
      }
    }
    removeChild(node) {
      const idx = this.children.indexOf(node);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        node.parentNode = null;
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this.textContent = '';
      this.append(...nodes);
    }
    after(node) {
      if (!this.parentNode) return;
      if (node.parentNode) node.parentNode.removeChild(node);
      const idx = this.parentNode.children.indexOf(this);
      this.parentNode.children.splice(idx + 1, 0, node);
      node.parentNode = this.parentNode;
    }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? this.parentNode.children[idx + 1] ?? null : null;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector.startsWith('.') && cur.classList.contains(selector.slice(1))) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(matchFn) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchFn(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  }

  const body = new MiniElement('body');
  const doc = {
    body,
    createElement: (tag) => new MiniElement(tag),
    getElementById: (id) => body.querySelectorAll((n) => n.id === id)[0] ?? null,
    querySelector: (sel) => {
      const m = sel.match(/^nav\.pager\[data-pager-for="(.+)"\]$/);
      if (m) {
        const key = m[1];
        return body.querySelectorAll((n) => n.tagName === 'NAV' && n.classList.contains('pager') && n.dataset.pagerFor === key)[0] ?? null;
      }
      return null;
    },
  };
  return { MiniElement, doc, body };
}

console.log('Running proofmesh-web test suite...\n');

await test('1. Build static artifacts and verify manifest SHA-256 checksums', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { stdio: 'pipe' });
  const manifestPath = path.join(distDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'dist/manifest.json must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

  for (const required of [
    'index.html',
    'account.html',
    'join.html',
    'assets/data.js',
    'assets/templates.js',
    'assets/runtime-config.js',
    'assets/pagination.js',
    'assets/dashboard.js',
    'assets/account.js',
    'assets/dashboard.css',
    'assets/account.css',
    'assets/tile-motion.css',
    'assets/metro-strict.css',
    'static/workbench/katex.min.css',
    'static/workbench/katex.min.js',
    'static/workbench/markdown-it.min.js',
    'static/workbench/KaTeX-LICENSE',
    'static/workbench/markdown-it-LICENSE',
  ]) {
    assert.ok(manifest.files[required], `manifest must include ${required}`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(distDir, required))).digest('hex');
    assert.equal(actual, manifest.files[required], `SHA-256 mismatch for ${required}`);
  }
});

await test('2. All built JS files pass node --check syntax validation', () => {
  const assetsDir = path.join(distDir, 'assets');
  for (const file of fs.readdirSync(assetsDir)) {
    if (file.endsWith('.js')) {
      execFileSync(process.execPath, ['--check', path.join(assetsDir, file)], { stdio: 'pipe' });
    }
  }
});

await test('3. No unresolved Python template placeholders in built HTML/JS', () => {
  const forbidden = /__(PROOFMESH|GITHUB|AUTH_FORM|ADMIN_TOKEN|INSTALLER|LEGACY_JOIN|TOKENLESS|ACCESS_REQUIRED|VERIFIER|TILE_|WORKER_COMMAND|SHARED_WORKER|CLI_INSTALL)[A-Z0-9_]*__/;
  for (const rel of ['index.html', 'account.html', 'join.html', 'assets/dashboard.js', 'assets/account.js']) {
    const content = fs.readFileSync(path.join(distDir, rel), 'utf-8');
    assert.equal(forbidden.test(content), false, `Found unresolved placeholder in ${rel}`);
  }
});

await test('4. Issue #264: 365 tasks pagination, page navigation, page-size switch, and locateIndex', () => {
  const { doc, body } = createMiniDom();
  const section = doc.createElement('section');
  const taskList = doc.createElement('div');
  taskList.id = 'live-tasks';
  section.append(taskList);
  body.append(section);

  const sandbox = { window: {}, document: doc, CSS: { escape: (s) => s } };
  vm.runInNewContext(fs.readFileSync(path.join(distDir, 'assets', 'pagination.js'), 'utf-8'), sandbox);
  const pg = sandbox.window.PM_PAGINATION;

  const tasks = Array.from({ length: 365 }, (_, i) => ({ task_id: `task-${String(i + 1).padStart(3, '0')}` }));
  let renders = 0;
  let lastResult;
  const render = (locateIndex = -1) => {
    renders++;
    lastResult = pg.paginateItems({
      id: 'live-tasks',
      items: tasks,
      anchor: taskList,
      defaultSize: 12,
      sizes: [12, 24, 48],
      label: '任务进度分页',
      locateIndex,
      onPageChange: () => render(),
    });
  };

  render();
  assert.equal(lastResult.slice.length, 12);
  assert.equal(lastResult.totalPages, 31);
  assert.equal(lastResult.slice[0].task_id, 'task-001');

  const nav = doc.querySelector('nav.pager[data-pager-for="live-tasks"]');
  assert.ok(nav && !nav.hidden, 'pager must be visible for 365 tasks');
  const status = nav.querySelectorAll((n) => n.classList.contains('pager-status'))[0];
  assert.equal(status.textContent, '第 1 / 31 页 · 共 365 项');

  // Click "末页" -> page 31 with 5 items (365 - 30*12 = 5)
  const btns = nav.querySelectorAll((n) => n.classList.contains('pager-btn'));
  btns[3].onclick();
  assert.equal(lastResult.page, 31);
  assert.equal(lastResult.slice.length, 5);
  assert.equal(lastResult.slice[0].task_id, 'task-361');

  // Return from workbench with livePosition.taskId at index 250 -> page 21 (floor(250/12)+1 = 21)
  render(250);
  assert.equal(lastResult.page, 21);
  assert.ok(lastResult.slice.some((t) => t.task_id === 'task-251'));

  // Switch page size to 48 -> resets to page 1 with 48 items
  const select = nav.querySelectorAll((n) => n.tagName === 'SELECT')[0];
  select.value = '48';
  select.onchange();
  assert.equal(lastResult.page, 1);
  assert.equal(lastResult.slice.length, 48);
  assert.equal(lastResult.totalPages, 8);
  assert.ok(renders >= 4);
});

await test('5. Issue #264: 144 members pagination, small dataset auto-hide, and scroll-rail sibling order', () => {
  const { doc, body } = createMiniDom();
  const section = doc.createElement('section');
  const wrap = doc.createElement('div');
  wrap.id = 'live-members';
  wrap.className = 'table-wrap';
  const rail = doc.createElement('div');
  rail.className = 'scroll-rail';
  const hint = doc.createElement('p');
  hint.className = 'scroll-hint';
  section.append(wrap, rail, hint);
  body.append(section);

  const sandbox = { window: {}, document: doc, CSS: { escape: (s) => s } };
  vm.runInNewContext(fs.readFileSync(path.join(distDir, 'assets', 'pagination.js'), 'utf-8'), sandbox);
  const pg = sandbox.window.PM_PAGINATION;

  // 144 members -> 10 pages of 15
  const members = Array.from({ length: 144 }, (_, i) => ({ member: `m-${i + 1}` }));
  const res = pg.paginateItems({
    id: 'live-members',
    items: members,
    anchor: wrap,
    defaultSize: 15,
    sizes: [15, 30, 50],
    label: '成员贡献分页',
  });
  assert.equal(res.slice.length, 15);
  assert.equal(res.totalPages, 10);

  // Critical DOM contract: wrap.nextElementSibling === rail, pager mounted AFTER hint!
  const nav = doc.querySelector('nav.pager[data-pager-for="live-members"]');
  assert.ok(nav && !nav.hidden);
  assert.equal(wrap.nextElementSibling, rail, 'wrap.nextElementSibling must remain .scroll-rail');
  assert.equal(rail.nextElementSibling, hint, 'rail.nextElementSibling must remain .scroll-hint');
  assert.equal(hint.nextElementSibling, nav, 'pager must mount immediately after .scroll-hint');

  // Small dataset (8 members <= 15) -> auto-hides pager
  const smallRes = pg.paginateItems({
    id: 'live-members',
    items: members.slice(0, 8),
    anchor: wrap,
    defaultSize: 15,
    sizes: [15, 30, 50],
  });
  assert.equal(smallRes.slice.length, 8);
  assert.equal(nav.hidden, true, 'pager must hide automatically for small datasets');
});

await test('6. Strict Metro UI CSS audit (Goldbach palette preserved, 0px geometry, no elevation shadows)', () => {
  const dashCss = fs.readFileSync(path.join(distDir, 'assets', 'dashboard.css'), 'utf-8');
  const strictCss = fs.readFileSync(path.join(distDir, 'assets', 'metro-strict.css'), 'utf-8');
  const acctCss = fs.readFileSync(path.join(distDir, 'assets', 'account.css'), 'utf-8');

  // Goldbach Research dark/light palette preserved verbatim
  for (const token of ['--page: #121b16', '--accent: #e3c580', '--page: #f6f4ed', '--accent: #204136']) {
    assert.ok(dashCss.includes(token), `Goldbach color token missing: ${token}`);
  }

  // No non-zero border-radius in metro-strict.css
  const strictRadii = [...strictCss.matchAll(/border-radius\s*:\s*([^;}\n]+)/g)].map((m) => m[1].trim());
  assert.ok(strictRadii.length > 0);
  for (const val of strictRadii) {
    assert.equal(val, '0', `metro-strict.css must only use border-radius: 0 (found ${val})`);
  }

  // No non-inset drop shadows in any stylesheet
  for (const [name, css] of [['dashboard.css', dashCss], ['account.css', acctCss], ['metro-strict.css', strictCss]]) {
    for (const m of css.matchAll(/box-shadow\s*:\s*([^;}\n]+)/g)) {
      const val = m[1].trim();
      assert.ok(val === 'none' || val.startsWith('inset'), `Non-Metro drop-shadow in ${name}: ${val}`);
    }
  }

  // Search and pager styles exist
  assert.ok(strictCss.includes('#live-task-search'), 'metro-strict.css must style #live-task-search');
  assert.ok(strictCss.includes('nav.pager'), 'metro-strict.css must style nav.pager');
});

await test('7. Same-origin route contract (GET static pages vs POST /auth/github/account proxied to Host)', async () => {
  const mockHost = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/auth/github/account') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ proxied: 'host-account-post' }));
      return;
    }
    if (req.url === '/auth/github/session') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ login: 'tester', bound: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockHost.listen(0, '127.0.0.1', resolve));
  const hostPort = mockHost.address().port;
  const webPort = hostPort + 1000 > 65000 ? hostPort - 100 : hostPort + 100;

  const devProc = spawn(
    process.execPath,
    [path.join(root, 'scripts', 'dev-server.mjs'), '--port', String(webPort), '--host-url', `http://127.0.0.1:${hostPort}`],
    { stdio: 'pipe' }
  );

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('dev-server startup timeout')), 5000);
      devProc.stdout.on('data', (chunk) => {
        if (String(chunk).includes('listening')) {
          clearTimeout(timer);
          resolve();
        }
      });
      devProc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`dev-server exited early with code ${code}`));
      });
    });

    const base = `http://127.0.0.1:${webPort}`;
    // GET SPA routes -> index.html
    for (const route of ['/', '/live', '/status', '/admin', '/join/form']) {
      const res = await fetch(base + route);
      assert.equal(res.status, 200, `GET ${route} should return 200`);
      const text = await res.text();
      assert.ok(text.includes('id="live-task-search"'), `GET ${route} should serve index.html with search bar`);
    }
    // GET /join -> join.html
    const joinRes = await fetch(base + '/join');
    assert.equal(joinRes.status, 200);
    assert.ok((await joinRes.text()).includes('加入 ProofMesh'));

    // GET /auth/github/account -> static account.html
    const acctGet = await fetch(base + '/auth/github/account');
    assert.equal(acctGet.status, 200);
    assert.ok((await acctGet.text()).includes('个人中心'));

    // POST /auth/github/account -> proxied to Host!
    const acctPost = await fetch(base + '/auth/github/account', { method: 'POST', body: '{}' });
    assert.equal(acctPost.status, 200);
    assert.deepEqual(await acctPost.json(), { proxied: 'host-account-post' });

    // GET /static/workbench/katex.min.css -> static asset
    const katex = await fetch(base + '/static/workbench/katex.min.css');
    assert.equal(katex.status, 200);
  } finally {
    devProc.kill('SIGTERM');
    mockHost.close();
  }
});

await test('8. Source parity: exploration-token display, admin credential note, and onboarding text migrated from the Host shell', () => {
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const dashboardJs = fs.readFileSync(path.join(distDir, 'assets', 'dashboard.js'), 'utf8');
  const runtimeJs = fs.readFileSync(path.join(distDir, 'assets', 'runtime-config.js'), 'utf8');
  const paginationJs = fs.readFileSync(path.join(distDir, 'assets', 'pagination.js'), 'utf8');
  const accountHtml = fs.readFileSync(path.join(distDir, 'account.html'), 'utf8');

  // Exploration-token tile + scope note (legacy dashboard.py token tile drift)
  for (const needle of ['exploration-tokens', 'reported-tokens-total', 'token-scope', '会话输入']) {
    assert.ok(indexHtml.includes(needle), `index.html missing ${needle}`);
  }
  assert.ok(indexHtml.includes('探索工单以事件记录计数'), 'leaderboard measurement note not updated');
  // Leaderboard / member tables carry the exploration columns
  assert.ok(dashboardJs.includes('research_events'), 'dashboard.js missing research_events column');
  assert.ok(dashboardJs.includes('research_self_reported_tokens'), 'dashboard.js missing research_self_reported_tokens column');
  assert.ok(dashboardJs.includes('self_reported_exploration'), 'dashboard.js missing exploration token fill');
  // buildInvite step 0 presence reporting
  assert.ok(dashboardJs.includes('report_presence'), 'buildInvite missing report_presence step');
  // Admin sign-in credential note + headless runtime probe
  assert.ok(indexHtml.includes('admin-signin-note'), 'index.html missing admin sign-in note');
  assert.ok(indexHtml.includes('未配置任何管理凭据'), 'admin note text missing');
  assert.ok(runtimeJs.includes('/api/runtime'), 'runtime-config missing /api/runtime probe');
  assert.ok(runtimeJs.includes('admin_credentials_configured'), 'runtime-config missing credential-state flag');
  // Account page client-credential paragraph
  assert.ok(accountHtml.includes('客户端凭据由安装向导自动签发'), 'account.html missing client-credential note');
  // Pagination state reset used on tab switches
  assert.ok(paginationJs.includes('resetAll'), 'pagination.js missing resetAll');
});

await test('9. Headless Host contract: runtime-config clears installer_origin when client_artifacts_hosted is false', async () => {
  const runtimeCode = fs.readFileSync(path.join(distDir, 'assets', 'runtime-config.js'), 'utf8');
  const makeSandbox = (runtimePayload) => {
    const { doc } = createMiniDom();
    const sandbox = {
      window: {},
      document: doc,
      location: { origin: 'http://106.55.18.79:8765' },
      fetch: async (url) => {
        if (url === '/auth/github/session') {
          return { ok: true, json: async () => ({ login: 'octocat', bound: true }) };
        }
        if (url === '/api/health') {
          return { ok: false, json: async () => ({}) };
        }
        if (url === '/api/runtime') {
          return { ok: true, json: async () => runtimePayload };
        }
        return { ok: false, json: async () => ({}) };
      },
    };
    sandbox.window = sandbox;
    vm.runInNewContext(runtimeCode, sandbox);
    return sandbox;
  };

  const headless = makeSandbox({
    api_mode: 'headless',
    database_backend: 'postgresql',
    github_login: true,
    auth_required: true,
    client_artifacts_hosted: false,
    verifier_mode: 'local',
    metacognition: false,
  });
  const rtHeadless = await headless.bootstrapProofMeshRuntime();
  assert.equal(rtHeadless.client_artifacts_hosted, false);
  assert.equal(rtHeadless.installer_origin, null);
  assert.equal(rtHeadless.database_backend, 'postgresql');

  const hosted = makeSandbox({
    api_mode: 'headless',
    database_backend: 'postgresql',
    github_login: true,
    auth_required: true,
    client_artifacts_hosted: true,
    verifier_mode: 'remote',
    metacognition: true,
  });
  const rtHosted = await hosted.bootstrapProofMeshRuntime();
  assert.equal(rtHosted.client_artifacts_hosted, true);
  assert.equal(rtHosted.installer_origin, 'http://106.55.18.79:8765');
  assert.equal(rtHosted.remote_verifier, true);
  assert.equal(rtHosted.metacognition, true);

  // Verify applyRuntimeChrome preserves #join-host when join-prompt is rendered without hosted installer
  const tplCode = fs.readFileSync(path.join(distDir, 'assets', 'templates.js'), 'utf8');
  const { doc, body } = createMiniDom();
  doc.createTextNode = (txt) => txt;
  doc.querySelectorAll = () => [];
  const pre = doc.createElement('pre');
  pre.id = 'join-prompt';
  const span = doc.createElement('span');
  span.id = 'join-host';
  pre.append(span);
  body.append(pre);
  const chromeSandbox = {
    window: {},
    document: doc,
    location: { origin: 'http://106.55.18.79:8765' },
  };
  chromeSandbox.window = chromeSandbox;
  vm.runInNewContext(tplCode, chromeSandbox);
  vm.runInNewContext(runtimeCode, chromeSandbox);
  assert.ok(doc.getElementById('join-host'), '#join-host must remain in DOM after applyRuntimeChrome');
  assert.equal(doc.getElementById('join-host').textContent, 'http://106.55.18.79:8765');
});

await test('10. reaction.js scheduler: failure backoff, recover callback, in-flight guard, visibility pause', async () => {
  const handlers = {};
  const timerMap = new Map();
  let timerSeq = 0;
  const sandbox = {
    window: {},
    document: {
      hidden: false,
      addEventListener: (type, fn) => { handlers[type] = fn; },
    },
    setTimeout: (fn, ms) => { const id = ++timerSeq; timerMap.set(id, { fn, ms, interval: false }); return id; },
    clearTimeout: (id) => { timerMap.delete(id); },
    setInterval: (fn, ms) => { const id = ++timerSeq; timerMap.set(id, { fn, ms, interval: true }); return id; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(distDir, 'assets', 'reaction.js'), 'utf-8'), sandbox);
  const R = sandbox.window.PM_REACTION;

  let pollCalls = 0;
  let tickCalls = 0;
  let errorCalls = 0;
  let recoverCalls = 0;
  let pollMode = 'reject';
  let releasePoll = null;
  R.start({
    tick: () => { tickCalls++; },
    poll: async () => {
      pollCalls++;
      if (pollMode === 'reject') throw new Error('boom');
      if (pollMode === 'hang') return new Promise((resolve) => { releasePoll = resolve; });
    },
    onError: () => { errorCalls++; },
    onRecover: () => { recoverCalls++; },
  });
  await new Promise((resolve) => setTimeout(resolve, 0)); // let the immediate first poll settle

  // First failure arms exponential backoff and surfaces exactly once.
  assert.equal(R.stats().failures, 1);
  assert.equal(errorCalls, 1);
  assert.equal(R.pollDelay(), 30000);
  const armed = [...timerMap.values()].filter((t) => !t.interval);
  assert.equal(armed.length, 1);
  assert.equal(armed[0].ms, 30000);

  // A successful poll resets backoff and fires the recover callback.
  pollMode = 'ok';
  await R.refresh();
  assert.equal(R.stats().failures, 0);
  assert.equal(recoverCalls, 1);
  assert.equal(R.pollDelay(), 15000);

  // While a poll is in flight, concurrent refreshes are coalesced.
  pollMode = 'hang';
  const before = pollCalls;
  R.refresh();
  R.refresh();
  assert.equal(pollCalls, before + 1);
  releasePoll();
  await new Promise((resolve) => setTimeout(resolve, 0));

  // Hidden tabs pause polling and the tick; resuming polls immediately.
  sandbox.document.hidden = true;
  handlers.visibilitychange();
  assert.equal(R.stats().visible, false);
  assert.equal([...timerMap.values()].filter((t) => !t.interval).length, 0);
  const tickTimer = [...timerMap.values()].find((t) => t.interval);
  tickTimer.fn();
  assert.equal(tickCalls, 0);
  const pollBefore = pollCalls;
  sandbox.document.hidden = false;
  handlers.visibilitychange();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pollCalls, pollBefore + 1);
});

console.log(`\n${passed} tests passed.`);

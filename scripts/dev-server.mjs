#!/usr/bin/env node
/**
 * Local static server + same-origin reverse proxy for proofmesh-web.
 *
 * Usage:
 *   node scripts/dev-server.mjs [--port 4173] [--host-url http://127.0.0.1:8765]
 *                               [--mock-github] [--host-token <bearer>]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
function hasFlag(name) {
  return args.includes(name);
}

const port = Number(getArg('--port', process.env.PORT || '4173'));
const hostUrl = new URL(getArg('--host-url', process.env.PROOFMESH_HOST_URL || 'http://127.0.0.1:8765'));
const mockGithubEnabled = hasFlag('--mock-github') || process.env.MOCK_GITHUB === '1';
const mockHostToken = getArg('--host-token', process.env.PROOFMESH_HOST_TOKEN || '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
};

const SPA_ROUTES = new Set(['/', '/live', '/status', '/admin', '/join/form']);

// In-memory mock GitHub state for local UI preview (--mock-github)
const mockState = {
  signedIn: hasFlag('--mock-signed-in'),
  login: 'demo-github',
  github_id: 583231,
  member_id: 'planner-alpha',
  roles: ['admin', 'planner', 'prover'],
  pending: null,
  devices: [
    { id: 'dev-macbook', name: 'MacBook Pro · Claude Code', role: 'planner+prover' },
    { id: 'dev-linux', name: 'Workstation · Codex CLI', role: 'prover' },
  ],
  agents: [
    {
      agent_id: 'planner-alpha/claude-4',
      status: 'working',
      enabled: true,
      node_id: 'goldbach_major_arc_sub_1',
      last_seen_at: Math.floor(Date.now() / 1000) - 18,
      solved_hour: 3,
      access_id: 'acc-1',
    },
    {
      agent_id: 'planner-alpha/codex-cli',
      status: 'idle',
      enabled: true,
      node_id: null,
      last_seen_at: Math.floor(Date.now() / 1000) - 65,
      solved_hour: 2,
      access_id: 'acc-2',
    },
  ],
  migrationDeadline: null,
  requests: [
    {
      request_id: 'req-1',
      login: 'new-prover-dev',
      github_id: 9012345,
      member_id: 'prover-epsilon',
      roles: JSON.stringify(['prover']),
    },
  ],
  members: [
    {
      login: 'demo-github',
      github_id: 583231,
      member_id: 'planner-alpha',
      roles: JSON.stringify(['admin', 'trusted_verifier']),
      legacy_blocked: true,
    },
    {
      login: 'euler-fan',
      github_id: 4129876,
      member_id: 'planner-beta',
      roles: JSON.stringify(['planner', 'draft_verifier']),
      legacy_blocked: false,
    },
  ],
  legacy: [
    {
      source: 'dynamic',
      member_id: 'planner-alpha',
      token_hint: 'pm_...9a2f',
      last_used_at: Math.floor(Date.now() / 1000) - 3600,
      revoked_at: null,
    },
    {
      source: 'static',
      member_id: 'prover-legacy',
      token_hint: 'pm_...4c11',
      last_used_at: Math.floor(Date.now() / 1000) - 86400,
      revoked_at: null,
    },
  ],
  audit: [
    {
      at: Math.floor(Date.now() / 1000) - 1800,
      actor: 'demo-github',
      action: 'approve',
      github_id: 4129876,
      member_id: 'planner-beta',
    },
  ],
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function serveFile(res, relPath) {
  const full = path.resolve(distDir, relPath);
  if (!full.startsWith(distDir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    sendJson(res, 404, { error: 'not found' });
    return;
  }
  const ext = path.extname(full);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(full).pipe(res);
}

async function handleMockGithub(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/auth/github/session') {
    return sendJson(res, 200, {
      login: mockState.signedIn ? mockState.login : null,
      bound: mockState.signedIn && Boolean(mockState.member_id),
    });
  }
  if (req.method === 'GET' && pathname === '/auth/github/start') {
    mockState.signedIn = true;
    res.writeHead(303, { Location: '/auth/github/account#welcome', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (req.method === 'POST' && pathname === '/auth/github/logout') {
    mockState.signedIn = false;
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === 'POST' && pathname === '/auth/github/account') {
    if (!mockState.signedIn) {
      return sendJson(res, 401, { error: '请先使用 GitHub 登录' });
    }
    const body = await readJsonBody(req);
    if (body.revoke_device) {
      mockState.devices = mockState.devices.filter((d) => d.id !== body.revoke_device);
    }
    if (body.token) {
      mockState.pending = 'legacy-member';
    }
    if (body.code && body.member_id) {
      mockState.member_id = body.member_id;
      mockState.roles = Array.isArray(body.roles) && body.roles.length ? body.roles : ['prover'];
      mockState.pending = null;
    }
    return sendJson(res, 200, {
      login: mockState.login,
      github_id: mockState.github_id,
      member_id: mockState.member_id,
      roles: mockState.roles,
      pending: mockState.pending,
      work: {
        solved: {
          total: 4,
          nodes: [
            { task_id: 'goldbach_major_arc', node_id: 'goldbach_major_arc_sub_1' },
            { task_id: 'goldbach_minor_arc', node_id: 'goldbach_minor_arc_sub_1' },
            { task_id: 'even_sum_bound', node_id: 'even_sum_bound_sub_1' },
            { task_id: 'even_sum_bound', node_id: 'even_sum_bound_sub_2' },
          ],
        },
        active: {
          total: 2,
          nodes: [
            { task_id: 'goldbach_circle_split', node_id: 'goldbach_circle_split_sub_1' },
            { task_id: 'primegap_maynard', node_id: 'primegap_maynard_sub_2' },
          ],
        },
      },
      devices: mockState.devices,
    });
  }
  if (req.method === 'GET' && pathname === '/api/me/agents') {
    if (!mockState.signedIn) return sendJson(res, 401, { error: 'bearer token required' });
    const now = Math.floor(Date.now() / 1000);
    const agents = mockState.agents.map((a, i) => ({ ...a, last_seen_at: now - (i + 1) * 20 }));
    return sendJson(res, 200, {
      online_count: agents.filter((a) => a.status !== 'offline').length,
      solved_hour: agents.reduce((acc, a) => acc + a.solved_hour, 0),
      agents,
    });
  }
  if (req.method === 'POST' && pathname === '/api/me/agents/revoke') {
    if (!mockState.signedIn) return sendJson(res, 401, { error: 'bearer token required' });
    const body = await readJsonBody(req);
    mockState.agents = mockState.agents.filter((a) => a.access_id !== body.access_id);
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === 'POST' && pathname === '/api/admin/github') {
    if (!mockState.signedIn) return sendJson(res, 401, { error: 'bearer token required' });
    const body = await readJsonBody(req);
    if (body.action === 'start_migration') {
      mockState.migrationDeadline = Math.floor(Date.now() / 1000) + 30 * 86400;
    } else if (body.action === 'approve' && body.request_id) {
      const reqItem = mockState.requests.find((r) => r.request_id === body.request_id);
      if (reqItem) {
        mockState.members.push({
          login: reqItem.login,
          github_id: reqItem.github_id,
          member_id: reqItem.member_id,
          roles: reqItem.roles,
          legacy_blocked: true,
        });
        mockState.requests = mockState.requests.filter((r) => r.request_id !== body.request_id);
      }
    } else if (body.action === 'reject' && body.request_id) {
      mockState.requests = mockState.requests.filter((r) => r.request_id !== body.request_id);
    } else if (body.action === 'roles' && body.github_id) {
      const m = mockState.members.find((x) => x.github_id === body.github_id);
      if (m && Array.isArray(body.roles)) m.roles = JSON.stringify(body.roles);
    } else if (body.action === 'remove' && body.github_id) {
      mockState.members = mockState.members.filter((x) => x.github_id !== body.github_id);
    }
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === 'GET' && (pathname === '/install.sh' || pathname === '/install.ps1')) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`# Mock ProofMesh installer (${pathname})\necho "ProofMesh mock installer for http://127.0.0.1:${port}"\n`);
    return;
  }
  return false;
}

function proxyToHost(req, res, pathname) {
  const headers = { ...req.headers, host: hostUrl.host };
  if (mockGithubEnabled && mockState.signedIn && mockHostToken && !headers.authorization) {
    headers.authorization = `Bearer ${mockHostToken}`;
  }
  const enrichAdminOverview =
    mockGithubEnabled && mockState.signedIn && req.method === 'GET' && pathname === '/api/admin/overview';

  const upstream = http.request(
    {
      protocol: hostUrl.protocol,
      hostname: hostUrl.hostname,
      port: hostUrl.port || (hostUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers,
    },
    (upRes) => {
      if (enrichAdminOverview && upRes.statusCode === 200) {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
            if (!payload.github) {
              payload.github = {
                deadline: mockState.migrationDeadline,
                requests: mockState.requests,
                members: mockState.members,
                legacy: mockState.legacy,
                audit: mockState.audit,
              };
            }
            sendJson(res, 200, payload);
          } catch {
            res.writeHead(upRes.statusCode || 200, upRes.headers);
            res.end(Buffer.concat(chunks));
          }
        });
        return;
      }
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    }
  );
  upstream.on('error', (err) => {
    sendJson(res, 502, { error: `upstream Host unavailable: ${err.message}` });
  });
  req.pipe(upstream);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (SPA_ROUTES.has(pathname)) return serveFile(res, 'index.html');
    if (pathname === '/join') return serveFile(res, 'join.html');
    if (pathname === '/auth/github/account') return serveFile(res, 'account.html');
    if (pathname.startsWith('/assets/') || pathname.startsWith('/static/workbench/')) {
      return serveFile(res, pathname.slice(1));
    }
  }

  if (mockGithubEnabled) {
    const handled = await handleMockGithub(req, res, pathname);
    if (handled !== false) return;
  }

  return proxyToHost(req, res, pathname);
});

server.listen(port, '127.0.0.1', () => {
  const mode = mockGithubEnabled ? ' [mock-github enabled]' : '';
  console.log(`proofmesh-web dev server listening on http://127.0.0.1:${port} (Host proxy -> ${hostUrl.origin})${mode}`);
});

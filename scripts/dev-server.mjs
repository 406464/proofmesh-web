#!/usr/bin/env node
/**
 * Local static server + same-origin reverse proxy for proofmesh-web.
 *
 * Usage:
 *   node scripts/dev-server.mjs [--port 4173] [--host-url http://127.0.0.1:8765]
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

const port = Number(getArg('--port', process.env.PORT || '4173'));
const hostUrl = new URL(getArg('--host-url', process.env.PROOFMESH_HOST_URL || 'http://127.0.0.1:8765'));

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

function serveFile(res, relPath) {
  const full = path.resolve(distDir, relPath);
  if (!full.startsWith(distDir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
    return;
  }
  const ext = path.extname(full);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
  });
  fs.createReadStream(full).pipe(res);
}

function proxyToHost(req, res) {
  const upstream = http.request(
    {
      protocol: hostUrl.protocol,
      hostname: hostUrl.hostname,
      port: hostUrl.port || (hostUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: hostUrl.host },
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    }
  );
  upstream.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `upstream Host unavailable: ${err.message}` }));
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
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
  return proxyToHost(req, res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`proofmesh-web dev server listening on http://127.0.0.1:${port} (Host proxy -> ${hostUrl.origin})`);
});

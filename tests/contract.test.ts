/* Deployment contract: same-origin route split and the single URL seam. */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { authAccountBypass } from '../src/api/proxy';

const root = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('GET/POST split on /auth/github/account', () => {
  it('serves the SPA for GET and proxies everything else to the Host in development', () => {
    expect(authAccountBypass({ method: 'GET', url: '/auth/github/account' })).toBe('/index.html');
    expect(authAccountBypass({ method: 'GET', url: '/auth/github/account?x=1' })).toBe('/index.html');
    expect(authAccountBypass({ method: 'POST', url: '/auth/github/account' })).toBeUndefined();
    expect(authAccountBypass({ method: 'GET', url: '/auth/github/start' })).toBeUndefined();
    expect(authAccountBypass({ method: 'GET', url: '/auth/github/callback?code=1' })).toBeUndefined();
  });

  it('keeps the same split in the nginx template', () => {
    const nginx = readFileSync(join(root, 'deploy', 'nginx.conf.example'), 'utf8');
    expect(nginx).toMatch(
      /location = \/auth\/github\/account \{\s*error_page 418 = @proofmesh_host;\s*if \(\$request_method = POST\) \{ return 418; \}\s*try_files \/index\.html =404;/,
    );
    expect(nginx).toContain('location ^~ /auth/github/ { include snippets/proofmesh-host.conf; }');
  });
});

describe('URL seam', () => {
  it('keeps every Host URL literal inside src/api/endpoints.ts', () => {
    const offenders = sourceFiles(join(root, 'src'))
      .filter((path) => !path.endsWith(join('api', 'endpoints.ts')) && !path.endsWith(join('api', 'proxy.ts')))
      .filter((path) => {
        const code = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        return /['"`]\/(api|auth|mcp|install|client)\b/.test(code);
      })
      .map((path) => relative(root, path));
    expect(offenders).toEqual([]);
  });
});

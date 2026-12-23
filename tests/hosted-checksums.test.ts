// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'hosted client ')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const build = () => execFileSync(process.execPath, ['scripts/hosted_checksums.mjs', dir], { stdio: 'pipe' });

it('hashes the final raw bytes without changing the zipapp digest or manifest', () => {
  const assets = {
    'install.ps1': '\ufeff$origin = "https://example.org"\r\n',
    'install.sh': '#!/bin/sh\necho "安装"\n',
    'client-bundle.json': '{ "schema": 1 }\n',
  };
  const pyzDigest = join(dir, 'client.pyz.sha256');
  writeFileSync(pyzDigest, 'keep\n');
  for (const [name, body] of Object.entries(assets)) writeFileSync(join(dir, name), body);
  build();
  for (const [name, body] of Object.entries(assets)) {
    const expected = createHash('sha256').update(body).digest('hex') + '\n';
    expect(readFileSync(join(dir, name + '.sha256'), 'utf8')).toBe(expected);
    expect(readFileSync(join(dir, name), 'utf8')).toBe(body);
  }
  expect(readFileSync(pyzDigest, 'utf8')).toBe('keep\n');
});

it('fails the build for missing or empty inputs', () => {
  expect(build).toThrow();
  writeFileSync(join(dir, 'install.sh'), '');
  expect(build).toThrow('Empty hosted asset install.sh');
});

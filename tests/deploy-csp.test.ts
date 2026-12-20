import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('deploy CSP', () => {
  it('allows GitHub avatar images in every HTML policy', () => {
    const config = readFileSync('deploy/nginx.conf.example', 'utf8');
    const policies = config
      .split(/\r?\n/)
      .filter((line) => line.includes('Content-Security-Policy'));

    expect(policies).toHaveLength(4);
    for (const policy of policies) {
      const images = policy.match(/\bimg-src\s+([^;"]+)/)?.[1].trim().split(/\s+/);
      expect(images).toEqual(["'self'", 'data:', 'https://github.com', 'https://avatars.githubusercontent.com']);
    }
  });

  it('documents non-root callback root and no-store examples for /team assets', () => {
    const config = readFileSync('deploy/nginx.conf.example', 'utf8');
    expect(config).not.toContain('try_files /team/index.html =404;');
    expect(config).toMatch(
      /#   location = \/auth\/github\/account \{\s*#     error_page 418 = @proofmesh_host;\s*#     if \(\$request_method = POST\) \{ return 418; \}\s*#     root \/srv\/proofmesh-web\/current;\s*#     try_files \/index\.html =404;/,
    );
    expect(config).toContain('#   location = /team/bootstrap.js {');
    expect(config).toContain('#     alias /srv/proofmesh-web/current/bootstrap.js;');
    expect(config).toContain('#   location = /team/index.html {');
    expect(config).toContain('#     alias /srv/proofmesh-web/current/index.html;');
    expect(config).not.toContain('location = /bootstrap.js { try_files /team/bootstrap.js');
  });
});

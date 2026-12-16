import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('global brand icons', () => {
  it('serves the new favicon on every page and keeps png fallbacks', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('href="/favicon.svg?v=');
    expect(html).toContain('href="/favicon-32.png?v=');
    expect(html).toContain('href="/favicon.png?v=');
    expect(html).toContain('href="/apple-touch-icon.png?v=');

    for (const file of ['favicon.svg', 'favicon-32.png', 'favicon.png', 'apple-touch-icon.png']) {
      expect(statSync(`public/${file}`).size).toBeGreaterThan(500);
    }
  });
});

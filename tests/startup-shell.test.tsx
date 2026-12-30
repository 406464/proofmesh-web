import { readFileSync } from 'node:fs';
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');

describe('first-load recovery', () => {
  it('offers a static exit before the application or any scripts run', () => {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const fallback = page.querySelector('#root main')!;
    expect(fallback.querySelector('h1')?.textContent).toMatch(/加载/);
    expect(fallback.querySelector('noscript')?.textContent).toMatch(/启用 JavaScript/);
    expect(page.querySelector('meta[http-equiv="refresh" i], script:not([src])')).toBeNull();
    expect(fallback.querySelector('script, form, [onclick]')).toBeNull();
    const links = fallback.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('%BASE_URL%');
    expect(links[0].relList.contains('noreferrer')).toBe(true);
  });

  it('removes the recovery link on the first render, before editing can start', () => {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const container = document.body.appendChild(document.importNode(page.getElementById('root')!, true));
    expect(within(container).getByRole('link', { name: /首页/ })).toBeInTheDocument();
    render(<main><textarea aria-label="草稿" /></main>, { container });
    expect(within(container).getByRole('textbox')).toBeInTheDocument();
    expect(within(container).queryByRole('link')).toBeNull();
    expect(container.querySelector('noscript')).toBeNull();
  });
});

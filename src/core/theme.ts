/* Colour theme.
 *
 * The avocado palette defaults to light. An explicit choice is persisted in the
 * `proofmesh_theme` cookie, which public/bootstrap.js reads before first paint
 * so the page never flashes the wrong palette.
 */

import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const THEME_COOKIE = 'proofmesh_theme';
const THEME_COLORS: Record<Theme, string> = { dark: '#0b0e0a', light: '#f6f3ea' };

function readTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function writeTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; SameSite=Lax`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    if (theme !== readTheme()) writeTheme(theme);
  }, [theme]);
  const toggle = useCallback(() => setTheme((current) => (current === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle };
}

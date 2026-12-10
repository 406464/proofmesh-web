/* Theme + tile-motion preferences (cookie/localStorage parity with the Engine).
 *
 * The Engine persisted the theme as the `proofmesh_theme` cookie so the server
 * could render the first paint in the right palette; the client keeps the same
 * cookie so nothing changes for returning users. Tile motion is opt-in UI state.
 */

import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const THEME_COOKIE = 'proofmesh_theme';
const TILE_MOTION_KEY = 'proofmesh_tile_motion';

function readTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function writeTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.cookie =
    theme === 'dark' ? `${THEME_COOKIE}=dark; path=/; max-age=31536000; SameSite=Lax` : `${THEME_COOKIE}=light; path=/; max-age=0; SameSite=Lax`;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#15130f' : '#fffdf8');
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    writeTheme(theme);
  }, [theme]);
  const toggle = useCallback(() => setTheme((current) => (current === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle };
}

export function useTileMotion(enabledByDefault = true): {
  enabled: boolean;
  setEnabled: (value: boolean) => void;
} {
  const [enabled, setEnabledState] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(TILE_MOTION_KEY);
      return stored === null ? enabledByDefault : stored === '1';
    } catch {
      return enabledByDefault;
    }
  });
  const setEnabled = useCallback((value: boolean) => {
    setEnabledState(value);
    try {
      localStorage.setItem(TILE_MOTION_KEY, value ? '1' : '0');
    } catch {
      /* storage may be disabled */
    }
  }, []);
  return { enabled, setEnabled };
}

/** Replays the Metro "Start screen" entrance animation (Engine playStartEntrance). */
export function playStartEntrance(board: HTMLElement | null): void {
  if (!board) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (board.hidden) return;
  board.classList.remove('start-enter');
  void board.offsetWidth;
  board.classList.add('start-enter');
  window.setTimeout(() => board.classList.remove('start-enter'), 1050);
}

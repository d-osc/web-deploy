import { createState } from '@elitjs/state';

const THEME_KEY = 'wd_theme';

export type Theme = 'dark' | 'light';

/**
 * Resolve the initial theme on module load. Order:
 *   1. Explicit user choice in localStorage ('wd_theme') — survives reloads.
 *   2. OS preference via matchMedia('(prefers-color-scheme: light)').
 *   3. Fallback 'dark' if storage/matchMedia unavailable (SSR, sandboxed).
 *
 * Note: this matches the inline FOUC script in document-shell.ts. Keep the
 * resolution order here and there identical so the first paint and the
 * post-hydrate state agree.
 */
function resolveInitialTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    return 'dark';
  } catch {
    return 'dark';
  }
}

export const themeState = {
  theme: createState<Theme>(resolveInitialTheme()),
};

/** Returns true if the user has explicitly chosen a theme (vs. following OS). */
export function hasExplicitChoice(): boolean {
  try {
    return localStorage.getItem(THEME_KEY) !== null;
  } catch {
    return false;
  }
}

/** Write the data-theme attribute on <html>. Idempotent; safe to call anytime. */
export function applyTheme(t: Theme): void {
  document.documentElement.setAttribute('data-theme', t);
}

/**
 * Persist + propagate a theme choice. Writes localStorage, updates reactive
 * state (so toggle icon re-renders), and syncs the DOM attribute. Use this
 * when the user clicks the toggle.
 */
export function setTheme(t: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    // localStorage disabled (private mode / sandbox) — still flip state + DOM.
  }
  themeState.theme.value = t;
  applyTheme(t);
}

/**
 * Flip between dark and light. Convenience wrapper for the header toggle.
 */
export function toggleTheme(): void {
  setTheme(themeState.theme.value === 'dark' ? 'light' : 'dark');
}

/**
 * Apply OS-preference change WITHOUT persisting — used by the matchMedia
 * listener in main.ts so the dashboard follows OS theme live when the user
 * hasn't explicitly chosen. Keeps localStorage empty so the "follow OS"
 * behaviour survives reloads.
 */
export function followOsTheme(t: Theme): void {
  themeState.theme.value = t;
  applyTheme(t);
}

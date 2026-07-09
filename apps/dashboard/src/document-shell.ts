import { html, head, body, title, meta, div, script, link } from '@elitjs/el';

/**
 * Synchronous inline script — runs before the body renders. Reads the user's
 * explicit choice (localStorage 'wd_theme'), else falls back to the OS
 * prefers-color-scheme, else 'dark'. Sets data-theme on <html> so the very
 * first paint is already in the right theme — no FOUC.
 *
 * Keep the resolution order here identical to resolveInitialTheme() in
 * src/state/theme.ts so first paint and post-hydrate state agree.
 *
 * String is IIFE-minified by hand to keep the inline payload tiny. No
 * dependencies, no external calls, runs synchronously.
 */
const THEME_BOOT_STR =
  "(function(){try{var s=localStorage.getItem('wd_theme');var t=s==='light'||s==='dark'?s:(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();";

export function documentShell() {
  return html(
    // Default to dark before the inline script runs — if JS is disabled or
    // the script errors, the app still renders in the dark theme rather than
    // unstyled.
    { 'data-theme': 'dark' },
    head(
      meta({ charset: 'UTF-8' }),
      meta({ name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      title('Web Deploy'),
      // FOUC prevention — must run before the stylesheet applies token
      // overrides, so place it before the <link>.
      script({ type: 'text/javascript' }, THEME_BOOT_STR),
      link({ rel: 'icon', type: 'image/svg+xml', href: './public/favicon.svg' })
    ),
    body(
      div({ id: 'app' }),
      script({ type: 'module', src: '/src/main.ts' })
    )
  );
}

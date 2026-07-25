import { div, main } from '@elitjs/el';
import { render } from '@elitjs/dom';
import { reactive } from '@elitjs/state';
import { injectStyles } from './styles/index.ts';
import { Header } from './components/Header.ts';
import { Footer } from './components/Footer.ts';
import { router, RouterView } from './router.ts';
import { authState, setCurrentUser } from './state/auth.ts';
import { themeState, applyTheme, followOsTheme, hasExplicitChoice } from './state/theme.ts';
import { api } from './api/client.ts';

injectStyles();

// Defensive DOM sync — the inline FOUC script in document-shell.ts should
// already have set data-theme on <html>, but if the resolved theme differed
// (e.g. matchMedia resolved differently between the inline script and the
// module load) we align the attribute with the reactive state here.
applyTheme(themeState.theme.value);

// Follow OS preference live — but ONLY when the user hasn't explicitly
// toggled. Once they click the toggle, setTheme() writes localStorage and
// this listener short-circuits on every subsequent change.
if (!hasExplicitChoice() && typeof window !== 'undefined' && window.matchMedia) {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener('change', (e) => {
    followOsTheme(e.matches ? 'dark' : 'light');
  });
}

// On boot, if a token survived in localStorage, eagerly fetch /api/me so the
// header can render username+avatar without waiting for the first protected
// page to mount. Failures clear the token (e.g. expired JWT) — the apiFetch
// helper in client.ts already does that, but we also null the user here.
if (authState.token.value) {
  void api
    .getMe()
    .then((me) => setCurrentUser(me))
    .catch(() => {
      // apiFetch already cleared the stale token; just make sure the user
      // state matches.
      setCurrentUser(null);
    });
}

function App() {
  return div(
    { className: 'app' },
    Header(),
    main(
      { className: 'app__main' },
      reactive(router.currentRoute, () => RouterView())
    ),
    Footer()
  );
}

render('#app', App());

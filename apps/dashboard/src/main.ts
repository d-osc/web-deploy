import { div, main } from '@elitjs/el';
import { render } from '@elitjs/dom';
import { reactive } from '@elitjs/state';
import { injectStyles } from './styles/index.ts';
import { Header } from './components/Header.ts';
import { router, RouterView } from './router.ts';
import { authState, setCurrentUser } from './state/auth.ts';
import { api } from './api/client.ts';

injectStyles();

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
    Header(),
    main(
      { className: 'app__main' },
      reactive(router.currentRoute, () => RouterView())
    )
  );
}

render('#app', App());

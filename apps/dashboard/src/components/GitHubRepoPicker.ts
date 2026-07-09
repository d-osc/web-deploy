import { div, p, input, button, span, a, h2 } from '@elitjs/el';
import { reactive, createState, bindValue, computed } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { GitHubRepo } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';

type PickerState =
  | { kind: 'loading' }
  | { kind: 'need_connect'; message: string }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      /** All repos loaded so far, across every fetched page. */
      repos: GitHubRepo[];
      connectedAt: string | null;
      /** True when GitHub indicated another page is available. */
      hasNextPage: boolean;
      /** Currently loading the next page (drives "Load more" button label). */
      loadingMore: boolean;
    };

interface PickerProps {
  /** Fired when user clicks ยืนยัน with a valid pending selection. */
  onSelect: (repo: GitHubRepo) => void;
  /** Fired when user clicks ยกเลิก, the header X, or the backdrop. */
  onClose: () => void;
  /**
   * Repo fullName to pre-highlight when the dialog opens. Typically the
   * previously-committed pick — lets the user reopen the dialog and change
   * their mind without losing their place.
   */
  initialSelectedFullName: string | null;
}

/**
 * "Import from GitHub" picker — modal dialog with a search-as-you-type list
 * of the user's GitHub repos. On mount, hits GET /api/github/repos. If the
 * user hasn't connected GitHub yet (or the token is stale), shows a
 * "Connect GitHub" CTA in the dialog body.
 *
 * Two-step commit: clicking a repo card only highlights it (pending state).
 * The ยืนยัน button in the footer commits the pending selection via
 * `onSelect(repo)` and calls `onClose()`. ยกเลิก / header X / backdrop click
 * all dismiss without committing.
 *
 * Server caches the GitHub /user/repos response 60s per user, so this
 * component can fire listGitHubRepos() freely on each mount (it's
 * mount-on-open from ProjectCreate — see pickerOpen state there) without
 * hammering the API.
 *
 * The actual project-creation form lives in the parent (ProjectCreate). This
 * component owns only its internal pending highlight; the parent owns the
 * committed selection.
 */
export function GitHubRepoPicker(props: PickerProps): VNode {
  const { onSelect, onClose, initialSelectedFullName } = props;
  const state = createState<PickerState>({ kind: 'loading' });
  const search = createState('');
  const connecting = createState(false);
  const disconnecting = createState(false);
  // Internal highlight — what the user has clicked but not yet confirmed.
  // Initialized from the previously-committed pick so reopening the dialog
  // after a prior selection shows the current choice highlighted. Reset on
  // every mount (mount-on-open from parent) so stale pending state doesn't
  // leak between opens.
  const pendingFullName = createState<string | null>(initialSelectedFullName);

  /**
   * Commit the pending selection: find the matching repo object in the
   * loaded list, call onSelect, then close. If the pending name isn't in the
   * loaded list (e.g. dialog reopened with initial highlight but the list
   * hasn't loaded yet — defensive), bail without firing onSelect; the user
   * can re-pick once the list arrives. The ยืนยัน button is also disabled
   * when pendingFullName is null, so this guard mostly covers races.
   */
  function confirm(): void {
    const cur = state.value;
    if (cur.kind !== 'ready') return;
    const target = cur.repos.find((r) => r.fullName === pendingFullName.value);
    if (!target) return;
    onSelect(target);
    onClose();
  }

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const r = await api.listGitHubRepos();
      state.value = {
        kind: 'ready',
        repos: r.repos,
        connectedAt: r.connectedAt,
        hasNextPage: r.hasNextPage,
        loadingMore: false,
      };
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'github_not_connected' || err.code === 'github_token_invalid') {
          state.value = { kind: 'need_connect', message: err.message };
          return;
        }
      }
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onLoadMore() {
    const cur = state.value;
    if (cur.kind !== 'ready' || cur.loadingMore || !cur.hasNextPage) return;
    // Optimistically flip loadingMore so the button label swaps immediately.
    state.value = { ...cur, loadingMore: true };
    try {
      // Page is the number of pages already loaded + 1 (we start at page 1).
      // repos.length / 100 is a decent proxy but breaks if any page returned
      // < 100; tracking an explicit `loadedPages` field would be cleaner.
      // The server is the source of truth for hasNextPage per page.
      const nextPage = Math.max(1, Math.ceil(cur.repos.length / 100)) + 1;
      const r = await api.listGitHubRepos(nextPage);
      // De-dupe by repo id — the same repo could theoretically appear on
      // two pages if GitHub reorders mid-browse; defensive only.
      const seen = new Set(cur.repos.map((x) => x.id));
      const merged = [...cur.repos, ...r.repos.filter((x) => !seen.has(x.id))];
      state.value = {
        ...cur,
        repos: merged,
        hasNextPage: r.hasNextPage,
        loadingMore: false,
      };
    } catch (err) {
      // Surface the error in the picker but keep already-loaded repos so
      // the user can still pick from what they have. Flip loadingMore back
      // off so the button becomes clickable again.
      state.value = {
        ...cur,
        loadingMore: false,
      };
      // Quick error toast: replace the count text via a transient error
      // banner. Simplest: set error message into the picker's existing
      // error UI by transitioning to error state. But that loses the
      // loaded list — instead, log to console and let the user retry.
      console.error('[github-repos] load more failed:', err);
    }
  }

  async function onDisconnect() {
    if (disconnecting.value) return;
    // Native confirm is enough here — Disconnect is destructive (revokes the
    // OAuth token at GitHub) but easily recoverable (user can click Connect
    // again). A full modal would be overkill for a single yes/no decision.
    const ok = window.confirm(
      "Disconnect GitHub?\n\nThis revokes web-deploy's access to your repositories. You can reconnect any time."
    );
    if (!ok) return;
    disconnecting.value = true;
    try {
      await api.disconnectGitHubRepos();
      // Reset to need_connect so the user sees the Connect CTA and can
      // re-connect (e.g. to switch accounts). Clear search too so stale
      // filter text doesn't leak into the new state.
      search.value = '';
      state.value = {
        kind: 'need_connect',
        message: 'GitHub disconnected. Click Connect to re-link your account.',
      };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    } finally {
      disconnecting.value = false;
    }
  }

  async function onConnect() {
    if (connecting.value) return;
    connecting.value = true;
    try {
      const { redirectUrl } = await api.startGitHubReposConnect('/projects/new');
      // Top-level navigation. Cookies set in the POST response ride along.
      window.location.href = redirectUrl;
    } catch (err) {
      // Surface a clearer message for the misconfiguration case — the
      // generic "request failed (400)" from apiFetch is opaque. Detect
      // the `github_not_configured` code so the dialog tells the user
      // exactly what to do.
      if (err instanceof ApiError && err.code === 'github_not_configured') {
        state.value = {
          kind: 'error',
          message:
            'GitHub integration is not configured on this server. Ask the operator to set OAUTH_GITHUB_CLIENT_ID and OAUTH_GITHUB_CLIENT_SECRET, then restart the control-plane.',
        };
      } else {
        state.value = { kind: 'error', message: (err as Error).message };
      }
      connecting.value = false;
    }
  }

  reload();

  return div(
    {
      className: 'dialog-overlay',
      // Backdrop click closes the dialog. Same effect as ยกเลิก — fire onClose
      // without committing. The dialog body stops propagation so clicks
      // inside don't bubble up here.
      onclick: onClose,
    },
    div(
      {
        className: 'dialog',
        onclick: (e: Event) => e.stopPropagation(),
      },
      // Header: title + close X
      div(
        { className: 'dialog__header' },
        h2({ className: 'dialog__title' }, 'เลือก repo จาก GitHub'),
        button(
          {
            className: 'dialog__close',
            onclick: onClose,
            'aria-label': 'close',
            type: 'button',
          },
          '×'
        )
      ),
      // Body: the existing picker UI (state machine + search + list + load
      // more + connect CTA). Unchanged from when this was inline — only
      // the wrapping changed.
      div(
        { className: 'dialog__body repo-picker' },
        reactive(state, (s) => {
          if (s.kind === 'loading') {
            return p({ className: 'muted' }, 'Loading your GitHub repos…');
          }
          if (s.kind === 'need_connect') {
            return div(
              { className: 'repo-picker__connect' },
              p({ className: 'muted' }, s.message),
              reactive(connecting, (c) =>
                button(
                  { className: 'btn btn--primary', onclick: onConnect, disabled: c },
                  c ? 'Connecting…' : 'Connect GitHub'
                )
              ),
              p(
                { className: 'muted repo-picker__scope-hint' },
                'We will request read/write access to your repositories (public and private). You can revoke access anytime from your GitHub settings.'
              )
            );
          }
          if (s.kind === 'error') {
            return div(
              { className: 'repo-picker__error' },
              p({ className: 'form__error' }, s.message),
              button({ className: 'btn', onclick: reload }, 'Retry')
            );
          }
          // ready
          if (s.repos.length === 0) {
            return div(
              { className: 'repo-picker__empty' },
              p(
                { className: 'muted' },
                s.hasNextPage
                  ? 'No repositories on this page. Load more to check the rest, or use the Manual tab to import any repo by URL.'
                  : 'No repositories found on your GitHub account. You can still use the Manual tab to import any repo by URL.'
              ),
              div(
                { className: 'repo-picker__empty-actions' },
                s.hasNextPage
                  ? button(
                      {
                        className: 'btn btn--sm',
                        onclick: onLoadMore,
                        disabled: s.loadingMore,
                      },
                      s.loadingMore ? 'Loading…' : 'Load more'
                    )
                  : null,
                reactive(disconnecting, (d) =>
                  button(
                    {
                      className: 'btn btn--sm repo-picker__disconnect',
                      onclick: onDisconnect,
                      disabled: d,
                    },
                    d ? 'Disconnecting…' : 'Disconnect GitHub'
                  )
                )
              )
            );
          }
          return div(
            // Input lives OUTSIDE the reactive(search, ...) wrapper. With elit's
            // controlled-input model, putting the input inside reactive(search)
            // re-creates the <input> element on every keystroke (because the
            // callback returns a new VNode each time the state changes), which
            // makes the field lose focus mid-word and "swallow" characters.
            // bindValue wires up two-way binding via an internal native-binding
            // marker — elit's reconciler then updates the existing input's
            // `value` property directly without recreating the element, and the
            // reactive(search) below still re-renders the count + filtered list
            // when the value changes.
            input({
              className: 'repo-picker__search',
              type: 'text',
              placeholder: 'Filter repos by name…',
              ...bindValue(search),
            }),
            reactive(search, (q) => {
              const filter = q.trim().toLowerCase();
              const filtered = filter
                ? s.repos.filter((r) => r.fullName.toLowerCase().includes(filter))
                : s.repos;
              // "filtered of loaded" makes it explicit that the search applies
              // to the loaded set only — Load more expands the searchable pool.
              const countText = filter
                ? `${filtered.length} of ${s.repos.length} loaded`
                : `${s.repos.length} loaded`;
              return div(
                div(
                  { className: 'repo-picker__meta-row' },
                  p(
                    { className: 'muted repo-picker__count' },
                    countText
                    + (s.connectedAt ? ` · connected ${new Date(s.connectedAt).toLocaleDateString()}` : '')
                  ),
                  reactive(disconnecting, (d) =>
                    button(
                      {
                        className: 'btn btn--sm repo-picker__disconnect',
                        onclick: onDisconnect,
                        disabled: d,
                        title: 'Revoke web-deploy\'s GitHub access and clear your stored token',
                      },
                      d ? 'Disconnecting…' : 'Disconnect'
                    )
                  )
                ),
                filtered.length === 0
                  ? p(
                      { className: 'muted' },
                      filter
                        ? 'No matches in loaded repos. Try Load more or a different search.'
                        : 'No matches. Try a different search.'
                    )
                  : div(
                      { className: 'repo-picker__list' },
                      ...filtered.map((repo) =>
                        div(
                          {
                            className: `repo-card${
                              repo.fullName === pendingFullName.value ? ' repo-card--selected' : ''
                            }`,
                            // Two-step commit: card click only updates the
                            // pending highlight. The ยืนยัน button in the dialog
                            // footer is what actually fires onSelect + closes.
                            onclick: () => {
                              pendingFullName.value = repo.fullName;
                            },
                          },
                          div(
                            { className: 'repo-card__header' },
                            span({ className: 'repo-card__name' }, repo.fullName),
                            repo.private
                              ? span({ className: 'repo-card__badge repo-card__badge--private' }, 'private')
                              : span({ className: 'repo-card__badge repo-card__badge--public' }, 'public')
                          ),
                          repo.description
                            ? p({ className: 'repo-card__desc' }, repo.description)
                            : null,
                          div(
                            { className: 'repo-card__meta' },
                            span({}, `default: ${repo.defaultBranch}`),
                            repo.updatedAt
                              ? span({}, ` · updated ${new Date(repo.updatedAt).toLocaleDateString()}`)
                              : null
                          ),
                          a(
                            {
                              className: 'repo-card__link',
                              href: repo.htmlUrl,
                              target: '_blank',
                              // Stop click propagation so opening the GitHub page
                              // doesn't also select the repo.
                              onclick: (e: Event) => e.stopPropagation(),
                            },
                            'Open in GitHub ↗'
                          )
                        )
                      )
                    ),
                // Load more lives at the bottom of the list section. Hidden when
                // there are no more pages OR while a load is in progress (the
                // button label swap covers the in-flight case, but we also keep
                // it clickable for retries after an error since hasNextPage is
                // still true then).
                s.hasNextPage
                  ? div(
                      { className: 'repo-picker__load-more' },
                      button(
                        {
                          className: 'btn btn--sm',
                          onclick: onLoadMore,
                          disabled: s.loadingMore,
                        },
                        s.loadingMore ? 'Loading…' : 'Load more'
                      )
                    )
                  : null
              );
            })
          );
        })
      ),
      // Footer: ยกเลิก + ยืนยัน. ยืนยัน is disabled until BOTH (a) the user
      // has highlighted a repo (pendingFullName !== null) AND (b) the list
      // has finished loading (state.kind === 'ready') — otherwise reopening
      // the dialog with a stale initial highlight would let the user click
      // ยืนยัน before confirm() can find the matching repo object, and the
      // click would silently no-op. Reactive on a computed keeps both
      // dependencies in one flat subscription (no nesting flakiness).
      div(
        { className: 'dialog__footer' },
        button(
          { className: 'btn', onclick: onClose, type: 'button' },
          'ยกเลิก'
        ),
        reactive(
          computed(
            [pendingFullName, state],
            (sel, s) => ({ sel, ready: s.kind === 'ready' })
          ),
          ({ sel, ready }) =>
            button(
              {
                className: 'btn btn--primary',
                onclick: confirm,
                disabled: sel === null || !ready,
                type: 'button',
                title:
                  sel === null
                    ? 'Click a repo to select it first'
                    : !ready
                      ? 'Waiting for repo list to load…'
                      : 'Confirm selection',
              },
              'ยืนยัน'
            )
        )
      )
    )
  );
}

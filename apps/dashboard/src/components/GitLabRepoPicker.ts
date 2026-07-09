import { div, p, input, button, span, a, h2 } from '@elitjs/el';
import { reactive, createState, bindValue, computed } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { GitLabRepo } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';

type PickerState =
  | { kind: 'loading' }
  | { kind: 'need_connect'; message: string }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      /** All projects loaded so far, across every fetched page. */
      repos: GitLabRepo[];
      connectedAt: string | null;
      /** True when GitLab indicated another page is available. */
      hasNextPage: boolean;
      /** Currently loading the next page (drives "Load more" button label). */
      loadingMore: boolean;
    };

interface PickerProps {
  /** Fired when user clicks ยืนยัน with a valid pending selection. */
  onSelect: (repo: GitLabRepo) => void;
  /** Fired when user clicks ยกเลิก, the header X, or the backdrop. */
  onClose: () => void;
  /**
   * Project fullName to pre-highlight when the dialog opens. Typically the
   * previously-committed pick — lets the user reopen the dialog and change
   * their mind without losing their place.
   */
  initialSelectedFullName: string | null;
}

/**
 * "Import from GitLab" picker — modal dialog with a search-as-you-type list
 * of the user's GitLab projects. Mirrors GitHubRepoPicker.ts structure
 * exactly; only the API client + error codes + label text differ.
 *
 * On mount, hits GET /api/gitlab/repos. If the user hasn't connected GitLab
 * yet (or the token is stale), shows a "Connect GitLab" CTA in the dialog
 * body.
 *
 * Two-step commit: clicking a project card only highlights it (pending
 * state). The ยืนยัน button in the footer commits the pending selection via
 * `onSelect(repo)` and calls `onClose()`. ยกเลิก / header X / backdrop
 * click all dismiss without committing.
 *
 * Server caches the GitLab /api/v4/projects response 60s per user, so this
 * component can fire listGitLabRepos() freely on each mount (it's
 * mount-on-open from ProjectCreate) without hammering the API.
 *
 * The actual project-creation form lives in the parent (ProjectCreate).
 * This component owns only its internal pending highlight; the parent owns
 * the committed selection.
 */
export function GitLabRepoPicker(props: PickerProps): VNode {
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
   * Commit the pending selection: find the matching project object in the
   * loaded list, call onSelect, then close. Same race-guard as the GitHub
   * picker: bail without firing onSelect if the list isn't ready yet OR the
   * pending name has vanished; the ยืนยัน button is also disabled in those
   * cases.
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
      const r = await api.listGitLabRepos();
      state.value = {
        kind: 'ready',
        repos: r.repos,
        connectedAt: r.connectedAt,
        hasNextPage: r.hasNextPage,
        loadingMore: false,
      };
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'gitlab_not_connected' || err.code === 'gitlab_token_invalid') {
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
    state.value = { ...cur, loadingMore: true };
    try {
      const nextPage = Math.max(1, Math.ceil(cur.repos.length / 100)) + 1;
      const r = await api.listGitLabRepos(nextPage);
      const seen = new Set(cur.repos.map((x) => x.id));
      const merged = [...cur.repos, ...r.repos.filter((x) => !seen.has(x.id))];
      state.value = {
        ...cur,
        repos: merged,
        hasNextPage: r.hasNextPage,
        loadingMore: false,
      };
    } catch (err) {
      state.value = {
        ...cur,
        loadingMore: false,
      };
      console.error('[gitlab-projects] load more failed:', err);
    }
  }

  async function onDisconnect() {
    if (disconnecting.value) return;
    const ok = window.confirm(
      "Disconnect GitLab?\n\nThis revokes web-deploy's access to your projects. You can reconnect any time."
    );
    if (!ok) return;
    disconnecting.value = true;
    try {
      await api.disconnectGitLabRepos();
      search.value = '';
      state.value = {
        kind: 'need_connect',
        message: 'GitLab disconnected. Click Connect to re-link your account.',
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
      const { redirectUrl } = await api.startGitLabReposConnect('/projects/new');
      // Top-level navigation. Cookies set in the POST response ride along.
      window.location.href = redirectUrl;
    } catch (err) {
      // Surface a clearer message for the misconfiguration case — the
      // generic "request failed (400)" from apiFetch is opaque and sends
      // people scratching their heads. Detect the `gitlab_not_configured`
      // code so the dialog tells the user exactly what to do.
      if (err instanceof ApiError && err.code === 'gitlab_not_configured') {
        state.value = {
          kind: 'error',
          message:
            'GitLab integration is not configured on this server. Ask the operator to set OAUTH_GITLAB_CLIENT_ID and OAUTH_GITLAB_CLIENT_SECRET, then restart the control-plane.',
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
      onclick: onClose,
    },
    div(
      {
        className: 'dialog',
        onclick: (e: Event) => e.stopPropagation(),
      },
      div(
        { className: 'dialog__header' },
        h2({ className: 'dialog__title' }, 'เลือก project จาก GitLab'),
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
      div(
        { className: 'dialog__body repo-picker' },
        reactive(state, (s) => {
          if (s.kind === 'loading') {
            return p({ className: 'muted' }, 'Loading your GitLab projects…');
          }
          if (s.kind === 'need_connect') {
            return div(
              { className: 'repo-picker__connect' },
              p({ className: 'muted' }, s.message),
              reactive(connecting, (c) =>
                button(
                  { className: 'btn btn--primary', onclick: onConnect, disabled: c },
                  c ? 'Connecting…' : 'Connect GitLab'
                )
              ),
              p(
                { className: 'muted repo-picker__scope-hint' },
                'We will request read access to your GitLab projects (public and private). You can revoke access anytime from your GitLab settings.'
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
                  ? 'No projects on this page. Load more to check the rest, or use the Manual tab to import any repo by URL.'
                  : 'No projects found on your GitLab account. You can still use the Manual tab to import any repo by URL.'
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
                    d ? 'Disconnecting…' : 'Disconnect GitLab'
                  )
                )
              )
            );
          }
          return div(
            input({
              className: 'repo-picker__search',
              type: 'text',
              placeholder: 'Filter projects by name…',
              ...bindValue(search),
            }),
            reactive(search, (q) => {
              const filter = q.trim().toLowerCase();
              const filtered = filter
                ? s.repos.filter((r) => r.fullName.toLowerCase().includes(filter))
                : s.repos;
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
                        title: 'Revoke web-deploy\'s GitLab access and clear your stored token',
                      },
                      d ? 'Disconnecting…' : 'Disconnect'
                    )
                  )
                ),
                filtered.length === 0
                  ? p(
                      { className: 'muted' },
                      filter
                        ? 'No matches in loaded projects. Try Load more or a different search.'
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
                              onclick: (e: Event) => e.stopPropagation(),
                            },
                            'Open in GitLab ↗'
                          )
                        )
                      )
                    ),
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
      // Footer: ยกเลิก + ยืนยัน with the same ready/pending gates as the
      // GitHub picker.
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
                    ? 'Click a project to select it first'
                    : !ready
                      ? 'Waiting for project list to load…'
                      : 'Confirm selection',
              },
              'ยืนยัน'
            )
        )
      )
    )
  );
}

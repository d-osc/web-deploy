import {
  div,
  h1,
  h2,
  p,
  button,
  img,
  span,
  strong,
  table,
  thead,
  tbody,
  tr,
  th,
  td,
} from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { User } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';
import { authState } from '../state/auth.ts';
import { ResourceLimitsEditor } from './settings/ResourceLimitsEditor.ts';

type UsersState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; users: User[] };

export function UsersPage() {
  const state = createState<UsersState>({ kind: 'loading' });
  const actionError = createState('');
  // ID of the user whose limits editor is open. Null/undefined = none. Only
  // one editor open at a time — clicking "Limits" on another row closes the
  // current one (same pattern as the project members role editor).
  const editingLimitsId = createState<string | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const users = await api.listUsers();
      state.value = { kind: 'ready', users };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function toggleAdmin(u: User) {
    actionError.value = '';
    try {
      await api.setUserAdmin(u.id, !u.isAdmin);
      await reload();
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  async function toggleActive(u: User) {
    actionError.value = '';
    try {
      if (u.active) {
        await api.deactivateUser(u.id);
      } else {
        await api.activateUser(u.id);
      }
      await reload();
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  reload();

  return div(
    { className: 'container' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Users'),
      p({ className: 'muted' }, 'Instance-wide user administration (admin-only).')
    ),
    reactive(actionError, (e) => (e ? [p({ className: 'form__error' }, e)] : [])),
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      if (s.users.length === 0) {
        return p({ className: 'muted' }, 'No users yet. Users are created on first OAuth login.');
      }
      return div(
        { className: 'panel' },
        table(
          { className: 'users-table' },
          thead(
            tr(
              th('User'),
              th('Provider'),
              th('Role'),
              th('Status'),
              th('Last login'),
              th('Actions')
            )
          ),
          tbody(
            ...s.users.flatMap((u) => {
              const row = tr(
                td(
                  { className: 'users-table__identity' },
                  u.avatarUrl
                    ? img({
                        src: u.avatarUrl,
                        alt: '',
                        className: 'avatar',
                        width: 24,
                        height: 24,
                      })
                    : span(),
                  div(
                    strong(u.username),
                    u.email ? span({ className: 'muted' }, ` · ${u.email}`) : span(),
                    u.displayName ? span({ className: 'muted' }, ` · ${u.displayName}`) : span()
                  )
                ),
                td(u.oauthProvider),
                td(u.isAdmin ? span({ className: 'badge badge--admin' }, 'admin') : span({ className: 'muted' }, 'user')),
                td(
                  u.active
                    ? span({ className: 'badge badge--ok' }, 'active')
                    : span({ className: 'badge badge--muted' }, 'inactive')
                ),
                td(u.lastLoginAt ? fmtDate(u.lastLoginAt) : span({ className: 'muted' }, 'never')),
                // Action buttons — guard against self-demotion / self-deactivation
                // client-side for responsiveness; server has the authoritative check.
                td(
                  { className: 'users-table__actions' },
                  reactive(authState.user, (me) => {
                    const isSelf = me?.id === u.id;
                    return reactive(editingLimitsId, (openId) => {
                      const limitsOpen = openId === u.id;
                      return div(
                        button(
                          {
                            className: 'btn btn--sm',
                            disabled: limitsOpen,
                            title: limitsOpen ? 'Limits editor already open' : '',
                            onclick: () => {
                              editingLimitsId.value = u.id;
                            },
                          },
                          'Limits'
                        ),
                        button(
                          {
                            className: 'btn btn--sm',
                            disabled: isSelf,
                            title: isSelf ? 'You cannot change your own admin role' : '',
                            onclick: () => toggleAdmin(u),
                          },
                          u.isAdmin ? 'Demote' : 'Promote'
                        ),
                        button(
                          {
                            className: 'btn btn--sm',
                            disabled: isSelf,
                            title: isSelf ? 'You cannot deactivate yourself' : '',
                            onclick: () => toggleActive(u),
                          },
                          u.active ? 'Deactivate' : 'Activate'
                        )
                      );
                    });
                  })
                )
              );
              // When the limits editor is open for this user, render an extra
              // row that spans all columns containing the editor. Closes on
              // save/cancel via the onDone callback.
              const editorRow = reactive(editingLimitsId, (openId) =>
                openId === u.id
                  ? tr(
                      td(
                        { colspan: 6, className: 'users-table__limits-cell' },
                        ResourceLimitsEditor({
                          user: u,
                          onDone: () => {
                            editingLimitsId.value = null;
                            void reload();
                          },
                        })
                      )
                    )
                  : span()
              );
              return [row, editorRow];
            })
          )
        )
      );
    })
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

import {
  div,
  h2,
  p,
  button,
  input,
  form,
  img,
  span,
  strong,
  ul,
  li,
  select,
  option,
} from '@elitjs/el';
import { createState, reactive, bindValue } from '@elitjs/state';
import type {
  ProjectMember,
  ProjectMemberRole,
} from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';
import { authState } from '../state/auth.ts';

type MemberState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; members: ProjectMember[] };

/**
 * Members panel for a project. Owner can invite by username, change roles,
 * and remove; collaborators see the list read-only. Server enforces all of
 * this — the disabled states here are just UX, not security.
 *
 * The component manages its own state so it can drop into ProjectDetail
 * without leaking membership concerns into the parent's 1200-line file.
 */
export function ProjectMembers(props: { projectId: string }) {
  const { projectId } = props;
  const state = createState<MemberState>({ kind: 'loading' });
  const inviteUsername = createState('');
  const inviteRole = createState<ProjectMemberRole>('collaborator');
  const inviteBusy = createState(false);
  const inviteMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const actionError = createState('');

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const members = await api.listMembers(projectId);
      state.value = { kind: 'ready', members };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onInvite(e: Event) {
    e.preventDefault();
    if (inviteBusy.value || !inviteUsername.value.trim()) return;
    inviteBusy.value = true;
    inviteMessage.value = null;
    try {
      const username = inviteUsername.value.trim();
      const result = await api.inviteMember(projectId, {
        username,
        role: inviteRole.value,
      });
      if (result.invitation) {
        inviteMessage.value = {
          kind: 'success',
          text: `Invitation sent to ${username}. They'll see it in Settings → Pending invitations.`,
        };
      } else if (result.member) {
        // Already-a-member short-circuit on the server; just refresh.
        inviteMessage.value = {
          kind: 'success',
          text: `${username} is already a member.`,
        };
      }
      inviteUsername.value = '';
      await reload();
    } catch (err) {
      inviteMessage.value = {
        kind: 'error',
        text: err instanceof ApiError ? err.message : String(err),
      };
    } finally {
      inviteBusy.value = false;
    }
  }

  async function onChangeRole(member: ProjectMember, newRole: ProjectMemberRole) {
    if (member.role === newRole) return;
    actionError.value = '';
    try {
      await api.updateMemberRole(projectId, member.userId, newRole);
      await reload();
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  async function onRemove(member: ProjectMember) {
    if (!confirm(`Remove ${member.username} from this project?`)) return;
    actionError.value = '';
    try {
      await api.removeMember(projectId, member.userId);
      await reload();
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  reload();

  return div(
    { className: 'detail__section' },
    div(
      { className: 'page__header page__header--compact' },
      h2({ className: 'detail__heading' }, 'Members')
    ),
    p(
      { className: 'muted' },
      'Owners can invite collaborators by username, change roles, and remove members. Invitees must already have an account (login once first).'
    ),
    reactive(actionError, (e) => (e ? [p({ className: 'form__error' }, e)] : [])),
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      if (s.members.length === 0) {
        return p({ className: 'muted' }, 'No members.');
      }
      // The current user may or may not be an owner of this project. We can't
      // tell from the members list alone — but the server enforces role gates,
      // so showing the controls to everyone is safe: non-owners get 403 on
      // mutation. To avoid the pointless click, we hide action buttons unless
      // the user is the project owner, an instance admin, or this member is
      // themselves (can't remove self; the server blocks it too).
      const me = authState.user.value;
      const canManage = (m: ProjectMember) =>
        me && (me.isAdmin || s.members.some((x) => x.userId === me.id && x.role === 'owner')) && m.userId !== me.id;

      return ul(
        { className: 'member-list' },
        ...s.members.map((m) =>
          li(
            { className: 'member-item' },
            m.avatarUrl
              ? img({
                  src: m.avatarUrl,
                  alt: '',
                  className: 'avatar avatar--sm',
                  width: 24,
                  height: 24,
                })
              : span(),
            div(
              { className: 'member-item__identity' },
              strong(m.username),
              m.displayName ? span({ className: 'muted' }, ` · ${m.displayName}`) : span(),
              reactive(authState.user, (u) =>
                u && u.id === m.userId ? span({ className: 'muted' }, ' (you)') : span()
              )
            ),
            // Role selector — disabled if user can't manage this member.
            canManage(m)
              ? select(
                  {
                    className: 'member-item__role',
                    value: m.role,
                    onchange: (e: Event) =>
                      onChangeRole(m, (e.target as HTMLSelectElement).value as ProjectMemberRole),
                  },
                  option({ value: 'owner', selected: m.role === 'owner' }, 'owner'),
                  option({ value: 'collaborator', selected: m.role === 'collaborator' }, 'collaborator'),
                  option({ value: 'viewer', selected: m.role === 'viewer' }, 'viewer')
                )
              : span({ className: 'badge' }, m.role),
            canManage(m)
              ? button(
                  {
                    className: 'btn btn--sm',
                    onclick: () => onRemove(m),
                  },
                  'Remove'
                )
              : span()
          )
        )
      );
    }),
    // Invite form — visible to anyone who can see the panel. Non-owners will
    // get a 403 from the API; that surfaces in inviteMessage.
    form(
      { onsubmit: onInvite, className: 'invite-form' },
      input({
        type: 'text',
        placeholder: 'Username to invite',
        autocomplete: 'off',
        ...bindValue(inviteUsername),
      }),
      select(
        {
          className: 'invite-form__role',
          value: inviteRole.value,
          onchange: (e: Event) =>
            (inviteRole.value = (e.target as HTMLSelectElement).value as ProjectMemberRole),
        },
        option({ value: 'collaborator', selected: true }, 'collaborator'),
        option({ value: 'owner' }, 'owner'),
        option({ value: 'viewer' }, 'viewer')
      ),
      reactive(inviteBusy, (b) =>
        button(
          { type: 'submit', disabled: b, className: 'btn btn--primary' },
          b ? 'Inviting…' : 'Invite'
        )
      ),
      reactive(inviteMessage, (msg) =>
        msg
          ? p(
              { className: msg.kind === 'error' ? 'form__error' : 'form__success' },
              msg.text
            )
          : div()
      )
    )
  );
}

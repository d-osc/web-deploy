import {
  div,
  p,
  button,
  input,
  form,
  img,
  span,
  strong,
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
import { timeAgo } from '../utils/time.ts';
import { Section } from './ProjectSection.ts';

type MemberState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; members: ProjectMember[] };

/**
 * Members panel for a project. Owner can invite by username, change roles,
 * and remove; collaborators see the list read-only. Server enforces all of
 * this — the disabled states here are just UX, not security.
 *
 * Redesign (post-Overview): members render as a responsive grid of cards
 * (`.member-grid`). Each card has avatar + identity + role + joined time +
 * (for owners) remove button. The invite form lives in its own Section
 * below the grid. All state management + handlers preserved.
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
    reactive(actionError, (e) => (e ? [p({ className: 'form__error' }, e)] : [])),
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const me = authState.user.value;
      const isOwner = !!me && s.members.some((x) => x.userId === me.id && x.role === 'owner');
      const canManage = (m: ProjectMember) =>
        !!me && (me.isAdmin || isOwner) && m.userId !== me.id;
      const count = s.members.length;
      return div(
        Section(
          {
            title: 'Members',
            subtitle: `${count} member${count === 1 ? '' : 's'}${
              isOwner ? ' · you can invite and manage roles' : ''
            }`,
          },
          count === 0
            ? p(
                { className: 'muted' },
                'No members yet.',
              )
            : div(
                { className: 'member-grid' },
                ...s.members.map((m) =>
                  MemberCard({
                    member: m,
                    canManage: canManage(m),
                    isMe: !!me && me.id === m.userId,
                    onChangeRole,
                    onRemove,
                  }),
                ),
              ),
        ),
        Section(
          {
            title: 'Invite member',
            subtitle: 'Invitees must already have an account (login once first).',
          },
          form(
            { onsubmit: onInvite, className: 'member-invite' },
            div(
              { className: 'member-invite__field' },
              span({ className: 'member-invite__label' }, 'Username'),
              input({
                type: 'text',
                className: 'form__input',
                placeholder: 'Username to invite',
                autocomplete: 'off',
                ...bindValue(inviteUsername),
              }),
            ),
            div(
              { className: 'member-invite__field', style: { flex: '0 0 160px' } },
              span({ className: 'member-invite__label' }, 'Role'),
              select(
                {
                  className: 'form__input',
                  value: inviteRole.value,
                  onchange: (e: Event) =>
                    (inviteRole.value = (e.target as HTMLSelectElement).value as ProjectMemberRole),
                },
                option({ value: 'collaborator', selected: true }, 'collaborator'),
                option({ value: 'owner' }, 'owner'),
                option({ value: 'viewer' }, 'viewer'),
              ),
            ),
            reactive(inviteBusy, (b) =>
              button(
                { type: 'submit', className: 'btn btn--primary', disabled: b },
                b ? 'Inviting…' : 'Invite',
              ),
            ),
          ),
          reactive(inviteMessage, (msg) =>
            msg
              ? p(
                  { className: msg.kind === 'error' ? 'form__error' : 'form__success' },
                  msg.text,
                )
              : null,
          ),
        ),
      );
    }),
  );
}

function MemberCard(props: {
  member: ProjectMember;
  canManage: boolean;
  isMe: boolean;
  onChangeRole: (m: ProjectMember, role: ProjectMemberRole) => void;
  onRemove: (m: ProjectMember) => void;
}) {
  const { member: m, canManage, isMe, onChangeRole, onRemove } = props;
  const initial = (m.displayName || m.username).charAt(0).toUpperCase();
  return div(
    { className: 'member-card' },
    div(
      { className: 'member-card__top' },
      m.avatarUrl
        ? img({
            src: m.avatarUrl,
            alt: '',
            className: 'member-card__avatar',
            width: 32,
            height: 32,
          })
        : div({ className: 'member-card__avatar' }, initial),
      div(
        { className: 'member-card__identity' },
        div(
          { className: 'member-card__name' },
          m.displayName || m.username,
          isMe ? span({ className: 'muted', style: { fontWeight: '400' } }, ' (you)') : null,
        ),
        div({ className: 'member-card__username' }, `@${m.username}`),
        div({ className: 'member-card__meta' }, `Joined ${timeAgo(m.createdAt)}`),
      ),
    ),
    div(
      { className: 'member-card__actions' },
      canManage
        ? select(
            {
              className: 'form__input',
              value: m.role,
              onchange: (e: Event) =>
                onChangeRole(m, (e.target as HTMLSelectElement).value as ProjectMemberRole),
              style: { flex: '1', minWidth: '120px' },
            },
            option({ value: 'owner', selected: m.role === 'owner' }, 'owner'),
            option({ value: 'collaborator', selected: m.role === 'collaborator' }, 'collaborator'),
            option({ value: 'viewer', selected: m.role === 'viewer' }, 'viewer'),
          )
        : span({ className: 'member-card__role' }, m.role),
      canManage
        ? button(
            {
              className: 'btn btn--ghost btn--sm',
              onclick: () => onRemove(m),
              title: `Remove ${m.username} from this project`,
            },
            'Remove',
          )
        : null,
    ),
  );
}

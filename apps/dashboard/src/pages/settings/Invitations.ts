import { div, p, button, ul, li, span, strong, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { Invitation } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section, SectionEmpty } from '../../components/ProjectSection.ts';

type InviteState =
  | { kind: 'loading' }
  | { kind: 'ready'; invitations: Invitation[] }
  | { kind: 'error'; message: string };

/**
 * Pending project invitations addressed to the current user (matched by
 * username, case-insensitive). Self-serve accept/decline so invitees
 * don't need an admin to intervene. Backend route is gated to read scope
 * (matches the project-list endpoint).
 */
export function SettingsInvitationsPage(): VNode {
  const invites = createState<InviteState>({ kind: 'loading' });

  async function reloadInvites() {
    invites.value = { kind: 'loading' };
    try {
      const invitations = await api.listInvitations();
      invites.value = { kind: 'ready', invitations };
    } catch (err) {
      invites.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onAcceptInvite(id: string) {
    try {
      await api.acceptInvitation(id);
      await reloadInvites();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    }
  }

  async function onDeclineInvite(id: string) {
    try {
      await api.declineInvitation(id);
      await reloadInvites();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    }
  }

  reloadInvites();

  return div(
    PageHeader({
      icon: MailIcon(18),
      title: 'Invitations',
      subtitle: 'Pending project invites addressed to you.',
    }),
    Section(
      {
        title: 'Pending',
        subtitle: 'Accept to join the project; decline to dismiss.',
      },
      reactive(invites, (s) => {
        if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
        if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
        if (s.invitations.length === 0) {
          return SectionEmpty({ text: 'No pending invitations.' });
        }
        return ul(
          { className: 'invite-list' },
          ...s.invitations.map((inv) =>
            li(
              { className: 'invite-item', key: inv.id },
              div(
                strong(`${inv.projectName}`),
                span({ className: 'muted' }, ` · invited by ${inv.inviterUsername} as ${inv.role}`)
              ),
              div(
                { className: 'invite-item__actions' },
                button(
                  {
                    className: 'btn btn--primary btn--sm',
                    onclick: () => onAcceptInvite(inv.id),
                  },
                  'Accept'
                ),
                button(
                  {
                    className: 'btn btn--sm',
                    onclick: () => onDeclineInvite(inv.id),
                  },
                  'Decline'
                )
              )
            )
          )
        );
      })
    )
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function MailIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' }),
    svgPath({ d: 'M22 6l-10 7L2 6' }),
  );
}

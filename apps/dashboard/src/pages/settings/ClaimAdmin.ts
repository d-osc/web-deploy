import { div, p, button, form, input, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import { api, ApiError } from '../../api/client.ts';
import {
  authState,
  setCurrentUser,
  setToken,
} from '../../state/auth.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

/**
 * Claim admin tab — bootstrap flow for the first admin on a fresh install.
 *
 * Backend behavior (POST /api/auth/claim-admin):
 *   - Constant-time compares the pasted claim token against
 *     config.adminClaimToken (printed once in server startup log; auto-
 *     generated unless WEB_DEPLOY_ADMIN_CLAIM_TOKEN env is set).
 *   - Idempotent-once: refuses with 409 if any admin already exists, so
 *     the claim token isn't a permanent back-door.
 *   - Promotes the caller + reassigns all ownerId=null legacy projects
 *     to them + issues a fresh JWT with isAdmin=true embedded.
 *
 * Visible to everyone; useful only for non-admins on fresh installs.
 * Existing admins see the "share the token with the first user" guidance
 * instead of the form.
 */
export function SettingsClaimAdminPage(): VNode {
  const claimToken = createState('');
  const claiming = createState(false);
  const claimMessage = createState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function onClaimAdmin(e: Event) {
    e.preventDefault();
    if (claiming.value || !claimToken.value.trim()) return;
    claiming.value = true;
    claimMessage.value = null;
    try {
      const result = await api.claimAdmin(claimToken.value.trim());
      // Server issues a fresh JWT embedding the new isAdmin=true state.
      // Store it and refresh the cached user record so the header re-renders.
      setToken(result.token);
      setCurrentUser(result.user);
      claimToken.value = '';
      claimMessage.value = {
        kind: 'ok',
        text: `Promoted to admin${result.reassignedProjects > 0 ? `; ${result.reassignedProjects} legacy project(s) reassigned to you` : ''}.`,
      };
    } catch (err) {
      claimMessage.value = {
        kind: 'error',
        text: err instanceof ApiError ? err.message : String(err),
      };
    } finally {
      claiming.value = false;
    }
  }

  return div(
    PageHeader({
      icon: ShieldIcon(18),
      title: 'Admin',
      subtitle: 'Bootstrap the first admin on a fresh install.',
    }),
    reactive(authState.user, (u) =>
      Section(
        {
          title: 'Claim admin',
          subtitle: u?.isAdmin
            ? 'You are already an admin.'
            : 'Paste the admin claim token from the server startup log.',
        },
        u?.isAdmin
          ? p(
              { className: 'muted' },
              'You are already an instance admin. Share the claim token from the server startup log with the first user only.'
            )
          : p(
              { className: 'muted' },
              'If this is a fresh install, paste the admin claim token from the server startup log to become the first admin and inherit any pre-existing projects.'
            ),
        form(
          { onsubmit: onClaimAdmin, className: 'claim-form' },
          input({
            type: 'text',
            placeholder: 'Claim token',
            autocomplete: 'off',
            ...bindValue(claimToken),
          }),
          reactive(claimMessage, (m) =>
            m
              ? p({ className: m.kind === 'ok' ? 'form__success' : 'form__error' }, m.text)
              : div()
          ),
          reactive(claiming, (c) =>
            button(
              { type: 'submit', disabled: c, className: 'btn btn--primary' },
              c ? 'Claiming…' : 'Claim admin'
            )
          )
        )
      )
    )
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function ShieldIcon(size: number): VNode {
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
    svgPath({ d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }),
  );
}

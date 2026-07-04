import { apiFetch } from '../client.js';
import { saveConfig, requireConfig } from '../config.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { CurrentUserResponse } from '@web-deploy/shared-types';

/**
 * Claim the instance admin role using the bootstrap claim token printed on
 * server startup. Requires a regular PAT-authenticated login first (the
 * claim-admin endpoint is JWT/PAT-authed — we need to know WHO is becoming
 * admin).
 *
 * Usage:
 *   web-deploy claim-admin <claim-token>
 *
 * The server may issue a fresh JWT (the existing one was issued before the
 * promotion and has the old isAdmin=false baked into the users row read).
 * We overwrite the stored token with the new one so subsequent commands see
 * the elevated role.
 */

interface ClaimAdminResponse {
  token: string;
  user: CurrentUserResponse;
  reassignedProjects: number;
}

export async function claimAdminCommand(argv: string[]): Promise<void> {
  const claimToken = argv[0];
  if (!claimToken) {
    throw new Error(
      'Usage: web-deploy claim-admin <claim-token>\n\nGet the claim token from the server startup log line:\n  "Admin claim token: <token>"'
    );
  }
  // Require existing login — the endpoint needs a user identity to promote.
  // (Just calling requireConfig forces a check; apiFetch does this too.)
  await requireConfig();

  const result = await apiFetch<ClaimAdminResponse>('/api/auth/claim-admin', {
    method: 'POST',
    body: JSON.stringify({ claimToken }),
  });

  // Server may have issued a fresh JWT reflecting the new admin state. Save
  // it so subsequent commands see the elevated role without a re-login.
  const cfg = await requireConfig();
  await saveConfig({ ...cfg, token: result.token });

  if (isJsonMode()) {
    printJson({
      user: result.user,
      reassignedProjects: result.reassignedProjects,
    });
    return;
  }

  const reassigned =
    result.reassignedProjects > 0
      ? `; ${result.reassignedProjects} legacy project(s) reassigned to ${result.user.username}`
      : '';
  console.log(`Promoted ${result.user.username} to admin${reassigned}.`);
}

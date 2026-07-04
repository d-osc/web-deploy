import { loadConfig } from '../config.js';
import { isJsonMode, printJson } from '../json-mode.js';
import { apiFetch, ApiError } from '../client.js';
import type { CurrentUserResponse } from '@web-deploy/shared-types';

/**
 * Identify the current user by calling /api/me. The legacy variant decoded
 * the JWT locally — but PATs don't carry an expiry claim (the server looks
 * up the hash on each request), so we can't show "token expires" reliably
 * anymore. We show username + role + provider instead, which is what users
 * actually want to know.
 *
 * If /api/me 401s, the stored token is stale — prompt re-login.
 */
export async function whoamiCommand(): Promise<void> {
  const cfg = await loadConfig();
  if (!cfg) {
    throw new Error('Not logged in. Run `web-deploy login <server-url> --token <pat>` first.');
  }
  let me: CurrentUserResponse;
  try {
    me = await apiFetch<CurrentUserResponse>('/api/me');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      throw new Error(
        `Stored token for ${cfg.server} is invalid or revoked. Run \`web-deploy login ${cfg.server} --token <pat>\` again.`
      );
    }
    throw err;
  }
  if (isJsonMode()) {
    printJson({
      server: cfg.server,
      userId: me.id,
      username: me.username,
      provider: me.oauthProvider,
      isAdmin: me.isAdmin,
    });
    return;
  }
  const role = me.isAdmin ? 'admin' : 'user';
  console.log(
    `${cfg.server} as ${me.username} (${role}, via ${me.oauthProvider})` +
      (me.email ? ` — ${me.email}` : '')
  );
}

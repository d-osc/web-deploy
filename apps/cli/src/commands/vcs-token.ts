import { apiFetch } from '../client.js';
import type { VcsTokenStatus } from '@web-deploy/shared-types';

export async function vcsTokenCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  const projectId = argv[1];
  if (!sub || !projectId) {
    throw new Error('Usage: web-deploy vcs-token <show|set|unset> <project-id>');
  }

  if (sub === 'show') {
    const status = await apiFetch<VcsTokenStatus>(
      `/api/projects/${projectId}/vcs-token`
    );
    const providerLabel = status.provider === 'github' ? 'GitHub' : 'GitLab';
    console.log(
      `${providerLabel} PAT: ${status.configured ? 'configured' : 'not set'}`
    );
    if (!status.configured) {
      console.log(
        `Set one with: web-deploy vcs-token set ${projectId} <token>`
      );
    }
    return;
  }

  if (sub === 'set') {
    const token = argv[2];
    if (!token) {
      throw new Error(
        `Usage: web-deploy vcs-token set ${projectId} <token>` +
          '\n(Pass the PAT as the 3rd argument, or pipe via stdin: `read -s TOKEN; web-deploy vcs-token set <id> "$TOKEN"`)'
      );
    }
    const status = await apiFetch<VcsTokenStatus>(
      `/api/projects/${projectId}/vcs-token`,
      { method: 'PUT', body: JSON.stringify({ token }) }
    );
    const providerLabel = status.provider === 'github' ? 'GitHub' : 'GitLab';
    console.log(`Saved ${providerLabel} PAT for ${projectId}.`);
    return;
  }

  if (sub === 'unset') {
    await apiFetch(`/api/projects/${projectId}/vcs-token`, { method: 'DELETE' });
    console.log(`Removed VCS token for ${projectId}.`);
    return;
  }

  throw new Error(`Unknown subcommand: ${sub} (expected show|set|unset)`);
}

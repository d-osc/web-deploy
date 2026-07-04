import { apiFetch } from '../client.js';
import type { NotificationStatus } from '@web-deploy/shared-types';

export async function notificationsCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  const projectId = argv[1];
  if (!sub || !projectId) {
    throw new Error(
      'Usage: web-deploy notifications <show|set|clear> <project-id> [slack-url] [discord-url]'
    );
  }

  if (sub === 'show') {
    const status = await apiFetch<NotificationStatus>(
      `/api/projects/${projectId}/notifications`
    );
    console.log(
      `Slack:   ${status.slackConfigured ? 'configured' : 'not set'}`
    );
    console.log(
      `Discord: ${status.discordConfigured ? 'configured' : 'not set'}`
    );
    if (!status.slackConfigured && !status.discordConfigured) {
      console.log(
        `\nSet one with: web-deploy notifications set ${projectId} <slack-url> [discord-url]`
      );
    }
    return;
  }

  if (sub === 'set') {
    const slackUrl = argv[2];
    const discordUrl = argv[3];
    if (!slackUrl && !discordUrl) {
      throw new Error(
        `Usage: web-deploy notifications set ${projectId} <slack-url> [discord-url]` +
          '\nPass at least one webhook URL.'
      );
    }
    const body: Record<string, string> = {};
    if (slackUrl) body.slackUrl = slackUrl;
    if (discordUrl) body.discordUrl = discordUrl;
    const status = await apiFetch<NotificationStatus>(
      `/api/projects/${projectId}/notifications`,
      { method: 'PUT', body: JSON.stringify(body) }
    );
    console.log(`Saved notification config for ${projectId}.`);
    console.log(
      `  Slack:   ${status.slackConfigured ? 'configured' : 'not set'}`
    );
    console.log(
      `  Discord: ${status.discordConfigured ? 'configured' : 'not set'}`
    );
    return;
  }

  if (sub === 'clear') {
    await apiFetch(`/api/projects/${projectId}/notifications`, {
      method: 'DELETE',
    });
    console.log(`Cleared notification config for ${projectId}.`);
    return;
  }

  throw new Error(`Unknown subcommand: ${sub} (expected show|set|clear)`);
}

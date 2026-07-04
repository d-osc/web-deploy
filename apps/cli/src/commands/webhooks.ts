import { apiFetch } from '../client.js';
import type { WebhookConfig } from '@web-deploy/shared-types';

export async function webhooksCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  const projectId = argv[1];
  if (!sub || !projectId) {
    throw new Error(
      'Usage: web-deploy webhooks <show|rotate> <project-id>'
    );
  }

  if (sub === 'show') {
    const cfg = await apiFetch<WebhookConfig>(
      `/api/projects/${projectId}/webhook`
    );
    const providerLabel = cfg.provider === 'github' ? 'GitHub' : 'GitLab';
    console.log(`${providerLabel} webhook for ${projectId}`);
    console.log('');
    console.log(`  URL:          ${cfg.url}`);
    console.log(`  Secret:       ${cfg.secret}`);
    console.log(`  Content type: ${cfg.contentType}`);
    console.log(`  Branch:       ${cfg.branch}`);
    console.log(`  Events:       ${cfg.events.join(', ')}`);
    console.log('');
    console.log(
      `Register in ${providerLabel}: repo → Settings → Webhooks → Add webhook.`
    );
    console.log(
      `For local dev, tunnel localhost first (e.g. \`cloudflared tunnel --url http://localhost:4000\`).`
    );
    return;
  }

  if (sub === 'rotate') {
    const r = await apiFetch<{ secret: string }>(
      `/api/projects/${projectId}/webhook/rotate-secret`,
      { method: 'POST' }
    );
    console.log(
      `New secret for ${projectId}: ${r.secret}\nUpdate your git provider now — old deliveries will fail.`
    );
    return;
  }

  throw new Error(`Unknown subcommand: ${sub} (expected show|rotate)`);
}

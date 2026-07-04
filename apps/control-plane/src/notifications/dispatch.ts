import type { NotificationEvent } from '@web-deploy/shared-types';
import { decrypt } from '../crypto/aes.ts';

interface WebhookTargets {
  slackUrl: string | null;
  discordUrl: string | null;
}

interface DispatchInput {
  projectName: string;
  event: NotificationEvent;
  /** Short headline (e.g. "Build failed"). */
  title: string;
  /** Optional URL to link the message to (the deployment URL, log viewer, etc.). */
  url?: string;
  /** Optional longer body (error message, etc.). */
  detail?: string;
}

/**
 * Fan a deploy lifecycle event out to whichever webhook targets the project has
 * configured. Both Slack and Discord accept a similar shape: a JSON body with
 * a top-level `text` (Slack) or `content` (Discord) field. Errors are logged
 * and swallowed — a notification failure must never break a deployment.
 *
 * URL strings arrive still-encrypted from the DB; we decrypt here so the
 * plaintext only exists for the duration of the HTTP request.
 */
export async function dispatchNotification(
  projectId: string,
  targets: WebhookTargets,
  input: DispatchInput
): Promise<void> {
  const body = formatMessage(input);
  const sends: Promise<void>[] = [];
  if (targets.slackUrl) {
    sends.push(sendSlack(targets.slackUrl, body));
  }
  if (targets.discordUrl) {
    sends.push(sendDiscord(targets.discordUrl, body));
  }
  if (sends.length === 0) return;
  await Promise.allSettled(sends).then((results) => {
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        const channel = i === 0 && targets.slackUrl ? 'slack' : 'discord';
        console.warn(`[notify] ${channel} dispatch failed for ${projectId}:`, r.reason);
      }
    });
  });
}

interface FormattedMessage {
  text: string;
  /** Discord `content` is the same as Slack `text` for our simple cases. */
  content: string;
  /** Slack color bar: green for success, red for failure. */
  color: string;
}

function formatMessage(input: DispatchInput): FormattedMessage {
  const emoji = input.event === 'deploy_ready' ? '✅' : '🚨';
  const color = input.event === 'deploy_ready' ? '#2eb886' : '#cc0033';
  const headline = `${emoji} ${input.title}`;
  const lines = [headline, `Project: ${input.projectName}`];
  if (input.detail) lines.push(`Detail: ${input.detail}`);
  if (input.url) lines.push(`URL: ${input.url}`);
  const text = lines.join('\n');
  return { text, content: text, color };
}

async function sendSlack(url: string, msg: FormattedMessage): Promise<void> {
  // Slack incoming webhooks accept a top-level `text`, or a richer `blocks`
  // payload. We use a single attachment so we get the colored bar.
  const payload = {
    attachments: [
      {
        color: msg.color,
        text: msg.text,
      },
    ],
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Slack webhook ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function sendDiscord(url: string, msg: FormattedMessage): Promise<void> {
  // Discord webhooks accept `{ content }`. We keep payloads simple — no embeds
  // — to avoid Discord's rate-limit heuristics around rich messages.
  const payload = { content: msg.content };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok && res.status !== 204) {
    const text = await res.text().catch(() => '');
    throw new Error(`Discord webhook ${res.status}: ${text.slice(0, 200)}`);
  }
}

/**
 * Decrypt the stored Slack/Discord URLs into a plain WebhookTargets object.
 * Returns nulls for missing entries; caller checks both before deciding to
 * skip dispatch entirely.
 */
export function decryptTargets(stored: {
  encryptedSlackUrl: string | null;
  encryptedDiscordUrl: string | null;
}): WebhookTargets {
  return {
    slackUrl: stored.encryptedSlackUrl ? decrypt(stored.encryptedSlackUrl) : null,
    discordUrl: stored.encryptedDiscordUrl
      ? decrypt(stored.encryptedDiscordUrl)
      : null,
  };
}

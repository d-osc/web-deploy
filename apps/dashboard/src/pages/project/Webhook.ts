import { div, p, button, input, span, svgSvg, svgPath, svgRect } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { WebhookConfig } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

/**
 * Display label for the git provider. For 'custom' (raw git URL via Git clone
 * tab) we infer GitHub vs GitLab from the configured events array so the
 * copy matches what the user actually sees on their git host. Falls back to
 * a generic "your git host" when we can't infer.
 */
function providerLabel(provider: string, webhook: WebhookConfig | null): string {
  if (provider === 'github') return 'GitHub';
  if (provider === 'gitlab') return 'GitLab';
  if (!webhook) return 'your git host';
  const evs = webhook.events;
  if (evs.includes('push') || evs.includes('pull_request')) return 'GitHub (inferred)';
  if (evs.includes('Push Hook') || evs.includes('Merge Request Hook')) return 'GitLab (inferred)';
  return 'your git host';
}

function isGithubCustomUrl(s: { kind: 'ready'; provider: string; webhook: WebhookConfig | null }): boolean {
  if (s.provider !== 'custom' || !s.webhook) return false;
  const evs = s.webhook.events;
  return evs.includes('push') || evs.includes('pull_request');
}

type WebhookPageState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      provider: string;
      branch: string;
      webhook: WebhookConfig | null;
      currentOrigin: string;
    };

/**
 * Webhook tab — shows the per-project push webhook URL/secret the user
 * registers with their git provider. Secret can be rotated; reveal toggle
 * masks by default (48 dots). Provider/branch come from the project record.
 *
 * Redesign: PageHeader + a Configuration section with definition-list
 * rows (Label | Value | inline actions) + a Rotate-secret action row +
 * optional Auto-provision-on-GitHub section. State shape + handlers
 * unchanged.
 */
export function WebhookPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<WebhookPageState>({ kind: 'loading' });
  const reveal = createState(false);
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const [project, webhook] = await Promise.all([
        api.getProject(projectId),
        api.getWebhookConfig(projectId).catch(() => null),
      ]);
      state.value = {
        kind: 'ready',
        provider: project.gitSource.provider,
        branch: project.gitSource.branch,
        webhook,
        currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onRotateSecret() {
    if (busy.value) return;
    if (
      !window.confirm(
        'Rotate webhook secret? You will need to update the secret in your git provider immediately.',
      )
    )
      return;
    busy.value = true;
    message.value = null;
    try {
      const newSecret = await api.rotateWebhookSecret(projectId);
      const cur = state.value;
      if (cur.kind === 'ready' && cur.webhook) {
        state.value = { ...cur, webhook: { ...cur.webhook, secret: newSecret } };
      }
      message.value = {
        kind: 'success',
        text: 'Secret rotated. Update your git provider now — old deliveries will fail until updated.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  // ─── Auto-provision on GitHub ──────────────────────────────────────────
  const provisionUrl = createState('');
  const provisioning = createState(false);
  const provisionMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function onProvision() {
    if (provisioning.value) return;
    const url = provisionUrl.value.trim();
    if (!url) {
      provisionMessage.value = {
        kind: 'error',
        text: 'Public URL is required. Use a tunnel URL (cloudflared/ngrok) in dev — localhost will not work.',
      };
      return;
    }
    if (!/^https?:\/\//.test(url)) {
      provisionMessage.value = {
        kind: 'error',
        text: 'URL must start with http:// or https://',
      };
      return;
    }
    provisioning.value = true;
    provisionMessage.value = null;
    try {
      const result = await api.provisionGitHubWebhook(projectId, url);
      provisionMessage.value = {
        kind: 'success',
        text: result.deduped
          ? `Webhook already exists on GitHub (id=${result.githubHookId}) — no changes made.`
          : `Webhook created on GitHub (id=${result.githubHookId}, events: ${result.events.join(', ')}). Push to your branch to trigger a deployment.`,
      };
    } catch (err) {
      provisionMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      provisioning.value = false;
    }
  }

  function copy(text: string) {
    void navigator.clipboard.writeText(text);
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const providerName = providerLabel(s.provider, s.webhook);
      return div(
        PageHeader({
          icon: WebhookIcon(18),
          title: 'Webhook',
          subtitle: `Auto-deploys on push to "${s.branch}".`,
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text,
              )
            : null,
        ),
        s.webhook
          ? Section(
              {
                title: 'Configuration',
                subtitle: `Register this URL + secret in your ${providerName} webhook settings.`,
              },
              ...webhookFields(s.webhook, providerName, reveal, copy),
              div(
                { className: 'webhook-field' },
                div({ className: 'webhook-field__label' }, 'Local dev'),
                div(
                  { className: 'webhook-field__value' },
                  span(
                    { className: 'webhook-field__text', style: { color: 'var(--text-muted)' } },
                    'Use a tunnel (ngrok / cloudflared) to expose localhost:4000 so git providers can deliver.',
                  ),
                ),
              ),
              // Rotate secret action — full-width row below the field list.
              div(
                { className: 'webhook-field', style: { borderBottom: 'none' } },
                div({ className: 'webhook-field__label' }, 'Secret'),
                div(
                  { className: 'webhook-field__value', style: { fontFamily: 'inherit' } },
                  reactive(busy, (b) =>
                    button(
                      {
                        className: 'btn btn--ghost btn--sm',
                        onclick: onRotateSecret,
                        disabled: b,
                      },
                      b ? 'Rotating…' : 'Rotate secret',
                    ),
                  ),
                ),
              ),
            )
          : Section(
              { title: 'Configuration' },
              p({ className: 'muted' }, 'No webhook configured.'),
            ),
        // Custom-provider security note (kept from the legacy layout).
        s.provider === 'custom'
          ? p(
              { className: 'muted', style: { fontSize: '13px', margin: '-8px 0 16px' } },
              'Note: custom-provider webhooks are accepted with or without a signature. For best security, configure your git host to sign deliveries using the secret shown above.',
            )
          : null,
        (s.provider === 'github' || isGithubCustomUrl(s))
          ? Section(
              {
                title: 'Auto-provision on GitHub',
                subtitle:
                  'Uses your dashboard GitHub connection (from "Import from GitHub") to register the webhook on the repo via the GitHub API.',
              },
              div(
                { className: 'token-card__row' },
                input({
                  type: 'url',
                  className: 'token-card__input form__input',
                  placeholder: 'https://your-tunnel.example.com',
                  ...bindValue(provisionUrl),
                }),
                reactive(provisioning, (p2) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: onProvision,
                      disabled: p2,
                    },
                    p2 ? 'Setting up…' : 'Set up on GitHub',
                  ),
                ),
              ),
              s.currentOrigin
                ? p(
                    { className: 'token-card__hint' },
                    `Hint: this dashboard was loaded from ${s.currentOrigin}. Use a publicly reachable URL (tunnel in dev, real domain in prod) — GitHub must be able to reach it.`,
                  )
                : div(),
              reactive(provisionMessage, (msg) =>
                msg
                  ? p(
                      { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                      msg.text,
                    )
                  : null,
              ),
            )
          : null,
      );
    }),
  );
}

function webhookFields(
  cfg: WebhookConfig,
  providerName: string,
  reveal: ReturnType<typeof createState<boolean>>,
  copy: (text: string) => void,
): VNode[] {
  const maskedSecret = '•'.repeat(48);
  return [
    field(
      'Payload URL',
      div(
        { className: 'webhook-field__value' },
        span({ className: 'webhook-field__text' }, cfg.url),
        div(
          { className: 'webhook-field__actions' },
          button(
            { className: 'btn btn--ghost btn--sm', onclick: () => copy(cfg.url) },
            CopyIcon(14),
            'Copy',
          ),
        ),
      ),
    ),
    field(
      'Content type',
      div(
        { className: 'webhook-field__value' },
        span({ className: 'webhook-field__text' }, cfg.contentType),
      ),
    ),
    field(
      'Secret',
      div(
        { className: 'webhook-field__value' },
        reactive(reveal, (r) => span({ className: 'webhook-field__text' }, r ? cfg.secret : maskedSecret)),
        div(
          { className: 'webhook-field__actions' },
          reactive(reveal, (r) =>
            button(
              {
                className: 'btn btn--ghost btn--sm',
                onclick: () => { reveal.value = !reveal.value; },
              },
              r ? 'Hide' : 'Reveal',
            ),
          ),
          button(
            { className: 'btn btn--ghost btn--sm', onclick: () => copy(cfg.secret) },
            CopyIcon(14),
            'Copy',
          ),
        ),
      ),
    ),
    field(
      'Events',
      div(
        { className: 'webhook-field__value', style: { fontFamily: 'inherit' } },
        div(
          { className: 'webhook-events' },
          ...cfg.events.map((e) =>
            span({ className: 'webhook-events__pill' }, e),
          ),
        ),
      ),
    ),
    field(
      'Branch filter',
      div(
        { className: 'webhook-field__value' },
        span({ className: 'webhook-field__text' }, cfg.branch),
      ),
    ),
  ];
}

function field(label: string, value: VNode): VNode {
  return div(
    { className: 'webhook-field' },
    div({ className: 'webhook-field__label' }, label),
    value,
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function WebhookIcon(size: number): VNode {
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
    svgPath({ d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }),
    svgPath({ d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }),
  );
}

function CopyIcon(size: number): VNode {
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
    svgRect({ x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
    svgPath({ d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }),
  );
}

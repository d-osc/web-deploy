import { div, h2, h3, p, button, input } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { WebhookConfig } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

/**
 * Display label for the git provider. For 'custom' (raw git URL via Git clone
 * tab) we infer GitHub vs GitLab from the configured events array so the
 * copy matches what the user actually sees on their git host. Falls back to
 * a generic "your git host" when we can't infer (e.g. self-hosted Gitea).
 */
function providerLabel(provider: string, webhook: WebhookConfig | null): string {
  if (provider === 'github') return 'GitHub';
  if (provider === 'gitlab') return 'GitLab';
  if (!webhook) return 'your git host';
  // Custom provider — sniff from events array (server's buildConfig picks
  // github-style events for github.com URLs, gitlab-style for gitlab.com).
  const evs = webhook.events;
  if (evs.includes('push') || evs.includes('pull_request')) return 'GitHub (inferred)';
  if (evs.includes('Push Hook') || evs.includes('Merge Request Hook')) return 'GitLab (inferred)';
  return 'your git host';
}

/**
 * Whether a state's project is "custom-provider with a github.com URL" — i.e.,
 * a Git-clone-tab project whose pasted URL points at GitHub. Used to decide
 * whether to show the auto-provision button (only meaningful when we can
 * resolve owner/repo and use the stored OAuth token).
 */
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
      /** Suggested public URL — origin the dashboard was loaded from. Same
       *  value the server uses to build the Payload URL on GET /webhook.
       *  Empty when window.location is unavailable (SSR pre-hydration). */
      currentOrigin: string;
    };

/**
 * Webhook tab — shows the per-project push webhook URL/secret that the user
 * must register with their git provider. Secret can be rotated; reveal toggle
 * masks by default (48 dots). Provider/branch come from the project record
 * for the descriptive sentence.
 *
 * The webhook config endpoint 404s gracefully when no webhook exists yet, so
 * we swallow that and show "No webhook configured." rather than erroring the
 * whole page.
 *
 * Lifted from ProjectDetail.ts lines 701–725 (webhook section),
 * 124–156 (rotate + copy handlers), and 802–872 (webhookCard).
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
      // Webhook config 404s when not yet provisioned — that's a valid state,
      // not an error. Treat it as "no webhook".
      const [project, webhook] = await Promise.all([
        api.getProject(projectId),
        api.getWebhookConfig(projectId).catch(() => null),
      ]);
      state.value = {
        kind: 'ready',
        provider: project.gitSource.provider,
        branch: project.gitSource.branch,
        webhook,
        // window.location.origin is the URL the dashboard was loaded from.
        // For dev-with-tunnel setups, this is the public URL GitHub should
        // call. For prod, it's the canonical domain. Either way, the user
        // can override it in the textbox before provisioning.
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
        'Rotate webhook secret? You will need to update the secret in your git provider immediately.'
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

  // ─── Auto-provision on GitHub (GitHub projects only) ──────────────────────
  // The server uses the calling user's stored OAuth token (from "Import from
  // GitHub") to call GitHub's webhook API on their behalf. Saves the
  // copy/paste dance for users who already connected GitHub to the dashboard.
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

  function webhookCard(cfg: WebhookConfig, providerLabel: string): VNode {
    const maskedSecret = '•'.repeat(48);
    return div(
      { className: 'webhook__card' },
      div(
        { className: 'webhook__field' },
        div({ className: 'webhook__label' }, 'Payload URL'),
        div(
          { className: 'webhook__value webhook__value--mono' },
          cfg.url,
          button({ className: 'btn', onclick: () => copy(cfg.url) }, 'Copy')
        )
      ),
      div(
        { className: 'webhook__field' },
        div({ className: 'webhook__label' }, 'Content type'),
        div({ className: 'webhook__value' }, cfg.contentType)
      ),
      div(
        { className: 'webhook__field' },
        div({ className: 'webhook__label' }, 'Secret'),
        div(
          { className: 'webhook__value webhook__value--mono' },
          reactive(reveal, (r) => (r ? cfg.secret : maskedSecret)),
          button(
            { className: 'btn', onclick: () => { reveal.value = !reveal.value; } },
            reactive(reveal, (r) => (r ? 'Hide' : 'Reveal'))
          ),
          button({ className: 'btn', onclick: () => copy(cfg.secret) }, 'Copy')
        )
      ),
      div(
        { className: 'webhook__field' },
        div({ className: 'webhook__label' }, 'Events'),
        div(
          { className: 'webhook__value' },
          `${providerLabel}: ${cfg.events.join(', ')} (branch filter: ${cfg.branch})`
        )
      ),
      div(
        { className: 'webhook__field' },
        div({ className: 'webhook__label' }, 'Local dev hint'),
        div(
          { className: 'webhook__value muted' },
          'Use a tunnel (ngrok/cloudflared) to expose localhost:4000 so git providers can deliver.'
        )
      ),
      div(
        { className: 'envvar__actions' },
        reactive(busy, (b) =>
          button(
            {
              className: 'btn',
              onclick: onRotateSecret,
              disabled: b,
            },
            b ? 'Rotating…' : 'Rotate secret'
          )
        )
      )
    );
  }

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Webhook')
        ),
        p(
          { className: 'muted' },
          `Auto-deploys on push to "${s.branch}". Register this URL + secret in your ${providerLabel(s.provider, s.webhook)} webhook settings.`
        ),
        s.webhook
          ? webhookCard(s.webhook, providerLabel(s.provider, s.webhook))
          : p({ className: 'muted' }, 'No webhook configured.'),
        // For 'custom' (Git clone) projects, surface the security trade-off:
        // we accept unsigned webhooks so any host works, but the user should
        // know that. Hidden for github/gitlab — they always use signatures.
        s.provider === 'custom'
          ? p(
              { className: 'muted', style: { marginTop: '12px', fontSize: '13px' } },
              'Note: custom-provider webhooks are accepted with or without a signature. For best security, configure your git host to sign deliveries (HMAC-SHA256 for GitHub-style, plain token for GitLab-style) using the secret shown above.'
            )
          : div(),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : div()
        ),
        // ─── Auto-provision section (GitHub only) ──────────────────────────
        // Visible when provider=github OR provider=custom with a github.com URL.
        // Uses the user's stored OAuth token (from "Import from GitHub") to
        // register the webhook on the repo via GitHub API. For custom-provider
        // projects we parse owner/repo out of the pasted URL server-side.
        // The textbox defaults to the dashboard's own origin (works in dev
        // only if loaded through a tunnel; in prod that's the canonical URL).
        (s.provider === 'github' || isGithubCustomUrl(s))
          ? div(
              { className: 'webhook__auto', style: { marginTop: '24px' } },
              h3({ className: 'webhook__auto-title' }, 'Set up on GitHub automatically'),
              p(
                { className: 'muted' },
                'Uses your dashboard GitHub connection (from "Import from GitHub") to register the webhook on the repo via GitHub API. Saves the copy/paste above.'
              ),
              div(
                { className: 'webhook__auto-row' },
                input({
                  type: 'url',
                  className: 'webhook__auto-input',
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
                    p2 ? 'Setting up…' : 'Set up on GitHub'
                  )
                )
              ),
              s.currentOrigin
                ? p(
                    { className: 'muted', style: { fontSize: '12px' } },
                    `Hint: this dashboard was loaded from ${s.currentOrigin}. Use a publicly reachable URL (tunnel in dev, real domain in prod) — GitHub must be able to reach it.`
                  )
                : div(),
              reactive(provisionMessage, (msg) =>
                msg
                  ? p(
                      { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                      msg.text
                    )
                  : div()
              )
            )
          : div()
      );
    })
  );
}

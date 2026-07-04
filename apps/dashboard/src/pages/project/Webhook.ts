import { div, h2, p, button } from 'elit/el';
import { reactive, createState } from 'elit/state';
import type { VNode } from 'elit';
import type { WebhookConfig } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type WebhookPageState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; provider: string; branch: string; webhook: WebhookConfig | null };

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
          `Auto-deploys on push to "${s.branch}". Register this URL + secret in your ${s.provider} webhook settings.`
        ),
        s.webhook
          ? webhookCard(s.webhook, s.provider === 'github' ? 'GitHub' : 'GitLab')
          : p({ className: 'muted' }, 'No webhook configured.'),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : div()
        )
      );
    })
  );
}

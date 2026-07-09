import { div, h2, p, button, input } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { NotificationStatus } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type NotifyState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; status: NotificationStatus };

/**
 * Notifications tab — Slack + Discord webhook URL manager. Fires a message on
 * build failure, deploy ready, and deploy failure. URLs are encrypted at
 * rest (server concern; we just show configured/not-configured here).
 *
 * Lifted from ProjectDetail.ts lines 751–773 (notifications section),
 * 392–443 (notify handlers), and 991–1043 (notificationsCard).
 */
export function NotificationsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<NotifyState>({ kind: 'loading' });
  const slackDraft = createState('');
  const discordDraft = createState('');
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const status = await api.getNotificationStatus(projectId);
      state.value = { kind: 'ready', status };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onSave() {
    if (busy.value) return;
    const slack = slackDraft.value.trim();
    const discord = discordDraft.value.trim();
    if (!slack && !discord) {
      message.value = { kind: 'error', text: 'Enter at least one webhook URL.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      const status = await api.setNotificationConfig(projectId, {
        slackUrl: slack || undefined,
        discordUrl: discord || undefined,
      });
      slackDraft.value = '';
      discordDraft.value = '';
      state.value = { kind: 'ready', status };
      message.value = {
        kind: 'success',
        text: 'Webhooks saved. Events: build failed, deploy ready, deploy failed.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onClear() {
    if (!window.confirm('Remove all configured webhook URLs?')) return;
    busy.value = true;
    message.value = null;
    try {
      await api.clearNotificationConfig(projectId);
      state.value = {
        kind: 'ready',
        status: { slackConfigured: false, discordConfigured: false },
      };
      message.value = { kind: 'success', text: 'Notifications cleared.' };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const channels: string[] = [];
      if (s.status.slackConfigured) channels.push('Slack');
      if (s.status.discordConfigured) channels.push('Discord');
      const summary =
        channels.length === 0
          ? 'No webhooks configured.'
          : `Active channels: ${channels.join(' + ')}.`;
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Notifications')
        ),
        p(
          { className: 'muted' },
          'Fire a Slack and/or Discord message on build failure, deploy ready, and deploy failure. URLs are encrypted at rest.'
        ),
        div(
          { className: 'notify' },
          div({ className: 'notify__summary' }, summary),
          reactive(busy, (b) =>
            div(
              { className: 'notify__row' },
              reactive(slackDraft, (val) =>
                input({
                  className: 'notify__input',
                  type: 'text',
                  value: val,
                  placeholder: b ? 'Saving…' : 'https://hooks.slack.com/services/…',
                  oninput: (e: Event) => {
                    slackDraft.value = (e.target as HTMLInputElement).value;
                  },
                })
              ),
              reactive(discordDraft, (val) =>
                input({
                  className: 'notify__input',
                  type: 'text',
                  value: val,
                  placeholder: b ? 'Saving…' : 'https://discord.com/api/webhooks/…',
                  oninput: (e: Event) => {
                    discordDraft.value = (e.target as HTMLInputElement).value;
                  },
                })
              ),
              button(
                {
                  className: 'btn btn--primary',
                  onclick: onSave,
                  disabled: b,
                },
                b ? 'Saving…' : 'Save webhooks'
              ),
              channels.length > 0
                ? button(
                    { className: 'btn envvar__remove', onclick: onClear, disabled: b },
                    'Clear all'
                  )
                : null
            )
          )
        ),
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

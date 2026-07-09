import { div, p, button, input, span, svgSvg, svgPath, svgRect } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { NotificationStatus } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

type NotifyState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; status: NotificationStatus };

/**
 * Notifications tab — Slack + Discord webhook URLs. Fires a message on
 * build_failed, deploy_ready, and deploy_failed. URLs are encrypted at rest
 * (server concern; we just show Configured / Not configured).
 *
 * Redesign (post-Overview design language): PageHeader at top, two channel
 * cards in a responsive grid (Slack, Discord), then a read-only Events list.
 * Each channel card has its own Save button so users don't have to retype
 * the other URL just to save one — server treats omitted URLs as "leave
 * unchanged" (api.setNotificationConfig), so per-card save is safe.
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

  async function onSaveSlack() {
    if (busy.value) return;
    const slack = slackDraft.value.trim();
    if (!slack) {
      message.value = { kind: 'error', text: 'Enter a Slack webhook URL first.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      const status = await api.setNotificationConfig(projectId, {
        slackUrl: slack,
      });
      slackDraft.value = '';
      state.value = { kind: 'ready', status };
      message.value = {
        kind: 'success',
        text: 'Slack webhook saved.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onSaveDiscord() {
    if (busy.value) return;
    const discord = discordDraft.value.trim();
    if (!discord) {
      message.value = { kind: 'error', text: 'Enter a Discord webhook URL first.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      const status = await api.setNotificationConfig(projectId, {
        discordUrl: discord,
      });
      discordDraft.value = '';
      state.value = { kind: 'ready', status };
      message.value = {
        kind: 'success',
        text: 'Discord webhook saved.',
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
      const hasChannel = channels.length > 0;
      const subtitle = hasChannel
        ? `Active channels: ${channels.join(' + ')}.`
        : 'No channels configured yet.';
      return div(
        PageHeader({
          icon: BellIcon(18),
          title: 'Notifications',
          subtitle,
          actions: hasChannel
            ? [
                button(
                  {
                    className: 'btn btn--ghost',
                    onclick: onClear,
                    disabled: busy.value,
                  },
                  'Clear all',
                ),
              ]
            : undefined,
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text,
              )
            : null,
        ),
        Section(
          {
            title: 'Channels',
            subtitle:
              'Push a message to Slack and/or Discord on key deployment events. URLs are encrypted at rest.',
          },
          div(
            { className: 'notify-grid' },
            NotifyCard({
              name: 'Slack',
              brand: SlackBrand(),
              placeholder: 'https://hooks.slack.com/services/…',
              configured: s.status.slackConfigured,
              draft: slackDraft,
              busy,
              onSave: onSaveSlack,
            }),
            NotifyCard({
              name: 'Discord',
              brand: DiscordBrand(),
              placeholder: 'https://discord.com/api/webhooks/…',
              configured: s.status.discordConfigured,
              draft: discordDraft,
              busy,
              onSave: onSaveDiscord,
            }),
          ),
        ),
        Section(
          {
            title: 'Events',
            subtitle: 'Each event fires against every configured channel.',
          },
          div(
            { className: 'notify-events' },
            EventRow('build_failed', 'A deployment finished but did not reach Ready.'),
            EventRow('deploy_ready', 'A deployment is live and reachable at its URL.'),
            EventRow('deploy_failed', 'A deployment crashed or exited non-zero.'),
          ),
        ),
      );
    }),
  );
}

function NotifyCard(props: {
  name: string;
  brand: VNode;
  placeholder: string;
  configured: boolean;
  draft: ReturnType<typeof createState<string>>;
  busy: ReturnType<typeof createState<boolean>>;
  onSave: () => void;
}): VNode {
  const { name, brand, placeholder, configured, draft, busy, onSave } = props;
  return div(
    { className: 'notify-card' },
    div(
      { className: 'notify-card__head' },
      div({ className: 'notify-card__brand' }, brand),
      span({ className: 'notify-card__name' }, name),
      configured
        ? span({ className: 'domain__status domain__status--verified' }, 'Configured')
        : span({ className: 'domain__status domain__status--pending' }, 'Not configured'),
    ),
    reactive(draft, (val) =>
      input({
        className: 'notify-card__input form__input',
        type: 'text',
        value: val,
        placeholder,
        oninput: (e: Event) => {
          draft.value = (e.target as HTMLInputElement).value;
        },
      }),
    ),
    div(
      { className: 'notify-card__actions' },
      reactive(busy, (b) =>
        button(
          {
            className: 'btn btn--primary btn--sm',
            onclick: onSave,
            disabled: b,
          },
          b ? 'Saving…' : 'Save',
        ),
      ),
    ),
  );
}

function EventRow(event: string, desc: string): VNode {
  return div(
    { className: 'notify-events__row' },
    span({ className: 'notify-events__pill' }, event),
    span({ className: 'notify-events__desc' }, desc),
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function BellIcon(size: number): VNode {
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
    svgPath({ d: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9' }),
    svgPath({ d: 'M13.73 21a2 2 0 0 1-3.46 0' }),
  );
}

// Slack brand — hash mark in a rounded square. Brand-locked colors (#4A154B
// purple + white), same convention as Google G and Vite on the projects list.
function SlackBrand(): VNode {
  return svgSvg(
    {
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
    },
    svgRect({ x: 2, y: 2, width: 20, height: 20, rx: 4, fill: '#4A154B' }),
    svgPath({
      d: 'M9 7h6M9 12h6M9 17h6',
      stroke: '#ffffff',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      fill: 'none',
    }),
  );
}

// Discord brand — stylized game-controller silhouette. Brand-locked blurple
// (#5865F2) + white; reads at 20px on either theme.
function DiscordBrand(): VNode {
  return svgSvg(
    {
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      fill: 'none',
      'aria-hidden': 'true',
    },
    svgRect({ x: 2, y: 2, width: 20, height: 20, rx: 4, fill: '#5865F2' }),
    svgPath({
      d: 'M16.5 7.5c-1-.4-2-.7-3-.8l-.2.4c2 .4 3 1 3.5 1.4-1.5-.8-3-1.2-4.8-1.2s-3.3.4-4.8 1.2c.5-.4 1.6-1 3.5-1.4l-.2-.4c-1 .1-2 .4-3 .8C5 9.5 4.5 11.5 4.5 13.5c1 1.4 2.5 2 4 2l.5-.7c-.8-.3-1.5-.7-2-1.2.2.1.4.3.6.4 1.5.8 3.2 1.2 4.9 1.2s3.4-.4 4.9-1.2c.2-.1.4-.3.6-.4-.6.5-1.3.9-2 1.2l.5.7c1.5 0 3-.6 4-2 0-2-.5-4-1.5-6z',
      fill: '#ffffff',
    }),
  );
}

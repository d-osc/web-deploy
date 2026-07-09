import { div, h2, p, button, input } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { VcsTokenStatus } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type PreviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; status: VcsTokenStatus };

/**
 * Preview Deploys tab — manages the PAT the control plane uses to push commit
 * statuses back to GitHub/GitLab when a preview deployment runs. Provider is
 * fixed per project; scope hint varies (repo vs api).
 *
 * Lifted from ProjectDetail.ts lines 726–750 (preview section),
 * 332–374 (save/clear handlers), and 874–922 (vcsTokenCard).
 */
export function PreviewDeploysPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<PreviewState>({ kind: 'loading' });
  const draft = createState('');
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const status = await api.getVcsTokenStatus(projectId);
      state.value = { kind: 'ready', status };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onSave() {
    if (busy.value) return;
    const token = draft.value.trim();
    if (!token) {
      message.value = { kind: 'error', text: 'Token cannot be empty.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      const status = await api.setVcsToken(projectId, token);
      draft.value = '';
      state.value = { kind: 'ready', status };
      message.value = {
        kind: 'success',
        text: 'Token saved. Preview deployments will report commit status.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onClear() {
    if (!window.confirm('Remove stored VCS token? Preview deployments will stop reporting commit status.')) return;
    busy.value = true;
    message.value = null;
    try {
      await api.clearVcsToken(projectId);
      const cur = state.value;
      if (cur.kind === 'ready') {
        state.value = {
          kind: 'ready',
          status: { provider: cur.status.provider, configured: false },
        };
      }
      message.value = { kind: 'success', text: 'Token removed.' };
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
      const providerLabel = s.status.provider === 'github' ? 'GitHub' : 'GitLab';
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Preview Deployments')
        ),
        p(
          { className: 'muted' },
          s.status.provider === 'github'
            ? 'Opening a PR triggers a preview deployment at pr-<num>.<host>. Commit status reports back to GitHub using a personal access token (repo scope).'
            : 'Opening a MR triggers a preview deployment at pr-<num>.<host>. Commit status reports back to GitLab using a personal access token (api scope).'
        ),
        vcsTokenCard(s.status, providerLabel),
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

  function vcsTokenCard(status: VcsTokenStatus, providerLabel: string): VNode {
    const scopeHint =
      status.provider === 'github'
        ? 'Requires a classic PAT with `repo` scope, or fine-grained with "Commit statuses: read & write" on the repo.'
        : 'Requires a PAT with `api` scope.';
    return div(
      { className: 'vcs-token' },
      div(
        { className: 'vcs-token__row' },
        div(
          { className: `vcs-token__status${status.configured ? ' vcs-token__status--ok' : ''}` },
          status.configured
            ? `✓ ${providerLabel} PAT configured`
            : `${providerLabel} PAT not set — commit-status reports are disabled.`
        ),
        status.configured
          ? button(
              { className: 'btn envvar__remove', onclick: onClear },
              'Remove token'
            )
          : null
      ),
      reactive(busy, (b) =>
        div(
          { className: 'vcs-token__row' },
          reactive(draft, (val) =>
            input({
              className: 'vcs-token__input',
              type: 'password',
              value: val,
              placeholder: b ? 'Saving…' : `Paste ${providerLabel} PAT`,
              oninput: (e: Event) => {
                draft.value = (e.target as HTMLInputElement).value;
              },
            })
          ),
          button(
            {
              className: 'btn btn--primary',
              onclick: onSave,
              disabled: b,
            },
            b ? 'Saving…' : 'Save token'
          )
        )
      ),
      p({ className: 'muted' }, scopeHint)
    );
  }
}

import { div, p, button, input, span, svgSvg, svgPath, svgCircle, svgLine } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { VcsTokenStatus } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

type PreviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; status: VcsTokenStatus };

/**
 * Preview Deploys tab — manages the PAT the control plane uses to push commit
 * statuses back to GitHub/GitLab when a preview deployment runs. Provider is
 * fixed per project; scope hint varies (repo vs api).
 *
 * Redesign: PageHeader + a read-only "How previews work" section that orients
 * the user (preview deploy flow is non-obvious) + a VCS token section.
 * Behavior unchanged — same API calls, same state shape.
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
      const scopeHint =
        s.status.provider === 'github'
          ? 'Requires a classic PAT with `repo` scope, or fine-grained with "Commit statuses: read & write" on the repo.'
          : 'Requires a PAT with `api` scope.';
      return div(
        PageHeader({
          icon: BranchIcon(18),
          title: 'Preview Deploys',
          subtitle: `Per-PR preview URLs + commit status reports back to ${providerLabel}.`,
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
            title: 'How previews work',
            subtitle: 'Every push to an open PR / MR triggers an isolated preview deployment.',
          },
          div(
            { className: 'info-list' },
            div('1. You open a PR against the project\'s tracked branch.'),
            div('2. The control plane builds a preview at pr-<num>.<host>.'),
            div('3. A commit-status comment is posted back to the PR using the PAT below.'),
            div('4. Closing the PR tears down the preview deployment.'),
          ),
        ),
        Section(
          {
            title: 'VCS token',
            subtitle: `Stored ${providerLabel} PAT used to post commit-status comments.`,
          },
          div(
            { className: 'token-card' },
            div(
              { className: 'token-card__row' },
              s.status.configured
                ? span(
                    { className: 'domain__status domain__status--verified' },
                    `${providerLabel} PAT configured`,
                  )
                : span(
                    { className: 'domain__status domain__status--pending' },
                    `${providerLabel} PAT not set`,
                  ),
            ),
            div(
              { className: 'token-card__row' },
              reactive(draft, (val) =>
                input({
                  className: 'token-card__input form__input',
                  type: 'password',
                  value: val,
                  placeholder: `Paste ${providerLabel} PAT`,
                  oninput: (e: Event) => {
                    draft.value = (e.target as HTMLInputElement).value;
                  },
                }),
              ),
              reactive(busy, (b) =>
                button(
                  {
                    className: 'btn btn--primary',
                    onclick: onSave,
                    disabled: b,
                  },
                  b ? 'Saving…' : 'Save token',
                ),
              ),
              s.status.configured
                ? button(
                    {
                      className: 'btn btn--ghost',
                      onclick: onClear,
                      disabled: busy.value,
                    },
                    'Remove token',
                  )
                : null,
            ),
            p({ className: 'token-card__hint' }, scopeHint),
          ),
        ),
      );
    }),
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function BranchIcon(size: number): VNode {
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
    svgLine({ x1: 6, y1: 3, x2: 6, y2: 15 }),
    svgCircle({ cx: 18, cy: 6, r: 3 }),
    svgCircle({ cx: 6, cy: 18, r: 3 }),
    svgPath({ d: 'M18 9a9 9 0 0 1-9 9' }),
  );
}

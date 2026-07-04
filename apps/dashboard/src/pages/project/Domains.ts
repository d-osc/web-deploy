import { div, h2, p, button, input, span } from 'elit/el';
import { reactive, createState } from 'elit/state';
import type { VNode } from 'elit';
import type { Domain } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type DomainState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; domains: Domain[] };

/**
 * Custom Domains tab — add a hostname, verify via TXT record
 * `_web-deploy.<hostname>`, then cert-manager + the configured TLS issuer
 * takes over for HTTPS. The issuer hint comes from /api/config (public) —
 * fail open if it 500s; the badge is decorative.
 *
 * Add/verify/remove all do an optimistic call then a silent reload of the
 * list so the badge transitions show up immediately.
 *
 * Lifted from ProjectDetail.ts lines 641–700 (domains section),
 * 291–330 (domain handlers), and 1046–1094 (domainCard).
 */
export function DomainsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<DomainState>({ kind: 'loading' });
  const draft = createState('');
  const busy = createState(false);
  const verifyingId = createState<string | null>(null);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const tlsIssuer = createState<string | null>(null);

  async function reload(silent = false) {
    if (!silent) state.value = { kind: 'loading' };
    try {
      const domains = await api.listDomains(projectId);
      state.value = { kind: 'ready', domains };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  // Load TLS issuer hint once (fail open — it's a decorative badge).
  if (tlsIssuer.value === null) {
    api
      .getPublicConfig()
      .then((c) => {
        tlsIssuer.value = c.tlsIssuer;
      })
      .catch(() => {});
  }

  async function onAdd() {
    if (busy.value) return;
    const hostname = draft.value.trim().toLowerCase();
    if (!hostname) return;
    busy.value = true;
    message.value = null;
    try {
      await api.createDomain(projectId, hostname);
      draft.value = '';
      await reload(true);
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onVerify(domainId: string) {
    if (verifyingId.value) return;
    verifyingId.value = domainId;
    message.value = null;
    try {
      await api.verifyDomain(projectId, domainId);
      await reload(true);
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      verifyingId.value = null;
    }
  }

  async function onRemove(domainId: string, hostname: string) {
    if (!window.confirm(`Remove ${hostname}?`)) return;
    try {
      await api.deleteDomain(projectId, domainId);
      await reload(true);
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Custom Domains'),
          reactive(tlsIssuer, (issuer) =>
            issuer
              ? span({ className: 'domain__issuer-hint' }, `TLS: ${issuer}`)
              : div()
          )
        ),
        p(
          { className: 'muted' },
          'Add a TXT record _web-deploy.<hostname> with the verification token, then click Verify.'
        ),
        s.domains.length === 0
          ? div()
          : div(
              { className: 'domain__list' },
              ...s.domains.map((d) =>
                domainCard(
                  d,
                  verifyingId.value === d.id,
                  () => onVerify(d.id),
                  () => onRemove(d.id, d.hostname)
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
        ),
        reactive(busy, (b) =>
          div(
            { className: 'domain__add' },
            reactive(draft, (val) =>
              input({
                className: 'domain__input--flex',
                type: 'text',
                value: val,
                placeholder: 'app.example.com',
                oninput: (e: Event) => {
                  draft.value = (e.target as HTMLInputElement).value;
                },
              })
            ),
            button(
              {
                className: 'btn btn--primary',
                onclick: onAdd,
                disabled: b,
              },
              b ? 'Adding…' : 'Add domain'
            )
          )
        )
      );
    })
  );
}

function domainCard(
  d: Domain,
  verifying: boolean,
  onVerify: () => void,
  onRemove: () => void
): VNode {
  return div(
    { className: 'domain__row' },
    div(
      { className: 'domain__header' },
      div({ className: 'domain__hostname' }, d.hostname),
      div(
        { className: 'domain__badges' },
        div({ className: `domain__status domain__status--${d.status}` }, d.status),
        div(
          { className: `domain__status domain__status--${d.sslStatus}` },
          `TLS ${d.sslStatus}`
        ),
        d.status === 'pending'
          ? button(
              { className: 'btn', onclick: onVerify, disabled: verifying },
              verifying ? 'Verifying…' : 'Verify'
            )
          : d.status === 'failed'
            ? button(
                { className: 'btn', onclick: onVerify, disabled: verifying },
                verifying ? 'Verifying…' : 'Retry'
              )
            : null,
        button({ className: 'btn envvar__remove', onclick: onRemove }, 'Remove')
      )
    ),
    d.status !== 'verified'
      ? div(
          { className: 'domain__verify-hint' },
          `Add TXT _web-deploy.${d.hostname} = ${d.verificationToken}`
        )
      : null,
    d.errorMessage ? div({ className: 'domain__error' }, d.errorMessage) : null
  );
}

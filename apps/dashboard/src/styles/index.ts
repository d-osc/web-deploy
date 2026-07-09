import { CreateStyle } from '@elitjs/style';

export function injectStyles() {
  const css = new CreateStyle();
  css.addTag('body', {
    margin: 0,
    fontFamily: 'system-ui, -apple-system, sans-serif',
    color: '#1a1a1a',
    background: '#fafafa',
  });
  css.addTag('a', { color: '#0066cc', textDecoration: 'none' });
  css.addTag('a:hover', { textDecoration: 'underline' });
  css.addTag('button', { fontFamily: 'inherit', cursor: 'pointer' });
  css.addTag('input, select', { fontFamily: 'inherit', fontSize: '14px' });

  css.addClass('header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px 24px',
    borderBottom: '1px solid #e5e5e5',
    background: '#fff',
  });
  css.addClass('header__brand', { fontSize: '18px', fontWeight: 600, margin: 0 });
  css.addClass('header__nav', { display: 'flex', gap: '16px', alignItems: 'center' });
  css.addClass('header__signout', {
    background: 'none',
    border: '1px solid #e5e5e5',
    padding: '6px 12px',
    borderRadius: '6px',
    fontSize: '13px',
    color: '#666',
  });

  css.addClass('home', { padding: '48px 24px', maxWidth: '720px', margin: '0 auto' });
  css.addClass('home__title', { fontSize: '32px', margin: '0 0 8px' });
  css.addClass('home__subtitle', { fontSize: '16px', color: '#666', margin: '0 0 24px' });
  css.addClass('home__status', {
    padding: '16px',
    background: '#fff',
    borderRadius: '8px',
    border: '1px solid #e5e5e5',
  });
  css.addClass('home__cta', { marginTop: '24px' });

  css.addClass('container', { padding: '32px 24px', maxWidth: '960px', margin: '0 auto' });
  css.addClass('container--narrow', { maxWidth: '560px' });
  css.addClass('page__header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '24px',
  });
  css.addClass('page__title', { fontSize: '24px', margin: 0 });

  css.addClass('btn', {
    padding: '8px 16px',
    borderRadius: '6px',
    border: '1px solid #d5d5d5',
    background: '#fff',
    fontSize: '14px',
    color: '#1a1a1a',
  });
  css.addPseudoClass('hover', { background: '#f0f0f0' }, '.btn');
  css.addClass('btn--primary', {
    background: '#0066cc',
    borderColor: '#0066cc',
    color: '#fff',
  });
  css.addPseudoClass('hover', { background: '#0055aa' }, '.btn--primary');
  css.addPseudoClass('disabled', { opacity: 0.6, cursor: 'not-allowed' }, '.btn');

  css.addClass('muted', { color: '#666', fontSize: '14px' });

  css.addClass('form', { display: 'flex', flexDirection: 'column', gap: '16px' });
  css.addClass('form__field', { display: 'flex', flexDirection: 'column', gap: '6px' });
  css.addClass('form__field label', { fontSize: '13px', fontWeight: 500, color: '#444' });
  css.addTag('label', { fontSize: '13px', fontWeight: 500, color: '#444' });
  css.addTag('input, select', {
    padding: '8px 12px',
    border: '1px solid #d5d5d5',
    borderRadius: '6px',
    background: '#fff',
  });
  css.addClass('form__error', {
    color: '#cc0033',
    fontSize: '13px',
    background: '#fff0f3',
    padding: '8px 12px',
    borderRadius: '6px',
    margin: 0,
  });

  css.addClass('auth', {
    minHeight: 'calc(100vh - 100px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
  });
  css.addClass('auth__card', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '12px',
    padding: '32px',
    width: '100%',
    maxWidth: '360px',
  });
  css.addClass('auth__title', { fontSize: '22px', margin: '0 0 4px', textAlign: 'center' });
  css.addClass('auth__subtitle', {
    fontSize: '13px',
    color: '#666',
    margin: '0 0 20px',
    textAlign: 'center',
  });
  css.addClass('auth__form', { display: 'flex', flexDirection: 'column', gap: '12px' });
  css.addClass('auth__form input', { padding: '10px 12px' });

  css.addClass('project-list', { display: 'flex', flexDirection: 'column', gap: '12px' });
  css.addClass('project-card', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '8px',
    padding: '16px',
    cursor: 'pointer',
  });
  css.addPseudoClass('hover', { borderColor: '#0066cc' }, '.project-card');
  css.addClass('project-card__name', { fontSize: '15px', fontWeight: 600, marginBottom: '4px' });
  css.addClass('project-card__meta', { fontSize: '13px', color: '#666' });

  css.addClass('detail', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '8px',
    padding: '20px',
    marginBottom: '24px',
  });
  css.addClass('detail__row', {
    display: 'flex',
    padding: '8px 0',
    borderBottom: '1px solid #f0f0f0',
    fontSize: '14px',
  });
  css.addClass('detail__label', { width: '120px', color: '#666', flexShrink: 0 });
  css.addClass('detail__value', { color: '#1a1a1a', wordBreak: 'break-all' });
  css.addClass('detail__section', { marginTop: '24px' });
  css.addClass('detail__heading', { fontSize: '16px', margin: '0 0 8px' });

  css.addClass('page__header--compact', { marginBottom: '12px' });
  css.addPseudoClass('hover', { background: '#f0f0f0' }, '.page__header--compact .btn');

  css.addClass('envvars', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('envvar__row', {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
  });
  css.addClass('envvar__row--build', {
    background: '#fffaf0',
    border: '1px solid #ffd97a',
    borderRadius: '6px',
    padding: '4px',
  });
  css.addClass('envvar__scope-toggle', {
    display: 'inline-flex',
    border: '1px solid #d5d5d5',
    borderRadius: '6px',
    overflow: 'hidden',
  });
  css.addClass('envvar__scope', {
    padding: '4px 10px',
    fontSize: '12px',
    background: '#fff',
    border: 'none',
    cursor: 'pointer',
    color: '#555',
  });
  css.addClass('envvar__scope--active', {
    background: '#0066cc',
    color: '#fff',
    fontWeight: 500,
  });
  css.addClass('envvar__input', {
    padding: '6px 10px',
    border: '1px solid #d5d5d5',
    borderRadius: '6px',
    fontSize: '13px',
    background: '#fff',
  });
  css.addClass('envvar__key', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    width: '180px',
    flexShrink: 0,
  });
  css.addClass('envvar__value', { flex: 1, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' });
  css.addClass('envvar__remove', { color: '#cc0033', borderColor: '#e5b8c3' });
  css.addPseudoClass('hover', { background: '#fff0f3', borderColor: '#cc0033' }, '.envvar__remove');
  css.addClass('envvar__actions', { marginTop: '12px' });
  css.addClass('envvar__success', {
    color: '#155724',
    fontSize: '13px',
    background: '#d4edda',
    padding: '8px 12px',
    borderRadius: '6px',
    margin: '8px 0 0',
  });

  // Scripts tab — reuses .envvar__row / .envvar__input / .envvar__key for the
  // editable row layout, so only the radio columns + header + skip-row need
  // their own classes.
  css.addClass('scripts__header', {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
    padding: '0 0 4px',
    fontSize: '12px',
    color: '#666',
    fontWeight: 500,
    borderBottom: '1px solid #e5e5e5',
    marginBottom: '4px',
  });
  css.addClass('scripts__col', { flexShrink: 0 });
  css.addClass('scripts__col--radio', { width: '52px', textAlign: 'center' });
  css.addClass('scripts__col--name', { width: '180px' });
  css.addClass('scripts__col--value', { flex: 1 });
  css.addClass('scripts__col--action', { width: '80px' });
  css.addClass('scripts__radio-cell', {
    width: '52px',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  });
  css.addClass('scripts__radio', { cursor: 'pointer' });
  css.addClass('scripts__name-input', { width: '180px' });
  css.addClass('scripts__skip-row', {
    marginTop: '4px',
    paddingTop: '8px',
    borderTop: '1px dashed #e5e5e5',
  });
  css.addClass('scripts__skip-label', {
    fontSize: '13px',
    color: '#666',
    fontStyle: 'italic',
  });

  // Read-only preview of detected scripts shown on the New project → Upload
  // zip form. Reuses the envvar/scripts row styling conceptually but is its
  // own family because the rows are non-interactive and a touch denser.
  css.addClass('scripts-preview', {
    border: '1px solid #e5e7eb',
    borderRadius: '6px',
    background: '#fafafa',
    padding: '6px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    maxHeight: '220px',
    overflowY: 'auto',
  });
  css.addClass('scripts-preview__row', {
    display: 'grid',
    gridTemplateColumns: '160px 1fr',
    gap: '8px',
    padding: '4px 6px',
    fontSize: '13px',
    borderBottom: '1px solid #eee',
  });
  css.addClass('scripts-preview__row:last-child', {
    borderBottom: 'none',
  });
  css.addClass('scripts-preview__name', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#0066cc',
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('scripts-preview__value', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#444',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });

  // Inline role picker on the upload form's detected-scripts preview. Adds
  // three radio columns (Install / Build / Start) before the name column.
  // Switches the row from grid (name+value) to flex so the radio cells sit
  // in front. Reuses scripts-preview__name/__value for the right half.
  css.addClass('scripts-preview--editable .scripts-preview__row', {
    display: 'flex',
    gap: '4px',
    alignItems: 'center',
    padding: '4px 6px',
    fontSize: '13px',
    borderBottom: '1px solid #eee',
  });
  css.addClass('scripts-preview__field-header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  });
  css.addClass('scripts-preview__header', {
    display: 'flex',
    gap: '4px',
    alignItems: 'center',
    padding: '0 6px 4px',
    fontSize: '11px',
    color: '#666',
    fontWeight: 500,
    borderBottom: '1px solid #e5e5e5',
    marginBottom: '2px',
  });
  css.addClass('scripts-preview__col', { flexShrink: 0 });
  css.addClass('scripts-preview__col--radio', { width: '46px', textAlign: 'center' });
  css.addClass('scripts-preview__col--name', { width: '140px' });
  css.addClass('scripts-preview__col--value', { flex: 1 });
  css.addClass('scripts-preview__col--action', { width: '80px' });
  css.addClass('scripts-preview__radio-cell', {
    width: '46px',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  });
  css.addClass('scripts-preview__name-input', {
    width: '140px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  });
  css.addClass('scripts-preview__skip-row', {
    marginTop: '2px',
    paddingTop: '6px',
    borderTop: '1px dashed #e5e5e5',
    borderBottom: 'none',
  });
  css.addClass('scripts-preview__skip-label', {
    fontSize: '12px',
    color: '#666',
    fontStyle: 'italic',
  });
  // Small-button variant used in form headers (e.g. "Add script" beside the
  // Scripts label). Tighter padding so it sits on the same baseline as the
  // label without visually dominating the row.
  css.addClass('btn--small', {
    padding: '4px 10px',
    fontSize: '12px',
  });

  css.addClass('webhook__card', {
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    padding: '12px',
    marginTop: '8px',
    background: '#fafafa',
  });
  css.addClass('webhook__field', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 0',
    flexWrap: 'wrap',
  });
  css.addClass('webhook__label', {
    width: '120px',
    color: '#6b7280',
    fontSize: '13px',
    flexShrink: 0,
  });
  css.addClass('webhook__value', {
    flex: 1,
    minWidth: '200px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('webhook__value--mono', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '13px',
    wordBreak: 'break-all',
  });

  css.addClass('domain__list', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('domain__issuer-hint', {
    fontSize: '11px',
    color: '#666',
    fontFamily: 'ui-monospace, monospace',
    background: '#f5f5f5',
    padding: '2px 8px',
    borderRadius: '4px',
    border: '1px solid #e5e5e5',
  });
  css.addClass('domain__row', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  });
  css.addClass('domain__header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  });
  css.addClass('domain__hostname', { fontWeight: 600, fontFamily: 'ui-monospace, monospace', fontSize: '13px' });
  css.addClass('domain__badges', { display: 'flex', gap: '6px', alignItems: 'center' });
  css.addClass('domain__add', { display: 'flex', gap: '8px', marginTop: '8px' });
  css.addClass('domain__input--flex', { flex: 1 });
  css.addClass('domain__verify-hint', {
    background: '#f5f5f5',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    padding: '8px 10px',
    fontSize: '12px',
    fontFamily: 'ui-monospace, monospace',
    color: '#555',
    wordBreak: 'break-all',
  });
  css.addClass('domain__error', { color: '#cc0033', fontSize: '12px' });
  css.addClass('domain__status', { fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' });
  css.addClass('domain__status--pending', { background: '#fff3cd', color: '#856404' });
  css.addClass('domain__status--verified', { background: '#d4edda', color: '#155724' });
  css.addClass('domain__status--failed', { background: '#f8d7da', color: '#721c24' });
  css.addClass('domain__status--ready', { background: '#d1ecf1', color: '#0c5460' });

  // Custom-domain list on the project Settings page (the `domain-list` family,
  // hyphenated — distinct from the older `domain__` underscore family above
  // which was for the project Overview preview). Each row is a flex line:
  // colored status dot + hostname + status badge + action buttons. The dot
  // repeats the badge status in a scannable way so users can see at a glance
  // which domains are live without reading the badge text.
  css.addClass('domain-list', {
    listStyle: 'none',
    padding: 0,
    margin: '12px 0 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('domain-list__item', {
    padding: '10px 12px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    background: '#fff',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('domain-list__row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  // Colored status dot before the hostname. Default gray is overridden by
  // the --active / --pending / --failed modifiers; the gray fallback covers
  // any future status value added before its modifier class exists.
  css.addClass('domain-list__dot', {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: '#999',
    flexShrink: 0,
  });
  css.addClass('domain-list__dot--active', { background: '#22c55e' });
  css.addClass('domain-list__dot--pending', { background: '#f59e0b' });
  css.addClass('domain-list__dot--failed', { background: '#ef4444' });
  css.addClass('domain-list__hostname', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '13px',
    fontWeight: 600,
  });
  css.addClass('domain-list__actions', {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
    marginLeft: 'auto',
  });
  css.addClass('domain-list__hint', { fontSize: '12px' });

  // Status badge tints for the custom-domain list. Mirrors the domain__status
  // palette above so the dot, the badge, and the inline illustrations in the
  // instructions text below the form all speak the same color language:
  // green=active, amber=pending, red=failed.
  css.addClass('badge--success', { background: '#d4edda', color: '#155724' });
  css.addClass('badge--pending', { background: '#fff3cd', color: '#856404' });
  css.addClass('badge--error', { background: '#f8d7da', color: '#721c24' });

  // Inline diagnostic panel for custom domains (M7.6.1). Renders below the
  // row when the user clicks "Diagnose". Layout: colored headline + a
  // three-row checklist (DNS / Tunnel rule / Connector) + meta line.
  css.addClass('diagnosis', {
    marginTop: '8px',
    padding: '10px 12px',
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '6px',
    fontSize: '12px',
  });
  css.addClass('diagnosis--error', {
    background: '#fef2f2',
    borderColor: '#fecaca',
    color: '#991b1b',
  });
  css.addClass('diagnosis__headline', {
    margin: '0 0 8px 0',
    fontWeight: 600,
    color: '#0f172a',
  });
  css.addClass('diagnosis__checks', {
    listStyle: 'none',
    padding: '0',
    margin: '0 0 8px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('check', {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '8px',
    padding: '2px 0',
  });
  css.addClass('check--ok', { color: '#155724' });
  css.addClass('check--bad', { color: '#991b1b' });
  css.addClass('check__icon', {
    display: 'inline-block',
    width: '16px',
    textAlign: 'center',
    fontWeight: 700,
    flexShrink: 0,
  });
  css.addClass('check__label', { flex: 1, wordBreak: 'break-word' });
  css.addClass('diagnosis__meta', {
    margin: '0',
    fontSize: '11px',
    color: '#64748b',
    wordBreak: 'break-all',
  });
  css.addClass('diagnosis__meta code', {
    background: '#e2e8f0',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
  });

  // Active HTTP probe panel for custom domains (M7.6.2). Renders when the
  // user clicks "Probe" — shows two HTTP status codes (internal bypass-CF +
  // external full-CF-path) and a combined verdict pointing at the failing
  // layer. Tone drives border/background color so the user can scan at a
  // glance: green=both-ok, amber=CF-cache/edge issue, red=app or tunnel
  // failure.
  css.addClass('probe', {
    marginTop: '8px',
    padding: '10px 12px',
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '6px',
    fontSize: '12px',
  });
  css.addClass('probe--ok', {
    background: '#ecfdf5',
    borderColor: '#a7f3d0',
  });
  css.addClass('probe--warn', {
    background: '#fffbeb',
    borderColor: '#fde68a',
  });
  css.addClass('probe--bad', {
    background: '#fef2f2',
    borderColor: '#fecaca',
  });
  css.addClass('probe--error', {
    background: '#fef2f2',
    borderColor: '#fecaca',
    color: '#991b1b',
  });
  css.addClass('probe__headline', {
    margin: '0 0 8px 0',
    fontWeight: 600,
    color: '#0f172a',
    lineHeight: 1.4,
  });
  css.addClass('probe__checks', {
    listStyle: 'none',
    padding: '0',
    margin: '0 0 8px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('probe__check', {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '6px',
    padding: '2px 0',
    flexWrap: 'wrap',
  });
  css.addClass('probe__check code', {
    background: '#e2e8f0',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
    wordBreak: 'break-all',
  });
  css.addClass('probe__meta', {
    margin: '0',
    fontSize: '11px',
    color: '#64748b',
  });
  css.addClass('probe__meta code', {
    background: '#e2e8f0',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
  });

  css.addClass('deployment-list', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('deployment-card', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    padding: '12px',
  });
  css.addClass('deployment-card__row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '4px',
  });
  css.addClass('deployment-card__meta', { fontSize: '12px', color: '#666' });
  css.addClass('deployment-card__image', {
    fontFamily: 'ui-monospace, monospace',
    fontSize: '12px',
    color: '#444',
    wordBreak: 'break-all',
  });
  css.addClass('deployment-card__commit', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginTop: '6px',
    fontSize: '12px',
    flexWrap: 'wrap',
  });
  css.addClass('deployment-card__sha', {
    fontFamily: 'ui-monospace, monospace',
    background: '#f3f4f6',
    border: '1px solid #e5e7eb',
    borderRadius: '3px',
    padding: '1px 6px',
    color: '#374151',
  });
  css.addClass('deployment-card__commit-msg', {
    color: '#374151',
    flex: '1 1 auto',
    minWidth: '0',
  });
  css.addClass('deployment-card__commit-author', {
    fontSize: '11px',
    color: '#6b7280',
  });
  css.addClass('deployment-card__url', {
    display: 'inline-block',
    marginTop: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    background: '#eef5ff',
    border: '1px solid #cfe8ff',
    borderRadius: '4px',
    color: '#084298',
    textDecoration: 'none',
  });
  css.addPseudoClass('hover', { background: '#d9eaff' }, '.deployment-card__url');
  css.addClass('deployment-card__error', {
    marginTop: '6px',
    fontSize: '12px',
    color: '#cc0033',
    background: '#fff0f3',
    padding: '6px 8px',
    borderRadius: '4px',
  });

  css.addClass('status', {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '12px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('logs', {
    display: 'flex',
    flexDirection: 'column',
    height: 'calc(100vh - 160px)',
    minHeight: '400px',
  });
  css.addClass('logs__header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '12px',
    flexShrink: 0,
  });
  css.addClass('logs__title', { fontSize: '16px', margin: 0 });
  css.addClass('logs__meta', {
    fontSize: '12px',
    color: '#666',
    fontFamily: 'ui-monospace, monospace',
  });
  css.addClass('logs__viewport', {
    flex: 1,
    background: '#0c0c0c',
    color: '#e5e5e5',
    borderRadius: '8px',
    padding: '12px',
    overflowY: 'auto',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '12px',
    lineHeight: '1.5',
    border: '1px solid #1f1f1f',
  });
  css.addClass('logs__line', {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  });
  css.addClass('logs__line--error', { color: '#ff6b6b' });
  css.addClass('logs__line--meta', { color: '#7a7a7a', fontStyle: 'italic' });
  css.addClass('logs__indicator', {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    marginRight: '8px',
    background: '#999',
    verticalAlign: 'middle',
  });
  css.addClass('logs__indicator--live', { background: '#3fb950', animation: 'pulse 1.6s infinite' });
  css.addClass('logs__indicator--ended', { background: '#666' });
  css.addClass('logs__indicator--error', { background: '#d73a49' });
  css.keyframe('pulse', {
    '0%': { opacity: 1 },
    '50%': { opacity: 0.35 },
    '100%': { opacity: 1 },
  });
  css.addClass('status--queued', { background: '#e5e5e5', color: '#555' });
  css.addClass('status--building', {
    background: '#fff3cd',
    color: '#856404',
  });
  css.addClass('status--deploying', {
    background: '#cfe8ff',
    color: '#084298',
  });
  css.addClass('status--ready', { background: '#d4edda', color: '#155724' });
  css.addClass('status--failed', { background: '#f8d7da', color: '#721c24' });
  css.addClass('status--destroyed', { background: '#e0e0e0', color: '#666' });
  css.addClass('deployment-card--preview', {
    borderLeft: '3px solid #8957e5',
  });
  css.addClass('deployment-card__pr-badge', {
    display: 'inline-block',
    padding: '2px 6px',
    fontSize: '11px',
    fontWeight: '600',
    background: '#8957e5',
    color: '#fff',
    borderRadius: '3px',
    marginRight: '6px',
  });
  css.addClass('vcs-token', {
    background: '#fafafa',
    border: '1px solid #e0e0e0',
    borderRadius: '4px',
    padding: '12px',
  });
  css.addClass('vcs-token__row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('vcs-token__status', {
    fontSize: '13px',
    color: '#555',
  });
  css.addClass('vcs-token__status--ok', { color: '#155724' });
  css.addClass('vcs-token__input', {
    flex: '1',
    minWidth: '240px',
    padding: '8px',
    border: '1px solid #ccc',
    borderRadius: '4px',
    fontFamily: 'ui-monospace, Menlo, monospace',
    fontSize: '13px',
  });

  css.addClass('notify', {
    background: '#fafafa',
    border: '1px solid #e0e0e0',
    borderRadius: '4px',
    padding: '12px',
  });
  css.addClass('notify__summary', { fontSize: '13px', color: '#555', marginBottom: '8px' });
  css.addClass('notify__row', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    alignItems: 'center',
  });
  css.addClass('notify__input', {
    flex: '1',
    minWidth: '220px',
    padding: '8px',
    border: '1px solid #ccc',
    borderRadius: '4px',
    fontFamily: 'ui-monospace, Menlo, monospace',
    fontSize: '12px',
  });

  css.addClass('settings', {
    background: '#fafafa',
    border: '1px solid #e0e0e0',
    borderRadius: '4px',
    padding: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('settings__row', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    alignItems: 'center',
  });
  css.addClass('settings__input', {
    padding: '8px',
    border: '1px solid #ccc',
    borderRadius: '4px',
    fontSize: '14px',
  });
  css.addClass('settings__input--name', { flex: '1', minWidth: '180px' });
  css.addClass('settings__input--framework', { flex: '0 0 140px' });
  css.addClass('settings__input--repo', {
    flex: '2',
    minWidth: '220px',
    fontFamily: 'ui-monospace, Menlo, monospace',
    fontSize: '12px',
  });
  css.addClass('settings__input--branch', {
    flex: '0 0 160px',
    fontFamily: 'ui-monospace, Menlo, monospace',
    fontSize: '12px',
  });

  // ─── Multi-user / RBAC additions ──────────────────────────────────────────

  css.addClass('btn--sm', { padding: '4px 10px', fontSize: '12px' });

  css.addClass('panel', {
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '8px',
    padding: '20px',
    marginBottom: '24px',
  });
  css.addClass('panel__title', { fontSize: '16px', margin: '0 0 12px' });

  // Generic badges / avatars
  css.addClass('badge', {
    display: 'inline-block',
    padding: '2px 8px',
    fontSize: '11px',
    fontWeight: 600,
    borderRadius: '10px',
    background: '#e5e5e5',
    color: '#555',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('badge--admin', { background: '#fff3cd', color: '#856404' });
  css.addClass('badge--ok', { background: '#d4edda', color: '#155724' });
  css.addClass('badge--muted', { background: '#e5e5e5', color: '#666' });

  css.addClass('avatar', {
    borderRadius: '50%',
    verticalAlign: 'middle',
  });
  css.addClass('avatar--sm', { width: '20px', height: '20px' });

  // Auth page — OAuth provider buttons
  css.addClass('auth__provider', { marginBottom: '12px', textAlign: 'center' });
  css.addClass('auth__provider-btn', { width: '100%', padding: '10px 16px' });
  css.addClass('auth__provider-btn--github', { background: '#24292e', borderColor: '#24292e', color: '#fff' });
  css.addClass('auth__provider-btn--google', { background: '#fff', borderColor: '#dadce0', color: '#3c4043' });
  css.addClass('auth__provider-hint', {
    fontSize: '11px',
    color: '#888',
    margin: '4px 0 0',
  });
  css.addClass('auth__loading', { fontSize: '13px', color: '#666', textAlign: 'center' });
  css.addClass('auth__footer', {
    marginTop: '16px',
    fontSize: '11px',
    color: '#999',
    textAlign: 'center',
  });

  // Header — signed-in user block
  css.addClass('header__user', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  });
  css.addClass('header__user--pending', { color: '#999', fontSize: '13px' });
  css.addClass('header__username', { fontSize: '13px', fontWeight: 500 });

  css.addClass('form__success', {
    color: '#155724',
    fontSize: '13px',
    background: '#d4edda',
    padding: '8px 12px',
    borderRadius: '6px',
    margin: '0',
  });

  // Settings — invitations list
  css.addClass('invite-list', { listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('invite-item', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '10px 12px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    background: '#fafafa',
  });
  css.addClass('invite-item__actions', { display: 'flex', gap: '6px' });

  // Settings — PAT list
  css.addClass('pat-list', { listStyle: 'none', padding: 0, margin: '12px 0 0', display: 'flex', flexDirection: 'column', gap: '6px' });
  css.addClass('pat-item', {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '8px 12px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    fontSize: '13px',
    flexWrap: 'wrap',
  });
  css.addClass('pat-item__meta', { flex: '1', minWidth: '200px' });
  css.addClass('pat-item__scopes', {
    display: 'flex',
    gap: '4px',
    flexWrap: 'wrap',
  });
  css.addClass('pat-scope-badge', {
    display: 'inline-block',
    padding: '1px 8px',
    borderRadius: '10px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    border: '1px solid transparent',
    whiteSpace: 'nowrap',
  });
  // Color per scope — distinct enough to scan a token's reach at a glance.
  // read is muted (everyone has it); deploy is blue; write is amber; admin is red.
  css.addClass('pat-scope-badge--read', {
    background: '#f0f0f0',
    color: '#666',
    borderColor: '#e0e0e0',
  });
  css.addClass('pat-scope-badge--deploy', {
    background: '#eef4ff',
    color: '#1e40af',
    borderColor: '#bcd2ff',
  });
  css.addClass('pat-scope-badge--write', {
    background: '#fff7e6',
    color: '#92400e',
    borderColor: '#ffd591',
  });
  css.addClass('pat-scope-badge--admin', {
    background: '#fef2f2',
    color: '#991b1b',
    borderColor: '#fecaca',
  });
  css.addClass('pat-created', {
    background: '#fffaf0',
    border: '1px solid #ffd97a',
    borderRadius: '6px',
    padding: '12px',
    marginBottom: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    alignItems: 'flex-start',
  });
  css.addClass('pat-created__value', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '13px',
    background: '#fff',
    padding: '6px 10px',
    borderRadius: '4px',
    border: '1px solid #e5e5e5',
    wordBreak: 'break-all',
    width: '100%',
    boxSizing: 'border-box',
  });
  css.addClass('pat-form', {
    marginTop: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    alignItems: 'stretch',
  });
  css.addClass('pat-form input[type="text"]', {
    flex: '1',
    minWidth: '200px',
  });
  // Cloudflare accounts card (M7.6 — multi-account). cf-form mirrors pat-form's
  // stack layout for the add-account form; cf-account-list + cf-account-row
  // lay out the list of existing accounts; cf-platform-default is the operator-
  // fallback info row shown when the env-configured platform default is set.
  css.addClass('cf-form', {
    marginTop: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    alignItems: 'stretch',
  });
  css.addClass('cf-form input[type="password"]', {
    flex: '1',
    minWidth: '200px',
  });
  css.addClass('cf-form input[type="text"]', {
    flex: '1',
    minWidth: '200px',
  });
  // Adopt-existing-tunnel toggle row. Compact horizontal label so it reads
  // as an optional advanced branch, not a primary action.
  css.addClass('cf-adopt-toggle', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    cursor: 'pointer',
    color: '#555',
  });
  // Indented container for the Tunnel ID + Tunnel Secret fields when the
  // adopt toggle is on. Left border ties them visually to the toggle that
  // revealed them.
  css.addClass('cf-adopt-fields', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '10px 12px',
    marginLeft: '8px',
    borderLeft: '2px solid #cfe3ff',
    background: '#fafcff',
  });
  css.addClass('cf-adopt-fields input[type="text"]', {
    flex: '1',
    minWidth: '200px',
  });
  css.addClass('cf-adopt-fields input[type="password"]', {
    flex: '1',
    minWidth: '200px',
  });
  // "I lost my secret" escape hatch inside the adopt panel. Smaller than
  // the primary Add button, aligned left so it reads as a side action.
  css.addClass('cf-rotate-btn', {
    alignSelf: 'flex-start',
    padding: '4px 10px',
    fontSize: '12px',
    marginTop: '2px',
  });
  // Warning text under the rotate button. Tighter than the default <p>
  // to fit visually under the smaller button.
  css.addClass('cf-rotate-hint', {
    fontSize: '11px',
    margin: '0',
  });
  // Success acknowledgement shown after a successful rotate. Green-tinted
  // so it reads as confirmation, distinct from the muted hint above.
  css.addClass('cf-rotate-success', {
    margin: '4px 0 0 0',
    padding: '8px 10px',
    fontSize: '12px',
    background: '#ecfdf5',
    border: '1px solid #a7f3d0',
    borderRadius: '6px',
    color: '#065f46',
  });
  css.addClass('cf-rotate-success code', {
    background: '#d1fae5',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '11px',
    wordBreak: 'break-all',
  });
  // Operator-provided platform-default info row. Subtle surface so it reads
  // as ambient context, not a primary action.
  css.addClass('cf-platform-default', {
    padding: '10px 12px',
    background: '#f0f7ff',
    border: '1px solid #cfe3ff',
    borderRadius: '6px',
    marginBottom: '12px',
    wordBreak: 'break-all',
  });
  // Account list. Mirrors pat-list + invite-list semantics: vertical stack
  // of rows separated by hairline borders.
  css.addClass('cf-account-list', {
    listStyle: 'none',
    padding: '0',
    margin: '0 0 16px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '0',
  });
  css.addClass('cf-account-row', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    flexWrap: 'wrap',
    padding: '12px 0',
    borderBottom: '1px solid #eee',
  });
  css.addClass('cf-account-row__meta', {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    minWidth: '0',
    flex: '1',
  });
  css.addClass('cf-account-row__ids', {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
    fontSize: '13px',
    wordBreak: 'break-all',
  });
  css.addClass('cf-account-row__actions', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexShrink: '0',
  });
  // Inline edit-form cluster on each CF account row. Wraps the Save/Cancel
  // pair in edit mode OR the Edit/Remove pair in view mode — same layout
  // either way so the row's height doesn't jump when toggling.
  css.addClass('cf-account-row__edit-actions', {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
  });
  // Full edit form for a CF account row. Stacks four labeled fields
  // (label, apiToken, tunnelId, tunnelSecret) vertically so all values
  // are editable in one Save. Switches to a 2-column grid on wider
  // viewports so the form doesn't dominate the row's height.
  css.addClass('cf-account-edit', {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '8px 12px',
    flex: '1',
    minWidth: '300px',
    marginBottom: '4px',
  });
  css.addClass('cf-account-edit__field', {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    minWidth: '0',
  });
  css.addClass('cf-account-edit__label', {
    fontSize: '12px',
    fontWeight: '600',
    color: '#555',
  });
  css.addClass('cf-account-edit__hint', {
    fontWeight: '400',
    fontSize: '11px',
  });
  css.addClass('cf-account-edit__input', {
    width: '100%',
    padding: '6px 10px',
    fontSize: '13px',
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    border: '1px solid #ccc',
    borderRadius: '4px',
    minWidth: '0',
  });
  // Legacy cf-summary kept for the project Settings page where it may still
  // be referenced for the per-account summary block in the future.
  css.addClass('cf-summary', {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '10px 12px',
    background: '#fafafa',
    border: '1px solid #eee',
    borderRadius: '6px',
  });
  css.addClass('cf-summary p', {
    margin: '0',
    wordBreak: 'break-all',
  });
  css.addClass('pat-scopes', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '10px 12px',
    background: '#fafafa',
    border: '1px solid #eee',
    borderRadius: '6px',
  });
  css.addClass('pat-scopes__label', {
    margin: '0',
    fontSize: '12px',
    color: '#666',
    fontWeight: 600,
  });
  css.addClass('pat-presets', {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
  });
  css.addClass('pat-scopes__checks', {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    marginTop: '4px',
  });
  css.addClass('pat-scope-check', {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '12px',
    color: '#444',
    cursor: 'pointer',
  });

  css.addClass('claim-form', {
    display: 'flex',
    gap: '8px',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    marginTop: '8px',
  });

  // Users — admin table
  css.addClass('users-table', { width: '100%', borderCollapse: 'collapse', fontSize: '13px' });
  css.addClass('users-table th', {
    padding: '8px 12px',
    textAlign: 'left',
    borderBottom: '1px solid #e0e0e0',
    fontSize: '12px',
    textTransform: 'uppercase',
    color: '#666',
  });
  css.addClass('users-table td', {
    padding: '8px 12px',
    borderBottom: '1px solid #f0f0f0',
    verticalAlign: 'middle',
  });
  css.addClass('users-table__identity', { display: 'flex', alignItems: 'center', gap: '8px' });
  css.addClass('users-table__actions', { display: 'flex', gap: '6px' });

  // Project members (used by Members tab via ProjectMembers component)
  css.addClass('member-list', { listStyle: 'none', padding: 0, margin: '12px 0', display: 'flex', flexDirection: 'column', gap: '6px' });
  css.addClass('member-item', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    fontSize: '13px',
  });
  css.addClass('member-item__identity', { display: 'flex', alignItems: 'center', gap: '6px', flex: 1 });
  css.addClass('member-item__role', { padding: '4px 8px', fontSize: '12px' });
  css.addClass('invite-form', {
    display: 'flex',
    gap: '8px',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    marginTop: '12px',
  });
  css.addClass('invite-form__role', { padding: '8px 10px', fontSize: '13px' });
  css.addClass('invite-form input', { flex: '1', minWidth: '180px' });

  // ─── Audit log page ───────────────────────────────────────────────────────
  css.addClass('audit-filters', {
    display: 'flex',
    gap: '12px',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    marginBottom: '20px',
    padding: '12px 16px',
    background: '#fff',
    border: '1px solid #e5e5e5',
    borderRadius: '8px',
  });
  css.addClass('audit-filters__label', {
    fontSize: '12px',
    color: '#666',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    marginBottom: '4px',
    display: 'block',
  });
  css.addClass('audit-filters__apply', { flexShrink: 0 });

  css.addClass('audit-table', { width: '100%', borderCollapse: 'collapse', fontSize: '13px' });
  css.addClass('audit-table th', {
    padding: '8px 12px',
    textAlign: 'left',
    borderBottom: '1px solid #e0e0e0',
    fontSize: '12px',
    textTransform: 'uppercase',
    color: '#666',
  });
  css.addClass('audit-table td', {
    padding: '8px 12px',
    borderBottom: '1px solid #f0f0f0',
    verticalAlign: 'middle',
  });
  css.addClass('audit-cell__time', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '12px',
    color: '#444',
    whiteSpace: 'nowrap',
  });
  css.addClass('audit-cell__ip', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '11px',
    color: '#666',
  });
  css.addClass('audit-target', {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '12px',
  });

  // Action badges — color tinted by category so the eye can scan the table.
  css.addClass('action-badge', {
    display: 'inline-block',
    padding: '2px 8px',
    fontSize: '11px',
    fontWeight: 600,
    borderRadius: '10px',
    background: '#e5e5e5',
    color: '#555',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    whiteSpace: 'nowrap',
  });
  css.addClass('action-badge--create', { background: '#d4edda', color: '#155724' });
  css.addClass('action-badge--destructive', { background: '#f8d7da', color: '#721c24' });
  css.addClass('action-badge--muted', { background: '#e5e5e5', color: '#666' });

  css.addClass('audit-loadmore', {
    marginTop: '16px',
    textAlign: 'center',
  });

  // Project shell — sidebar + content layout used by every project tab page.
  // The shell stays mounted across tab switches so the sidebar doesn't
  // flicker; only the .project-content slot re-renders.
  css.addClass('project-shell', {
    display: 'flex',
    gap: '32px',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '24px',
    alignItems: 'flex-start',
  });
  css.addClass('project-sidebar', {
    width: '220px',
    flexShrink: 0,
    position: 'sticky',
    top: '24px',
  });
  css.addClass('project-sidebar__header', {
    fontSize: '14px',
    fontWeight: 600,
    padding: '8px 12px',
    borderBottom: '1px solid #e5e5e5',
    marginBottom: '12px',
    wordBreak: 'break-word',
  });
  css.addClass('project-sidebar__nav', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  });
  css.addClass('project-sidebar__link', {
    display: 'block',
    padding: '8px 12px',
    borderRadius: '6px',
    color: '#444',
    fontSize: '14px',
    textDecoration: 'none',
  });
  css.addPseudoClass('hover', { background: '#f0f0f0', textDecoration: 'none' }, '.project-sidebar__link');
  css.addClass('project-sidebar__link--active', {
    background: '#e6f0ff',
    color: '#0066cc',
    fontWeight: 500,
  });
  // flex:1 with min-width:0 so long pre blocks / URLs inside any tab don't
  // blow out the layout (pre uses overflow:auto which needs a bounded width).
  css.addClass('project-content', {
    flex: 1,
    minWidth: 0,
  });

  // ── New project page: Import-from-GitHub tab + Manual tab ──────────────
  css.addClass('create-tabs', {
    display: 'flex',
    gap: '4px',
    borderBottom: '1px solid #e5e5e5',
    marginBottom: '20px',
  });
  css.addClass('create-tabs__tab', {
    padding: '10px 16px',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: '#666',
    fontSize: '14px',
    cursor: 'pointer',
    marginBottom: '-1px',
  });
  css.addPseudoClass('hover', { color: '#0066cc' }, '.create-tabs__tab');
  css.addClass('create-tabs__tab--active', {
    color: '#0066cc',
    borderBottom: '2px solid #0066cc',
    fontWeight: 500,
  });

  // GitHub repo picker
  css.addClass('repo-picker', {
    marginTop: '16px',
  });
  css.addClass('repo-picker__search', {
    width: '100%',
    padding: '10px 12px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    fontSize: '14px',
    marginBottom: '8px',
    boxSizing: 'border-box',
  });
  css.addClass('repo-picker__count', {
    fontSize: '12px',
    margin: '0',
  });
  // Flex row holding the "N of M repos · connected YYYY-MM-DD" text on the
  // left and the Disconnect button on the right. The bottom margin that
  // used to live on __count moves here so search→list spacing stays the
  // same.
  css.addClass('repo-picker__meta-row', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    margin: '0 0 12px 0',
  });
  // Visually subdued — Disconnect is a real action but shouldn't compete
  // with the primary "Create project" button below. Red text on hover
  // hints at the destructive nature without making it look like a delete.
  css.addClass('repo-picker__disconnect', {
    color: '#666',
    background: 'transparent',
    border: '1px solid #ddd',
    fontWeight: 'normal',
  });
  css.addPseudoClass(
    'hover',
    { color: '#c00', borderColor: '#c00' },
    '.repo-picker__disconnect'
  );
  css.addClass('repo-picker__list', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    maxHeight: '480px',
    overflowY: 'auto',
    border: '1px solid #f0f0f0',
    borderRadius: '6px',
    padding: '8px',
  });
  css.addClass('repo-picker__connect', {
    padding: '24px',
    border: '1px dashed #ccc',
    borderRadius: '8px',
    textAlign: 'center',
    background: '#fafafa',
  });
  css.addClass('repo-picker__scope-hint', {
    fontSize: '12px',
    marginTop: '12px',
  });
  css.addClass('repo-picker__empty', {
    padding: '24px',
    textAlign: 'center',
  });
  css.addClass('repo-picker__empty-actions', {
    display: 'flex',
    justifyContent: 'center',
    gap: '8px',
    marginTop: '12px',
  });
  // Footer row holding the "Load more" button — full-width, centered, with
  // top padding so it reads as an action area rather than another list row.
  css.addClass('repo-picker__load-more', {
    display: 'flex',
    justifyContent: 'center',
    padding: '12px 0 4px 0',
  });
  css.addClass('repo-picker__error', {
    padding: '16px',
  });

  // Repo card
  css.addClass('repo-card', {
    padding: '12px 14px',
    border: '1px solid #e5e5e5',
    borderRadius: '6px',
    cursor: 'pointer',
    background: '#fff',
    transition: 'border-color 0.15s, background 0.15s',
  });
  css.addPseudoClass('hover', { borderColor: '#999', background: '#f8f8f8' }, '.repo-card');
  css.addClass('repo-card--selected', {
    borderColor: '#0066cc',
    borderWidth: '2px',
    background: '#f0f7ff',
    padding: '11px 13px', // compensate for thicker border so content doesn't jump
  });
  css.addClass('repo-card__header', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  });
  css.addClass('repo-card__name', {
    fontSize: '14px',
    fontWeight: 500,
    color: '#1a1a1a',
    flex: 1,
  });
  css.addClass('repo-card__badge', {
    fontSize: '11px',
    padding: '2px 8px',
    borderRadius: '10px',
    fontWeight: 500,
  });
  css.addClass('repo-card__badge--private', {
    background: '#fff3cd',
    color: '#856404',
  });
  css.addClass('repo-card__badge--public', {
    background: '#d4edda',
    color: '#155724',
  });
  css.addClass('repo-card__desc', {
    margin: '6px 0 0 0',
    fontSize: '13px',
    color: '#666',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('repo-card__meta', {
    margin: '6px 0 0 0',
    fontSize: '12px',
    color: '#888',
    display: 'flex',
    gap: '4px',
  });
  css.addClass('repo-card__link', {
    display: 'inline-block',
    marginTop: '6px',
    fontSize: '12px',
  });

  // ─── Modal dialog ────────────────────────────────────────────────────
  // First use is the GitHub repo picker on the Import from GitHub tab.
  // Overlay covers the whole viewport with a dim layer; the dialog is a
  // bounded card centered inside. Body scrolls if the list is long.
  css.addClass('dialog-overlay', {
    position: 'fixed',
    inset: '0',
    background: 'rgba(0, 0, 0, 0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: '1000',
    padding: '24px',
  });
  css.addClass('dialog', {
    background: '#fff',
    borderRadius: '8px',
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18)',
    width: '100%',
    maxWidth: '720px',
    maxHeight: '85vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  });
  css.addClass('dialog__header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px 20px',
    borderBottom: '1px solid #f0f0f0',
  });
  // h2 inside dialog header — slightly smaller than the page-level h2.
  css.addClass('dialog__title', {
    margin: '0',
    fontSize: '18px',
    fontWeight: 600,
  });
  css.addClass('dialog__close', {
    background: 'transparent',
    border: 'none',
    fontSize: '24px',
    lineHeight: '1',
    cursor: 'pointer',
    color: '#666',
    padding: '4px 8px',
  });
  css.addPseudoClass('hover', { color: '#000' }, '.dialog__close');
  css.addClass('dialog__body', {
    padding: '16px 20px',
    overflowY: 'auto',
    flex: '1',
  });
  css.addClass('dialog__footer', {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    padding: '12px 20px',
    borderTop: '1px solid #f0f0f0',
  });

  // ─── GitHub picker trigger row ───────────────────────────────────────
  // Inline row holding the "currently-picked repo" label + the เลือก repo /
  // เปลี่ยน repo button. Sits where the inline picker used to live.
  css.addClass('repo-picker__trigger-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    margin: '12px 0',
  });
  css.addClass('repo-picker__current', {
    fontSize: '14px',
  });
  css.addClass('repo-picker__current-name', {
    fontWeight: 500,
  });

  // Hint under locked / pre-filled form fields
  css.addClass('form__hint', {
    display: 'block',
    marginTop: '4px',
    fontSize: '12px',
  });

  // Inline input + action button row. Used by the Git clone tab's URL field
  // + ตรวจสอบ button so they sit side-by-side. The input flexes to fill
  // available width; the button stays its natural size.
  css.addClass('form__inline-row', {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  });
  css.addClass('form__inline-row input', {
    flex: 1,
  });

  css.inject();
}

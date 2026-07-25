import { CreateStyle } from '@elitjs/style';

// Tag attribute used to find the previously-injected style tag so we can
// replace it on HMR re-inject instead of leaking a fresh <style> per save.
// Without this, every styles/index.ts edit in dev would append another
// <style> block to <head> — eventually slowing style resolution.
const STYLE_TAG_ID = 'web-deploy-injected-styles';

export function injectStyles() {
  // Remove any prior injection so re-runs (HMR, multiple mounts in tests)
  // replace rather than append. CreateStyle.inject() always appends a new
  // <style>; we strip the previous one first to keep the DOM clean.
  const existing = document.getElementById(STYLE_TAG_ID);
  if (existing) existing.remove();

  const css = new CreateStyle();

  // ─── Design tokens ─────────────────────────────────────────────────────
  // All colors / radii / shadows / motion durations live here so future
  // palette tweaks don't require hunting through the file. Every class
  // below references these via var(--token). Dark Modern SaaS palette
  // inspired by Vercel / Linear / GitHub-dark.
  //
  // Theme cascade:
  //   :root, [data-theme='dark']  → dark defaults (also the no-JS fallback).
  //   [data-theme='light']        → light overrides.
  // The inline FOUC script in document-shell.ts sets data-theme on <html>
  // before first paint. colorScheme is set per-scope so browser UI (form
  // controls, scrollbars) follows the active theme.
  css.addTag(":root, [data-theme='dark']", {
    '--bg': '#0a0a0a',
    '--bg-elevated': '#141414',
    '--bg-input': '#1a1a1a',
    '--bg-hover': '#1f1f1f',
    '--bg-console': '#0e0e10',
    '--text-console': '#d4d4d4',
    '--bg-overlay': 'rgba(10, 10, 10, 0.72)',
    '--border': '#262626',
    '--border-strong': '#333333',
    '--border-subtle': '#1f1f1f',
    '--border-accent': 'rgba(110, 86, 207, 0.4)',
    '--text': '#ededed',
    '--text-muted': '#a1a1aa',
    '--text-subtle': '#71717a',
    '--accent': '#6e56cf',
    '--accent-hover': '#7c66d6',
    '--accent-fg': '#ffffff',
    '--accent-soft': 'rgba(110, 86, 207, 0.14)',
    '--accent-softer': 'rgba(110, 86, 207, 0.08)',
    '--success': '#10b981',
    '--success-hover': '#0f9d72',
    '--success-soft': 'rgba(16, 185, 129, 0.14)',
    '--danger': '#ef4444',
    '--danger-soft': 'rgba(239, 68, 68, 0.14)',
    '--warning': '#f59e0b',
    '--warning-soft': 'rgba(245, 158, 11, 0.14)',
    '--info': '#3b82f6',
    '--info-soft': 'rgba(59, 130, 246, 0.14)',
    '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.4)',
    '--shadow-md': '0 4px 12px rgba(0, 0, 0, 0.5)',
    '--shadow-lg': '0 12px 32px rgba(0, 0, 0, 0.6)',
    '--overlay-scrim': 'rgba(0, 0, 0, 0.6)',
    '--scrollbar-thumb': '#2a2a2a',
    '--scrollbar-thumb-hover': '#3a3a3a',
    '--github-hover': '#262626',
    '--radius-sm': '6px',
    '--radius': '8px',
    '--radius-lg': '12px',
    '--ring': '0 0 0 3px var(--accent-soft)',
    '--transition': '150ms cubic-bezier(0.4, 0, 0.2, 1)',
    '--font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    '--font-sans': 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    colorScheme: 'dark',
  });

  // Light theme overrides — same token names, light values. Accent stays
  // purple for brand consistency; shadows are lighter (black shadows read
  // too heavy on white); neutrals invert via the zinc scale so the dark
  // theme's neutral ramp still informs the light hierarchy.
  css.addTag("[data-theme='light']", {
    '--bg': '#fafafa',
    '--bg-elevated': '#ffffff',
    '--bg-input': '#ffffff',
    '--bg-hover': '#f4f4f5',
    '--bg-console': '#fbfaf7',
    '--text-console': '#27272a',
    '--bg-overlay': 'rgba(244, 244, 245, 0.7)',
    '--border': '#e4e4e7',
    '--border-strong': '#d4d4d8',
    '--border-subtle': '#f0f0f0',
    '--border-accent': 'rgba(110, 86, 207, 0.35)',
    '--text': '#18181b',
    '--text-muted': '#52525b',
    '--text-subtle': '#a1a1aa',
    '--accent': '#6e56cf',
    '--accent-hover': '#5b4ab8',
    '--accent-fg': '#ffffff',
    '--accent-soft': 'rgba(110, 86, 207, 0.10)',
    '--accent-softer': 'rgba(110, 86, 207, 0.05)',
    '--success': '#059669',
    '--success-hover': '#047857',
    '--success-soft': 'rgba(5, 150, 105, 0.12)',
    '--danger': '#dc2626',
    '--danger-soft': 'rgba(220, 38, 38, 0.10)',
    '--warning': '#d97706',
    '--warning-soft': 'rgba(217, 119, 6, 0.12)',
    '--info': '#2563eb',
    '--info-soft': 'rgba(37, 99, 235, 0.10)',
    '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.05)',
    '--shadow-md': '0 4px 12px rgba(0, 0, 0, 0.08)',
    '--shadow-lg': '0 12px 32px rgba(0, 0, 0, 0.12)',
    '--overlay-scrim': 'rgba(244, 244, 245, 0.6)',
    '--scrollbar-thumb': '#d4d4d8',
    '--scrollbar-thumb-hover': '#a1a1aa',
    '--github-hover': '#f4f4f5',
    colorScheme: 'light',
  });

  // ─── Base ──────────────────────────────────────────────────────────────
  css.addTag('body', {
    margin: 0,
    fontFamily: 'var(--font-sans)',
    color: 'var(--text)',
    background: 'var(--bg)',
    // Subtle radial glow at the very top so the dark bg isn't flat. Sits
    // behind everything (z-index on body is auto).
    backgroundImage:
      'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(110, 86, 207, 0.10), transparent 70%)',
    backgroundRepeat: 'no-repeat',
    backgroundAttachment: 'fixed',
    WebkitFontSmoothing: 'antialiased',
  });
  css.addTag('a', { color: 'var(--accent)', textDecoration: 'none' });
  css.addPseudoClass('hover', { textDecoration: 'underline' }, 'a');
  css.addTag('button', { fontFamily: 'inherit', cursor: 'pointer' });
  css.addTag('input, select, textarea', { fontFamily: 'inherit', fontSize: '14px' });
  css.addTag('h1, h2, h3, h4', { letterSpacing: '-0.01em' });

  // ─── Scrollbars ─────────────────────────────────────────────────────────
  // Tokenised so the thumb adapts to the active theme — bright default
  // browser scrollbars would stick out on dark; dark thumbs disappear on
  // light. See --scrollbar-thumb / --scrollbar-thumb-hover in both theme
  // blocks above.
  css.addTag('::-webkit-scrollbar', { width: '10px', height: '10px' });
  css.addTag('::-webkit-scrollbar-track', { background: 'transparent' });
  css.addTag('::-webkit-scrollbar-thumb', {
    background: 'var(--scrollbar-thumb)',
    borderRadius: '6px',
    border: '2px solid transparent',
    backgroundClip: 'padding-box',
  });
  css.addPseudoClass('hover', { background: 'var(--scrollbar-thumb-hover)' }, '::-webkit-scrollbar-thumb');
  css.addTag('*', { scrollbarColor: 'var(--scrollbar-thumb) transparent', scrollbarWidth: 'thin' });

  // ─── Header (glass topbar) ─────────────────────────────────────────────
  css.addClass('header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '14px 24px',
    borderBottom: '1px solid var(--border)',
    // Glass: semi-transparent dark + blur. Falls back gracefully where
    // backdrop-filter is unsupported (bg stays readable).
    background: 'var(--bg-overlay)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    position: 'sticky',
    top: 0,
    zIndex: 50,
  });
  css.addClass('header__brand', {
    fontSize: '17px',
    fontWeight: 700,
    margin: 0,
    letterSpacing: '-0.02em',
    color: 'var(--text)',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
  });
  // Brand mark — a small accent-colored diamond drawn via rotated square.
  // Gives the logo weight without needing an SVG asset.
  css.addPseudoElement(
    'before',
    {
      content: '""',
      display: 'inline-block',
      width: '14px',
      height: '14px',
      background: 'var(--accent)',
      borderRadius: '3px',
      transform: 'rotate(45deg)',
      boxShadow: '0 0 12px rgba(110, 86, 207, 0.5)',
    },
    '.header__brand'
  );
  css.addClass('header__nav', {
    display: 'flex',
    gap: '4px',
    alignItems: 'center',
  });
  // Nav links — pill hover instead of bare underline. Targets the <a> tags
  // rendered inside header__nav (both bare routerLinks and the auth-gated
  // wrapper divs).
  css.addClass('header__nav a', {
    padding: '6px 12px',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-muted)',
    fontSize: '13px',
    fontWeight: 500,
    textDecoration: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--bg-hover)', color: 'var(--text)', textDecoration: 'none' },
    '.header__nav a'
  );
  // Active route indicator — matches the project/settings sidebar convention
  // (accent-soft bg + accent text). Selector is element-bumped (.header__nav
  // a.header__nav-link--active) so it out-specifies the .header__nav a base
  // rule (same trick on :hover keeps the active bg when hovering).
  css.addClass('header__nav a.header__nav-link--active', {
    background: 'var(--accent-soft)',
    color: 'var(--accent)',
    fontWeight: 600,
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--accent-soft)', color: 'var(--accent)' },
    '.header__nav a.header__nav-link--active'
  );
  css.addClass('header__signout', {
    background: 'transparent',
    border: '1px solid var(--border)',
    padding: '6px 12px',
    borderRadius: 'var(--radius-sm)',
    fontSize: '13px',
    color: 'var(--text-muted)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { border: '1px solid var(--border-strong)', color: 'var(--text)', background: 'var(--bg-hover)' },
    '.header__signout'
  );

  // ─── Home / landing ───────────────────────────────────────────────────
  css.addClass('home', {
    padding: '72px 24px 96px',
    maxWidth: '1080px',
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '72px',
  });

  // Hero — centered text block. Generous top padding so it breathes below
  // the fixed header.
  css.addClass('home__hero', {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    paddingTop: '24px',
  });
  css.addClass('home__eyebrow', {
    fontSize: '12px',
    fontWeight: 600,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--accent)',
    background: 'var(--accent-soft)',
    padding: '5px 12px',
    borderRadius: '999px',
    marginBottom: '24px',
  });
  css.addClass('home__title', {
    fontSize: 'clamp(40px, 7vw, 64px)',
    fontWeight: 700,
    margin: '0 0 20px',
    lineHeight: 1.05,
    letterSpacing: '-0.04em',
    // Gradient text — accent → text — so the hero pops without a second hue.
    backgroundImage: 'linear-gradient(135deg, var(--text) 30%, var(--accent))',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    maxWidth: '720px',
  });
  css.addClass('home__subtitle', {
    fontSize: 'clamp(16px, 2vw, 19px)',
    color: 'var(--text-muted)',
    margin: '0 0 36px',
    lineHeight: 1.55,
    maxWidth: '560px',
  });
  css.addClass('home__actions', {
    display: 'flex',
    gap: '12px',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
  });
  css.addClass('home__cta-primary', { padding: '10px 20px', fontSize: '15px' });
  // Secondary CTA — base .btn already styles it; just adjust sizing to match.
  css.addClass('home__cta-secondary', {
    padding: '10px 20px',
    fontSize: '15px',
    background: 'transparent',
  });

  // Terminal mockup — stays DARK in both themes (terminal convention;
  // matches .logs__viewport). Static content (no animation) so the page is
  // calm and the focus stays on the hero.
  css.addClass('home__terminal', {
    width: '100%',
    maxWidth: '640px',
    margin: '0 auto',
    background: '#0c0c0c',
    borderRadius: 'var(--radius-lg)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    boxShadow: 'var(--shadow-lg)',
    overflow: 'hidden',
  });
  css.addClass('home__terminal-bar', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 14px',
    background: 'rgba(255, 255, 255, 0.04)',
    borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
  });
  css.addClass('home__terminal-dot', {
    width: '11px',
    height: '11px',
    borderRadius: '50%',
    display: 'inline-block',
  });
  css.addClass('home__terminal-dot--red', { background: '#ff5f57' });
  css.addClass('home__terminal-dot--yellow', { background: '#febc2e' });
  css.addClass('home__terminal-dot--green', { background: '#28c840' });
  css.addClass('home__terminal-title', {
    marginLeft: 'auto',
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: '12px',
    fontFamily: 'var(--font-mono, ui-monospace, monospace)',
  });
  css.addClass('home__terminal-body', {
    padding: '18px 20px',
    fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)',
    fontSize: '13px',
    lineHeight: 1.85,
    color: 'rgba(255, 255, 255, 0.85)',
  });
  css.addClass('home__terminal-line', {
    display: 'flex',
    gap: '10px',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  });
  css.addClass('home__terminal-line--muted', { color: 'rgba(255, 255, 255, 0.4)' });
  css.addClass('home__terminal-line--success', { color: '#28c840' });
  css.addClass('home__terminal-prompt', { color: 'rgba(255, 255, 255, 0.4)', userSelect: 'none' });
  css.addClass('home__terminal-check', { color: '#28c840', fontWeight: 700 });
  css.addClass('home__terminal-time', {
    marginLeft: 'auto',
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: '12px',
  });
  css.addClass('home__terminal-url', {
    color: '#7dd3fc',
    textDecoration: 'underline',
    textDecorationColor: 'rgba(125, 211, 252, 0.4)',
  });
  // Blinking cursor — CSS-only animation, pauses under prefers-reduced-motion.
  css.addClass('home__terminal-cursor', {
    color: 'rgba(255, 255, 255, 0.85)',
    animation: 'wd-cursor-blink 1.1s steps(2, start) infinite',
  });
  css.keyframe('wd-cursor-blink', {
    to: { opacity: 0 },
  });

  // Feature grid — 3 cards on desktop, collapses on tablet/mobile.
  css.addClass('home__features', {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '16px',
  });
  css.addClass('home__feature', {
    padding: '24px',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { borderColor: 'var(--border-strong)', transform: 'translateY(-2px)', boxShadow: 'var(--shadow-md)' },
    '.home__feature'
  );
  css.addClass('home__feature-icon', {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '40px',
    height: '40px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--accent-soft)',
    color: 'var(--accent)',
    marginBottom: '16px',
  });
  css.addClass('home__feature-title', {
    fontSize: '16px',
    fontWeight: 600,
    margin: '0 0 8px',
    color: 'var(--text)',
  });
  css.addClass('home__feature-desc', {
    fontSize: '14px',
    color: 'var(--text-muted)',
    lineHeight: 1.55,
    margin: '0',
  });

  // How it works — section title + 3-step row.
  css.addClass('home__how', { display: 'flex', flexDirection: 'column', gap: '28px' });
  css.addClass('home__section-title', {
    fontSize: '28px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    margin: '0',
    textAlign: 'center',
    color: 'var(--text)',
  });
  css.addClass('home__steps', {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '24px',
  });
  css.addClass('home__step', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '24px',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
  });
  css.addClass('home__step-num', {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    background: 'var(--accent)',
    color: 'var(--accent-fg)',
    fontSize: '14px',
    fontWeight: 700,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '8px',
  });
  css.addClass('home__step-title', {
    fontSize: '16px',
    fontWeight: 600,
    margin: '0',
    color: 'var(--text)',
  });
  css.addClass('home__step-desc', {
    fontSize: '14px',
    color: 'var(--text-muted)',
    lineHeight: 1.55,
    margin: '0',
  });

  // Footer CTA — elevated accent panel, primary action button.
  css.addClass('home__footer-cta', {
    textAlign: 'center',
    padding: '48px 24px',
    background: 'var(--accent-softer)',
    border: '1px solid var(--border-accent)',
    borderRadius: 'var(--radius-lg)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '12px',
  });
  css.addClass('home__footer-cta-title', {
    fontSize: '28px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    margin: '0',
    color: 'var(--text)',
  });
  css.addClass('home__footer-cta-sub', {
    fontSize: '15px',
    color: 'var(--text-muted)',
    margin: '0 0 12px',
    maxWidth: '420px',
  });
  css.addClass('home__footer-cta-actions', { display: 'flex', justifyContent: 'center' });

  // Responsive — collapse feature grid + steps to single column on mobile.
  css.mediaScreen('(max-width: 768px)', {
    '.home': { paddingTop: '48px', paddingBottom: '64px', gap: '56px' },
    '.home__features': { gridTemplateColumns: '1fr' },
    '.home__steps': { gridTemplateColumns: '1fr' },
  });
  css.mediaScreen('(max-width: 960px)', {
    '.home__features': { gridTemplateColumns: '1fr 1fr' },
  });
  css.mediaScreen('(max-width: 560px)', {
    '.home__features': { gridTemplateColumns: '1fr' },
    '.home__actions': { flexDirection: 'column', width: '100%' },
    '.home__cta-primary': { width: '100%' },
    '.home__cta-secondary': { width: '100%' },
  });
  // Honour reduced-motion preference — pause cursor blink.
  css.mediaReducedMotion({
    '.home__terminal-cursor': { animation: 'none' },
  });

  // ─── Container + page header ───────────────────────────────────────────
  css.addClass('container', { padding: '40px 24px', maxWidth: '1080px', margin: '0 auto' });
  css.addClass('container--narrow', { maxWidth: '640px' });
  css.addClass('page__header', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '32px',
    position: 'relative',
  });
  // Faint hero glow behind every page title. pointer-events:none so it
  // never blocks clicks; z-index:-1 sits behind content.
  css.addPseudoElement(
    'before',
    {
      content: '""',
      position: 'absolute',
      top: '-40px',
      left: '-24px',
      right: '-24px',
      height: '160px',
      background:
        'radial-gradient(ellipse at top left, var(--accent-softer), transparent 60%)',
      pointerEvents: 'none',
      zIndex: '-1',
    },
    '.page__header'
  );
  css.addClass('page__title', {
    fontSize: '28px',
    fontWeight: 700,
    margin: 0,
    letterSpacing: '-0.02em',
  });

  // ─── Buttons ───────────────────────────────────────────────────────────
  css.addClass('btn', {
    padding: '8px 16px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
    background: 'var(--bg-elevated)',
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--text)',
    transition: 'var(--transition)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
  });
  css.addPseudoClass(
    'hover',
    { borderColor: 'var(--border-strong)', background: 'var(--bg-hover)' },
    '.btn'
  );
  css.addClass('btn--primary', {
    background: 'var(--accent)',
    borderColor: 'transparent',
    color: 'var(--accent-fg)',
    boxShadow: '0 1px 2px rgba(110, 86, 207, 0.3)',
  });
  css.addPseudoClass(
    'hover',
    {
      background: 'var(--accent-hover)',
      transform: 'translateY(-1px)',
      boxShadow: '0 4px 12px rgba(110, 86, 207, 0.4)',
    },
    '.btn--primary'
  );
  // Success variant — used by the PAT created-banner's Copy button after a
  // successful clipboard write so the "Copied!" confirmation reads as a win
  // state at a glance.
  css.addClass('btn--success', {
    background: 'var(--success)',
    borderColor: 'transparent',
    color: '#ffffff',
    boxShadow: '0 1px 2px rgba(16, 185, 129, 0.3)',
  });
  css.addPseudoClass('hover', { background: 'var(--success-hover)', transform: 'translateY(-1px)' }, '.btn--success');
  // Danger variant — outlined destructive (Linear/Vercel style). Red on
  // translucent red so it reads as "this is permanent" without dominating.
  css.addClass('btn--danger', {
    background: 'var(--danger-soft)',
    borderColor: 'rgba(239, 68, 68, 0.3)',
    color: 'var(--danger)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'rgba(239, 68, 68, 0.22)', borderColor: 'rgba(239, 68, 68, 0.5)' },
    '.btn--danger'
  );
  css.addPseudoClass('disabled', { opacity: 0.5, cursor: 'not-allowed', transform: 'none' }, '.btn');
  // Small-button variants
  css.addClass('btn--sm', { padding: '4px 10px', fontSize: '12px', borderRadius: 'var(--radius-sm)' });
  css.addClass('btn--small', { padding: '4px 10px', fontSize: '12px', borderRadius: 'var(--radius-sm)' });

  css.addClass('muted', { color: 'var(--text-muted)', fontSize: '14px' });

  // ─── Forms ─────────────────────────────────────────────────────────────
  css.addClass('form', { display: 'flex', flexDirection: 'column', gap: '16px' });
  css.addClass('form__field', { display: 'flex', flexDirection: 'column', gap: '6px' });
  css.addClass('form__field label', {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-muted)',
  });
  css.addTag('label', { fontSize: '13px', fontWeight: 500, color: 'var(--text-muted)' });
  css.addTag('input, select, textarea', {
    padding: '8px 12px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    transition: 'border-color var(--transition), box-shadow var(--transition)',
  });
  // Focus ring — accent-tinted, replaces the browser default blue.
  css.addPseudoClass(
    'focus',
    { outline: 'none', borderColor: 'var(--accent)', boxShadow: 'var(--ring)' },
    'input, select, textarea'
  );
  // Placeholder text — dimmer than muted.
  css.addTag('::placeholder', { color: 'var(--text-subtle)' });
  css.addClass('form__error', {
    color: 'var(--danger)',
    fontSize: '13px',
    background: 'var(--danger-soft)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    margin: 0,
  });
  css.addClass('form__hint', {
    display: 'block',
    marginTop: '4px',
    fontSize: '12px',
    color: 'var(--text-subtle)',
  });
  css.addClass('form__inline-row', {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  });
  css.addClass('form__inline-row input', { flex: 1 });

  // ─── Auth (login page — split layout) ─────────────────────────────────
  // Root fills the viewport below the header. Two-column split on desktop:
  // left = brand panel (eyebrow + headline + mini terminal + trust badges),
  // right = auth card. On narrow viewports the brand panel hides and only
  // the card remains (don't try to cram the marketing pitch onto a phone).
  css.addClass('auth', {
    minHeight: 'calc(100vh - 100px)',
    display: 'flex',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: '32px',
    padding: '24px',
  });

  // ─── Brand panel (left) ──────────────────────────────────────────────
  // Subtle elevated surface with an accent glow at the top-left — gives the
  // panel depth without competing with the auth card on the right.
  css.addClass('auth__brand', {
    flex: '1 1 0',
    maxWidth: '640px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: '48px 40px',
    borderRadius: 'var(--radius-lg)',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    overflow: 'hidden',
  });
  // Accent radial glow — positioned absolutely so the inner content can sit
  // on top cleanly. Pointer-events: none so it never intercepts clicks.
  css.addPseudoElement(
    'before',
    {
      content: '""',
      position: 'absolute',
      top: '-160px',
      left: '-160px',
      width: '420px',
      height: '420px',
      borderRadius: '50%',
      background: 'radial-gradient(circle, var(--accent-softer) 0%, transparent 70%)',
      pointerEvents: 'none',
    },
    '.auth__brand'
  );
  css.addClass('auth__brand-inner', {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '20px',
    width: '100%',
    maxWidth: '420px',
  });
  css.addClass('auth__brand-eyebrow', {
    fontSize: '11px',
    fontWeight: 600,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--accent)',
    background: 'var(--accent-soft)',
    padding: '5px 12px',
    borderRadius: '999px',
  });
  css.addClass('auth__brand-title', {
    fontSize: 'clamp(32px, 4vw, 42px)',
    fontWeight: 700,
    margin: '0',
    lineHeight: 1.08,
    letterSpacing: '-0.03em',
    // Gradient text — text → accent — so the headline pops without a 2nd hue.
    backgroundImage: 'linear-gradient(135deg, var(--text) 30%, var(--accent))',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  });
  css.addClass('auth__brand-sub', {
    fontSize: '14px',
    color: 'var(--text-muted)',
    margin: '0',
    lineHeight: 1.6,
    maxWidth: '380px',
  });

  // ─── Mini terminal (dark in both themes — terminal convention) ───────
  // Same palette as .home__terminal and .logs__viewport for consistency.
  css.addClass('auth__terminal', {
    width: '100%',
    background: '#0c0c0c',
    borderRadius: 'var(--radius)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    boxShadow: 'var(--shadow-md)',
    overflow: 'hidden',
  });
  css.addClass('auth__terminal-bar', {
    display: 'flex',
    alignItems: 'center',
    gap: '7px',
    padding: '9px 12px',
    background: 'rgba(255, 255, 255, 0.04)',
    borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
  });
  css.addClass('auth__terminal-dot', {
    width: '10px',
    height: '10px',
    borderRadius: '50%',
    display: 'inline-block',
  });
  css.addClass('auth__terminal-dot--red', { background: '#ff5f57' });
  css.addClass('auth__terminal-dot--yellow', { background: '#febc2e' });
  css.addClass('auth__terminal-dot--green', { background: '#28c840' });
  css.addClass('auth__terminal-title', {
    marginLeft: 'auto',
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: '11px',
    fontFamily: 'var(--font-mono)',
  });
  css.addClass('auth__terminal-body', {
    padding: '14px 16px',
    fontFamily: 'var(--font-mono)',
    fontSize: '12.5px',
    lineHeight: 1.85,
    color: 'rgba(255, 255, 255, 0.85)',
  });
  css.addClass('auth__terminal-line', {
    display: 'flex',
    gap: '8px',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  });
  css.addClass('auth__terminal-line--success', { color: '#28c840' });
  css.addClass('auth__terminal-prompt', {
    color: 'rgba(255, 255, 255, 0.4)',
    userSelect: 'none',
  });
  css.addClass('auth__terminal-check', { color: '#28c840', fontWeight: 700 });
  css.addClass('auth__terminal-time', {
    marginLeft: 'auto',
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: '11px',
  });
  css.addClass('auth__terminal-url', {
    color: '#7dd3fc',
    textDecoration: 'underline',
    textDecorationColor: 'rgba(125, 211, 252, 0.4)',
  });

  // ─── Trust badges ────────────────────────────────────────────────────
  css.addClass('auth__trust', {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px 16px',
    marginTop: '4px',
  });
  css.addClass('auth__trust-item', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontWeight: 500,
  });
  // Check icon inside trust item — accent-coloured so it reads as a "benefit".
  css.addClass('auth__trust-item svg', { color: 'var(--success)' });

  // ─── Auth card (right) ───────────────────────────────────────────────
  css.addClass('auth__card-wrap', {
    flex: '0 0 440px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });
  css.addClass('auth__card', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '40px 36px',
    width: '100%',
    maxWidth: '400px',
    boxShadow: 'var(--shadow-md)',
  });

  // Logo mark + wordmark — sits above the form, establishes brand identity.
  css.addClass('auth__logo', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    marginBottom: '24px',
  });
  css.addClass('auth__logo-mark', { display: 'block' });
  css.addClass('auth__logo-text', {
    fontSize: '17px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    color: 'var(--text)',
  });

  css.addClass('auth__title', {
    fontSize: '22px',
    fontWeight: 700,
    margin: '0 0 6px',
    textAlign: 'center',
    letterSpacing: '-0.02em',
  });
  css.addClass('auth__subtitle', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    margin: '0 0 28px',
    textAlign: 'center',
    lineHeight: 1.5,
  });

  // ─── Provider buttons ────────────────────────────────────────────────
  // Slightly larger than the old default — these are the page's primary
  // action, so they need to feel substantial. Inline icon + label.
  css.addClass('auth__provider-btn', {
    width: '100%',
    padding: '11px 16px',
    justifyContent: 'center',
    gap: '10px',
    fontSize: '14px',
    fontWeight: 500,
    marginBottom: '10px',
    transition: 'var(--transition)',
  });
  // Last button in the list shouldn't add bottom spacing — keeps the footer
  // distance predictable regardless of provider count.
  css.addClass('auth__provider-btn:last-child', { marginBottom: '0' });
  // GitHub button — solid dark surface in both themes; reads as primary.
  css.addClass('auth__provider-btn--github', {
    background: 'var(--bg-hover)',
    borderColor: 'var(--border-strong)',
    color: 'var(--text)',
  });
  css.addPseudoClass(
    'hover',
    {
      background: 'var(--github-hover)',
      borderColor: 'var(--accent)',
      transform: 'translateY(-1px)',
      boxShadow: 'var(--shadow-sm)',
    },
    '.auth__provider-btn--github'
  );
  // Google button — standard surface; the 4-color icon carries the brand.
  css.addClass('auth__provider-btn--google', {
    background: 'var(--bg-elevated)',
    borderColor: 'var(--border)',
    color: 'var(--text)',
  });
  css.addPseudoClass(
    'hover',
    {
      background: 'var(--bg-hover)',
      borderColor: 'var(--accent)',
      transform: 'translateY(-1px)',
      boxShadow: 'var(--shadow-sm)',
    },
    '.auth__provider-btn--google'
  );
  // Visible focus ring for keyboard nav — same accent ring used across the app.
  css.addPseudoClass(
    'focus-visible',
    { outline: 'none', boxShadow: 'var(--ring)', borderColor: 'var(--accent)' },
    '.auth__provider-btn'
  );
  // Pending state — the clicked button shows a spinner and dims slightly.
  // Transform/boxShadow reset so the lift doesn't linger through the redirect.
  css.addClass('auth__provider-btn--pending', {
    cursor: 'progress',
    transform: 'none',
    boxShadow: 'none',
    opacity: '0.85',
  });
  css.addClass('auth__provider-btn:disabled', { cursor: 'progress' });
  css.addClass('auth__provider-label', { flex: '0 0 auto' });

  // CSS-only spinner — 14px ring with a 2px accent arc.
  css.addClass('auth__spinner', {
    width: '14px',
    height: '14px',
    borderRadius: '50%',
    border: '2px solid var(--border-strong)',
    borderTopColor: 'var(--accent)',
    display: 'inline-block',
    animation: 'wd-spin 0.7s linear infinite',
    flex: '0 0 auto',
  });

  css.addClass('auth__loading', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    textAlign: 'center',
    padding: '12px 0',
  });
  css.addClass('auth__footer', {
    marginTop: '20px',
    fontSize: '11px',
    color: 'var(--text-subtle)',
    textAlign: 'center',
  });

  // ─── Auth keyframes + responsive ─────────────────────────────────────
  css.keyframe('wd-spin', { to: { transform: 'rotate(360deg)' } });

  // Tablet & below — hide brand panel, center the card alone. The marketing
  // pitch isn't useful once the viewport can't show it side-by-side.
  css.mediaScreen('(max-width: 960px)', {
    '.auth': { padding: '24px 16px' },
    '.auth__brand': { display: 'none' },
    '.auth__card-wrap': { flex: '1 1 auto', maxWidth: '420px' },
  });

  // ─── Projects list ─────────────────────────────────────────────────────
  // Responsive grid: auto-fill + minmax → 1 col below ~620px, 2 on tablet,
  // 3 on desktop. No breakpoint soup.
  css.addClass('projects__grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '16px',
    alignItems: 'stretch',
  });

  // Stats strip — 4 cells above the toolbar. Each cell flexes equally.
  css.addClass('projects__stats', {
    display: 'flex',
    gap: '8px',
    marginBottom: '16px',
  });
  css.addClass('projects__stats-cell', {
    flex: '1 1 0',
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
    padding: '12px 16px',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    minWidth: 0,
  });
  css.addClass('projects__stats-value', {
    fontSize: '22px',
    fontWeight: 700,
    lineHeight: 1,
    fontVariantNumeric: 'tabular-nums',
  });
  css.addClass('projects__stats-label', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });

  // Toolbar — search input + 2 filter selects. Mirrors .audit-filters
  // flex-row pattern (existing elsewhere in the app).
  css.addClass('projects__toolbar', {
    display: 'flex',
    gap: '8px',
    marginBottom: '20px',
    flexWrap: 'wrap',
  });
  css.addClass('projects__search', {
    flex: '1 1 200px',
    minWidth: '200px',
    padding: '8px 12px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    color: 'var(--text)',
    fontSize: '14px',
    outline: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('focus', { borderColor: 'var(--accent)', boxShadow: 'var(--ring)' }, '.projects__search');
  css.addPseudoClass('placeholder', { color: 'var(--text-subtle)' }, '.projects__search');
  css.addClass('projects__filter', {
    padding: '8px 12px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    color: 'var(--text)',
    fontSize: '14px',
    cursor: 'pointer',
    outline: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('focus', { borderColor: 'var(--accent)', boxShadow: 'var(--ring)' }, '.projects__filter');

  // ─── Project card ────────────────────────────────────────────────────
  // Same hover-lift behavior as before, but internals restructured for
  // framework icon + status dot + URL pill + meta + domain badge.
  css.addClass('project-card', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '18px 20px',
    cursor: 'pointer',
    transition: 'var(--transition)',
    boxShadow: 'var(--shadow-sm)',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    minHeight: '180px',
  });
  css.addPseudoClass(
    'hover',
    {
      borderColor: 'var(--border-accent)',
      transform: 'translateY(-2px)',
      boxShadow: 'var(--shadow-md)',
    },
    '.project-card'
  );

  css.addClass('project-card__header', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  });
  css.addClass('project-card__icon', {
    flexShrink: 0,
    width: '28px',
    height: '28px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });
  css.addClass('project-card__name', {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text)',
    flex: '1 1 auto',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });

  // Status badge — dot + label, halo from .domain-list__dot pattern.
  // Dot color comes from --dot-color custom property set inline.
  css.addClass('project-card__status', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    flexShrink: 0,
  });
  css.addClass('project-card__status-dot', {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: 'var(--dot-color, var(--text-subtle))',
    boxShadow: '0 0 8px var(--dot-color, var(--text-subtle))',
  });
  css.addClass('project-card__status-label', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontWeight: 500,
  });
  // Spacer that preserves card height while latest deployment loads.
  css.addClass('project-card__status--pending', {
    width: '8px',
    height: '8px',
    flexShrink: 0,
  });

  // Stable URL pill — accent on accent-softer; clickable. Halts event
  // propagation so the parent card click (route push) doesn't fire.
  css.addClass('project-card__url', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '13px',
    color: 'var(--accent)',
    textDecoration: 'none',
    padding: '4px 8px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--accent-softer)',
    width: 'fit-content',
    maxWidth: '100%',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { background: 'var(--accent-soft)' }, '.project-card__url');
  css.addClass('project-card__url-text', {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: '200px',
  });
  css.addClass('project-card__url--pending', {
    color: 'var(--text-subtle)',
    background: 'transparent',
    padding: '4px 0',
  });

  // Meta row — provider/repo + relative time.
  css.addClass('project-card__meta', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    fontSize: '12px',
    color: 'var(--text-muted)',
  });
  css.addClass('project-card__source', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('project-card__time', {
    flexShrink: 0,
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
  });
  css.addClass('project-card__time--pending', { color: 'var(--text-subtle)' });

  // Footer — domain count badge. Empty footer reserves space so card
  // height doesn't jump when the badge appears/disappears.
  css.addClass('project-card__footer', { marginTop: 'auto' });
  css.addClass('project-card__footer--empty', { display: 'none' });
  css.addClass('project-card__domain-count', {
    display: 'inline-block',
    fontSize: '11px',
    fontWeight: 500,
    padding: '2px 8px',
    borderRadius: '999px',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });

  // ─── Empty state ─────────────────────────────────────────────────────
  css.addClass('projects__empty', {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    padding: '64px 24px',
    background: 'var(--bg-elevated)',
    border: '1px dashed var(--border-strong)',
    borderRadius: 'var(--radius-lg)',
    gap: '16px',
    color: 'var(--text-subtle)',
  });
  css.addClass('projects__empty-icon', {
    color: 'var(--text-subtle)',
  });
  css.addClass('projects__empty-title', {
    fontSize: '18px',
    fontWeight: 600,
    color: 'var(--text)',
  });
  css.addClass('projects__empty-sub', {
    fontSize: '14px',
    color: 'var(--text-muted)',
    maxWidth: '380px',
  });

  // Stats strip wraps to 2x2 below 600px (mobile). Toolbar wraps via its
  // own flexWrap rule above; grid drops to 1 col naturally via minmax.
  css.mediaScreen('(max-width: 600px)', {
    '.projects__stats': { flexWrap: 'wrap' },
    '.projects__stats-cell': { flex: '1 1 calc(50% - 4px)', minWidth: 0 },
  });

  // ─── Detail panel (project overview etc.) ──────────────────────────────
  css.addClass('detail', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '24px',
    marginBottom: '24px',
    boxShadow: 'var(--shadow-sm)',
  });
  css.addClass('detail__row', {
    display: 'flex',
    padding: '10px 0',
    borderBottom: '1px solid var(--border-subtle)',
    fontSize: '14px',
  });
  css.addClass('detail__label', {
    width: '140px',
    color: 'var(--text-muted)',
    flexShrink: 0,
  });
  css.addClass('detail__value', { color: 'var(--text)', wordBreak: 'break-all' });
  css.addClass('detail__section', { marginTop: '28px' });
  css.addClass('detail__heading', {
    fontSize: '15px',
    margin: '0 0 12px',
    fontWeight: 600,
    color: 'var(--text)',
  });

  css.addClass('page__header--compact', { marginBottom: '16px' });
  css.addPseudoClass('hover', { background: 'var(--bg-hover)' }, '.page__header--compact .btn');

  // ─── Env vars ──────────────────────────────────────────────────────────
  css.addClass('envvars', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('envvar__row', {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
  });
  // Build-scope variant — translucent amber so build-only vars read at a
  // glance without dominating the row.
  css.addClass('envvar__row--build', {
    background: 'var(--warning-soft)',
    border: '1px solid rgba(245, 158, 11, 0.2)',
    borderRadius: 'var(--radius-sm)',
    padding: '4px',
  });
  css.addClass('envvar__scope-toggle', {
    display: 'inline-flex',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    overflow: 'hidden',
  });
  css.addClass('envvar__scope', {
    padding: '4px 10px',
    fontSize: '12px',
    background: 'var(--bg-input)',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--text-muted)',
    transition: 'var(--transition)',
  });
  css.addClass('envvar__scope--active', {
    background: 'var(--accent)',
    color: 'var(--accent-fg)',
    fontWeight: 500,
  });
  css.addClass('envvar__input', {
    padding: '6px 10px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: '13px',
    background: 'var(--bg-input)',
    color: 'var(--text)',
  });
  css.addClass('envvar__key', {
    fontFamily: 'var(--font-mono)',
    width: '180px',
    flexShrink: 0,
  });
  css.addClass('envvar__value', { flex: 1, fontFamily: 'var(--font-mono)' });
  css.addClass('envvar__remove', {
    color: 'var(--danger)',
    borderColor: 'rgba(239, 68, 68, 0.3)',
    background: 'transparent',
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--danger-soft)', borderColor: 'var(--danger)' },
    '.envvar__remove'
  );
  css.addClass('envvar__actions', { marginTop: '12px' });
  css.addClass('envvar__success', {
    color: 'var(--success)',
    fontSize: '13px',
    background: 'var(--success-soft)',
    border: '1px solid rgba(16, 185, 129, 0.2)',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    margin: '8px 0 0',
  });

  // ─── Scripts tab ───────────────────────────────────────────────────────
  // Reuses .envvar__row / .envvar__input / .envvar__key for the editable
  // row layout; only the radio columns + header + skip-row need their own
  // classes.
  css.addClass('scripts__header', {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
    padding: '0 0 4px',
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontWeight: 500,
    borderBottom: '1px solid var(--border)',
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
  css.addClass('scripts__radio', { cursor: 'pointer', accentColor: 'var(--accent)' });
  css.addClass('scripts__name-input', { width: '180px' });
  css.addClass('scripts__skip-row', {
    marginTop: '4px',
    paddingTop: '8px',
    borderTop: '1px dashed var(--border)',
  });
  css.addClass('scripts__skip-label', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    fontStyle: 'italic',
  });

  // Read-only preview of detected scripts on the New project → Upload zip
  // form. Denser than the editable scripts list.
  css.addClass('scripts-preview', {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg)',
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
    borderBottom: '1px solid var(--border-subtle)',
  });
  css.addClass('scripts-preview__row:last-child', { borderBottom: 'none' });
  css.addClass('scripts-preview__name', {
    fontFamily: 'var(--font-mono)',
    color: 'var(--accent)',
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('scripts-preview__value', {
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-muted)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('scripts-preview--editable .scripts-preview__row', {
    display: 'flex',
    gap: '4px',
    alignItems: 'center',
    padding: '4px 6px',
    fontSize: '13px',
    borderBottom: '1px solid var(--border-subtle)',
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
    color: 'var(--text-muted)',
    fontWeight: 500,
    borderBottom: '1px solid var(--border)',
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
    fontFamily: 'var(--font-mono)',
  });
  css.addClass('scripts-preview__skip-row', {
    marginTop: '2px',
    paddingTop: '6px',
    borderTop: '1px dashed var(--border)',
    borderBottom: 'none',
  });
  css.addClass('scripts-preview__skip-label', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontStyle: 'italic',
  });

  // ─── Webhook ───────────────────────────────────────────────────────────
  css.addClass('webhook__card', {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '14px',
    marginTop: '8px',
    background: 'var(--bg)',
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
    color: 'var(--text-muted)',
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
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    wordBreak: 'break-all',
  });

  // ─── Custom domains (overview preview family: domain__*) ───────────────
  css.addClass('domain__list', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('domain__issuer-hint', {
    fontSize: '11px',
    color: 'var(--text-muted)',
    fontFamily: 'var(--font-mono)',
    background: 'var(--bg-input)',
    padding: '2px 8px',
    borderRadius: '4px',
    border: '1px solid var(--border)',
  });
  css.addClass('domain__row', {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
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
  css.addClass('domain__hostname', {
    fontWeight: 600,
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
  });
  css.addClass('domain__badges', { display: 'flex', gap: '6px', alignItems: 'center' });
  css.addClass('domain__add', { display: 'flex', gap: '8px', marginTop: '8px' });
  css.addClass('domain__input--flex', { flex: 1 });
  css.addClass('domain__verify-hint', {
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '8px 10px',
    fontSize: '12px',
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-muted)',
    wordBreak: 'break-all',
  });
  css.addClass('domain__error', { color: 'var(--danger)', fontSize: '12px' });
  css.addClass('domain__status', {
    fontSize: '11px',
    padding: '2px 8px',
    borderRadius: '10px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
  });
  // Translucent pills — colored text on soft-tinted bg.
  css.addClass('domain__status--pending', { background: 'var(--warning-soft)', color: 'var(--warning)' });
  css.addClass('domain__status--verified', { background: 'var(--success-soft)', color: 'var(--success)' });
  css.addClass('domain__status--failed', { background: 'var(--danger-soft)', color: 'var(--danger)' });
  css.addClass('domain__status--ready', { background: 'var(--info-soft)', color: 'var(--info)' });

  // ─── Custom domains (project Settings list family: domain-list__*) ─────
  css.addClass('domain-list', {
    listStyle: 'none',
    padding: 0,
    margin: '12px 0 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('domain-list__item', {
    padding: '12px 14px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg)',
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
  // Colored status dot before the hostname. Translucent halo so the dot
  // reads as a status indicator against the dark surface.
  css.addClass('domain-list__dot', {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: 'var(--text-subtle)',
    flexShrink: 0,
    boxShadow: '0 0 8px currentColor',
  });
  css.addClass('domain-list__dot--active', { background: 'var(--success)', color: 'var(--success)' });
  css.addClass('domain-list__dot--pending', { background: 'var(--warning)', color: 'var(--warning)' });
  css.addClass('domain-list__dot--failed', { background: 'var(--danger)', color: 'var(--danger)' });
  css.addClass('domain-list__hostname', {
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    fontWeight: 600,
    color: 'var(--text)',
  });
  css.addClass('domain-list__actions', {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
    marginLeft: 'auto',
  });
  css.addClass('domain-list__hint', { fontSize: '12px', color: 'var(--text-muted)' });

  css.addClass('badge--success', { background: 'var(--success-soft)', color: 'var(--success)' });
  css.addClass('badge--pending', { background: 'var(--warning-soft)', color: 'var(--warning)' });
  css.addClass('badge--error', { background: 'var(--danger-soft)', color: 'var(--danger)' });

  // ─── Diagnosis / probe panels (custom-domain troubleshooter) ───────────
  css.addClass('diagnosis', {
    marginTop: '8px',
    padding: '12px 14px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: '12px',
  });
  css.addClass('diagnosis--error', {
    background: 'var(--danger-soft)',
    borderColor: 'rgba(239, 68, 68, 0.2)',
    color: 'var(--danger)',
  });
  css.addClass('diagnosis__headline', {
    margin: '0 0 8px 0',
    fontWeight: 600,
    color: 'var(--text)',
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
  css.addClass('check--ok', { color: 'var(--success)' });
  css.addClass('check--bad', { color: 'var(--danger)' });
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
    color: 'var(--text-subtle)',
    wordBreak: 'break-all',
  });
  css.addClass('diagnosis__meta code', {
    background: 'var(--bg-input)',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
  });

  css.addClass('probe', {
    marginTop: '8px',
    padding: '12px 14px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: '12px',
  });
  css.addClass('probe--ok', {
    background: 'var(--success-soft)',
    borderColor: 'rgba(16, 185, 129, 0.2)',
  });
  css.addClass('probe--warn', {
    background: 'var(--warning-soft)',
    borderColor: 'rgba(245, 158, 11, 0.2)',
  });
  css.addClass('probe--bad', {
    background: 'var(--danger-soft)',
    borderColor: 'rgba(239, 68, 68, 0.2)',
  });
  css.addClass('probe--error', {
    background: 'var(--danger-soft)',
    borderColor: 'rgba(239, 68, 68, 0.2)',
    color: 'var(--danger)',
  });
  css.addClass('probe__headline', {
    margin: '0 0 8px 0',
    fontWeight: 600,
    color: 'var(--text)',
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
    background: 'var(--bg-input)',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
    wordBreak: 'break-all',
  });
  css.addClass('probe__meta', {
    margin: '0',
    fontSize: '11px',
    color: 'var(--text-subtle)',
  });
  css.addClass('probe__meta code', {
    background: 'var(--bg-input)',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '10px',
  });

  // ─── Deployments ───────────────────────────────────────────────────────
  css.addClass('deployment-list', { display: 'flex', flexDirection: 'column', gap: '8px' });
  css.addClass('deployment-card', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '14px',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { borderColor: 'var(--border-strong)' },
    '.deployment-card'
  );
  css.addClass('deployment-card__row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '4px',
  });
  css.addClass('deployment-card__meta', { fontSize: '12px', color: 'var(--text-muted)' });
  css.addClass('deployment-card__image', {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    color: 'var(--text-muted)',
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
    fontFamily: 'var(--font-mono)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '3px',
    padding: '1px 6px',
    color: 'var(--text-muted)',
  });
  css.addClass('deployment-card__commit-msg', {
    color: 'var(--text)',
    flex: '1 1 auto',
    minWidth: 0,
  });
  css.addClass('deployment-card__commit-author', {
    fontSize: '11px',
    color: 'var(--text-subtle)',
  });
  css.addClass('deployment-card__url', {
    display: 'inline-block',
    marginTop: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    background: 'var(--accent-soft)',
    border: '1px solid var(--border-accent)',
    borderRadius: '4px',
    color: 'var(--accent)',
    textDecoration: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'rgba(110, 86, 207, 0.22)', textDecoration: 'none' },
    '.deployment-card__url'
  );
  css.addClass('deployment-card__error', {
    marginTop: '6px',
    fontSize: '12px',
    color: 'var(--danger)',
    background: 'var(--danger-soft)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    padding: '6px 8px',
    borderRadius: '4px',
  });
  // Preview deploys — accent left border instead of purple (our accent IS
  // purple now, so use a complementary cyan-tinted stripe for contrast).
  css.addClass('deployment-card--preview', {
    borderLeft: '3px solid #22d3ee',
  });
  css.addClass('deployment-card__pr-badge', {
    display: 'inline-block',
    padding: '2px 6px',
    fontSize: '11px',
    fontWeight: '600',
    background: '#22d3ee',
    color: '#083344',
    borderRadius: '3px',
    marginRight: '6px',
  });

  // ─── Status pills ──────────────────────────────────────────────────────
  css.addClass('status', {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '12px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('status--queued', { background: 'var(--bg-hover)', color: 'var(--text-muted)' });
  css.addClass('status--building', { background: 'var(--warning-soft)', color: 'var(--warning)' });
  css.addClass('status--deploying', { background: 'var(--info-soft)', color: 'var(--info)' });
  css.addClass('status--ready', { background: 'var(--success-soft)', color: 'var(--success)' });
  css.addClass('status--failed', { background: 'var(--danger-soft)', color: 'var(--danger)' });
  css.addClass('status--destroyed', { background: 'var(--bg-hover)', color: 'var(--text-subtle)' });

  // ─── Logs (terminal) ───────────────────────────────────────────────────
  // Theme-aware: light surface in light mode, dark surface in dark mode.
  // Line numbers give orientation when scrolling through long builds.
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
  css.addClass('logs__title', { fontSize: '16px', margin: 0, fontWeight: 600 });
  css.addClass('logs__meta', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontFamily: 'var(--font-mono)',
  });

  // Context strip under the page header — status pill + sha + PR chip
  css.addClass('logs__context', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    margin: '-4px 0 16px',
  });
  css.addClass('logs__sha', {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    padding: '2px 8px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });
  css.addClass('logs__pr', {
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    fontWeight: 600,
    padding: '2px 8px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--accent-soft)',
    color: 'var(--accent)',
  });

  // Error banner — surfaces deployment.errorMessage above the log section
  css.addClass('logs__banner', {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    padding: '12px 14px',
    borderRadius: 'var(--radius)',
    marginBottom: '16px',
    fontSize: '13px',
    lineHeight: '1.5',
  });
  css.addClass('logs__banner--error', {
    background: 'var(--danger-soft)',
    border: '1px solid rgba(239, 68, 68, 0.25)',
    color: 'var(--danger)',
  });
  css.addClass('logs__banner-text', { flex: 1 });

  // Toolbar — sticky above the viewport, shows connection + actions
  css.addClass('logs__toolbar', {
    display: 'flex',
    flexDirection: 'column',
    gap: '0',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    overflow: 'hidden',
  });
  css.addClass('logs__conn', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '8px 12px',
    borderBottom: '1px solid var(--border)',
    background: 'var(--bg-hover)',
    flexShrink: 0,
  });
  css.addClass('logs__conn-text', {
    fontSize: '12px',
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-muted)',
    marginRight: 'auto',
    marginLeft: '4px',
  });

  // Viewport — theme-aware. Light in light mode (cream/off-white reads as
  // a notebook page), dark in dark mode (classic terminal).
  css.addClass('logs__viewport', {
    flex: 1,
    background: 'var(--bg-console)',
    color: 'var(--text-console)',
    borderRadius: '0',
    padding: '8px 0',
    overflowY: 'auto',
    fontFamily: 'var(--font-mono)',
    fontSize: '12.5px',
    lineHeight: '1.6',
    border: 'none',
    minHeight: '320px',
  });
  css.addClass('logs__line', {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
    padding: '1px 14px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  });
  css.addPseudoClass('hover', { background: 'var(--bg-hover)' }, '.logs__line');
  css.addClass('logs__line-num', {
    flexShrink: 0,
    width: '40px',
    textAlign: 'right',
    color: 'var(--text-subtle)',
    userSelect: 'none',
    fontSize: '11px',
    paddingTop: '1px',
  });
  css.addClass('logs__line-text', { flex: 1, minWidth: 0 });
  css.addClass('logs__line--error', {
    color: 'var(--danger)',
    background: 'var(--danger-soft)',
  });
  css.addClass('logs__line--meta', {
    color: 'var(--text-muted)',
    fontStyle: 'italic',
    background: 'var(--bg-hover)',
  });
  css.addClass('logs__empty', {
    padding: '32px 14px',
    color: 'var(--text-muted)',
    fontStyle: 'italic',
    textAlign: 'center',
  });
  css.addClass('logs__indicator', {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: 'var(--text-subtle)',
    verticalAlign: 'middle',
    flexShrink: 0,
  });
  css.addClass('logs__indicator--live', {
    background: 'var(--success)',
    animation: 'pulse 1.6s infinite',
    boxShadow: '0 0 8px var(--success)',
  });
  css.addClass('logs__indicator--ended', { background: 'var(--text-subtle)' });
  css.addClass('logs__indicator--error', { background: 'var(--danger)', boxShadow: '0 0 8px var(--danger)' });
  css.keyframe('pulse', {
    '0%': { opacity: 1 },
    '50%': { opacity: 0.35 },
    '100%': { opacity: 1 },
  });

  // ─── VCS token / notify / settings rows ────────────────────────────────
  css.addClass('vcs-token', {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '14px',
  });
  css.addClass('vcs-token__row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('vcs-token__status', { fontSize: '13px', color: 'var(--text-muted)' });
  css.addClass('vcs-token__status--ok', { color: 'var(--success)' });
  css.addClass('vcs-token__input', {
    flex: '1',
    minWidth: '240px',
    padding: '8px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
  });

  css.addClass('notify', {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '14px',
  });
  css.addClass('notify__summary', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    marginBottom: '8px',
  });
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
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  });

  css.addClass('settings', {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '14px',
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
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    fontSize: '14px',
  });
  css.addClass('settings__input--name', { flex: '1', minWidth: '180px' });
  css.addClass('settings__input--framework', { flex: '0 0 140px' });
  css.addClass('settings__input--repo', {
    flex: '2',
    minWidth: '220px',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  });
  css.addClass('settings__input--branch', {
    flex: '0 0 160px',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  });

  // ─── Generic panels + badges ───────────────────────────────────────────
  css.addClass('panel', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '24px',
    marginBottom: '24px',
    boxShadow: 'var(--shadow-sm)',
  });
  css.addClass('panel__title', {
    fontSize: '15px',
    margin: '0 0 14px',
    fontWeight: 600,
    color: 'var(--text)',
  });

  css.addClass('badge', {
    display: 'inline-block',
    padding: '2px 8px',
    fontSize: '11px',
    fontWeight: 600,
    borderRadius: '10px',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('badge--admin', { background: 'var(--warning-soft)', color: 'var(--warning)' });
  css.addClass('badge--ok', { background: 'var(--success-soft)', color: 'var(--success)' });
  css.addClass('badge--muted', { background: 'var(--bg-hover)', color: 'var(--text-subtle)' });

  css.addClass('avatar', {
    borderRadius: '50%',
    verticalAlign: 'middle',
    border: '1px solid var(--border)',
  });
  css.addClass('avatar--sm', { width: '22px', height: '22px' });

  // ─── Header user block ─────────────────────────────────────────────────
  css.addClass('header__user', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  });
  // Wrapper around the auth slot (sign-in link / pending dots / user block).
  // Needed because Elit's reactive() locks its root tag — we always render
  // a <div> here and let only the children swap. margin-left:auto pushes
  // the account area to the far right of the header nav, and the left
  // border + padding create a clear visual divider between site nav links
  // (Home/Projects/…) and the user account area (username + sign out).
  css.addClass('header__user-slot', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    paddingLeft: '12px',
    borderLeft: '1px solid var(--border-subtle)',
  });
  css.addClass('header__user--pending', { color: 'var(--text-subtle)', fontSize: '13px' });
  css.addClass('header__username', {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text)',
  });

  // ─── Header theme toggle ───────────────────────────────────────────────
  // Sun/moon icon button. Rendered as a top-level sibling reactive in the
  // nav (NOT nested inside the auth.user reactive — Elit's reactive() doesn't
  // propagate updates to reactives nested in another reactive's callback;
  // see Header.ts comments). Sits immediately before .header__user-slot so
  // the user-slot's left border still serves as a divider between the theme
  // control and the account area. margin-left:auto on THIS slot pushes the
  // whole right group (toggle + user) to the far right of the header nav.
  css.addClass('header__theme-slot', {
    display: 'inline-flex',
    alignItems: 'center',
    marginLeft: 'auto',
  });
  css.addClass('header__theme-toggle', {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '28px',
    height: '28px',
    padding: '0',
    cursor: 'pointer',
    background: 'transparent',
    border: '1px solid transparent',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-muted)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { color: 'var(--text)', background: 'var(--bg-hover)' }, '.header__theme-toggle');
  css.addPseudoClass('focus', { outline: 'none', boxShadow: 'var(--ring)' }, '.header__theme-toggle');
  // SVG stroke uses currentColor so the icon inherits the toggle's text color
  // (muted by default, full text on hover).
  css.addTag('.header__theme-toggle svg', { width: '16px', height: '16px' });

  css.addClass('form__success', {
    color: 'var(--success)',
    fontSize: '13px',
    background: 'var(--success-soft)',
    border: '1px solid rgba(16, 185, 129, 0.2)',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    margin: '0',
  });

  // ─── Invitations list ──────────────────────────────────────────────────
  css.addClass('invite-list', {
    listStyle: 'none',
    padding: 0,
    margin: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('invite-item', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '12px 14px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { borderColor: 'var(--accent)' }, '.invite-item');
  css.addClass('invite-item__actions', { display: 'flex', gap: '6px' });

  // ─── PAT list ──────────────────────────────────────────────────────────
  css.addClass('pat-list', {
    listStyle: 'none',
    padding: 0,
    margin: '12px 0 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  });
  css.addClass('pat-item', {
    padding: '12px 14px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: '13px',
    background: 'var(--bg)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { borderColor: 'var(--accent)' }, '.pat-item');
  css.addClass('pat-item__view', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('pat-item__edit', {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  });
  css.addClass('pat-item__edit-actions', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('pat-item__actions', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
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
  // Translucent tints per scope so they're scannable without solid color
  // noise on dark surfaces.
  css.addClass('pat-scope-badge--read', {
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
    borderColor: 'var(--border)',
  });
  css.addClass('pat-scope-badge--deploy', {
    background: 'var(--info-soft)',
    color: 'var(--info)',
    borderColor: 'rgba(59, 130, 246, 0.2)',
  });
  css.addClass('pat-scope-badge--write', {
    background: 'var(--warning-soft)',
    color: 'var(--warning)',
    borderColor: 'rgba(245, 158, 11, 0.2)',
  });
  css.addClass('pat-scope-badge--admin', {
    background: 'var(--danger-soft)',
    color: 'var(--danger)',
    borderColor: 'rgba(239, 68, 68, 0.2)',
  });
  css.addClass('pat-created', {
    background: 'var(--accent-softer)',
    border: '1px solid var(--border-accent)',
    borderRadius: 'var(--radius-sm)',
    padding: '14px',
    marginBottom: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    alignItems: 'flex-start',
  });
  css.addClass('pat-created__value', {
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    background: 'var(--bg)',
    padding: '8px 10px',
    borderRadius: '4px',
    border: '1px solid var(--border)',
    wordBreak: 'break-all',
    width: '100%',
    boxSizing: 'border-box',
    color: 'var(--text)',
  });
  css.addClass('pat-created__actions', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('pat-form', {
    marginTop: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    alignItems: 'stretch',
  });
  css.addClass('pat-form input[type="text"]', { flex: '1', minWidth: '200px' });

  // ─── Cloudflare accounts ───────────────────────────────────────────────
  css.addClass('cf-form', {
    marginTop: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    alignItems: 'stretch',
  });
  css.addClass('cf-form input[type="password"]', { flex: '1', minWidth: '200px' });
  css.addClass('cf-form input[type="text"]', { flex: '1', minWidth: '200px' });
  css.addClass('cf-adopt-toggle', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    cursor: 'pointer',
    color: 'var(--text-muted)',
  });
  css.addClass('cf-adopt-fields', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '12px 14px',
    marginLeft: '8px',
    borderLeft: '2px solid var(--border-accent)',
    background: 'var(--accent-softer)',
    borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
  });
  css.addClass('cf-adopt-fields input[type="text"]', { flex: '1', minWidth: '200px' });
  css.addClass('cf-adopt-fields input[type="password"]', { flex: '1', minWidth: '200px' });
  css.addClass('cf-rotate-btn', {
    alignSelf: 'flex-start',
    padding: '4px 10px',
    fontSize: '12px',
    marginTop: '2px',
  });
  css.addClass('cf-rotate-hint', {
    fontSize: '11px',
    margin: '0',
    color: 'var(--text-subtle)',
  });
  css.addClass('cf-rotate-success', {
    margin: '4px 0 0 0',
    padding: '10px 12px',
    fontSize: '12px',
    background: 'var(--success-soft)',
    border: '1px solid rgba(16, 185, 129, 0.2)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--success)',
  });
  css.addClass('cf-rotate-success code', {
    background: 'rgba(16, 185, 129, 0.15)',
    padding: '1px 4px',
    borderRadius: '3px',
    fontSize: '11px',
    wordBreak: 'break-all',
  });
  css.addClass('cf-platform-default', {
    padding: '12px 14px',
    background: 'var(--accent-softer)',
    border: '1px solid var(--border-accent)',
    borderRadius: 'var(--radius-sm)',
    marginBottom: '12px',
    wordBreak: 'break-all',
    color: 'var(--text)',
  });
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
    padding: '14px 0',
    borderBottom: '1px solid var(--border-subtle)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { borderBottomColor: 'var(--accent)' }, '.cf-account-row');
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
    color: 'var(--text-muted)',
  });
  css.addClass('cf-account-row__actions', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexShrink: '0',
  });
  css.addClass('cf-account-row__edit-actions', {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
  });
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
    color: 'var(--text-muted)',
  });
  css.addClass('cf-account-edit__hint', {
    fontWeight: '400',
    fontSize: '11px',
    color: 'var(--text-subtle)',
  });
  css.addClass('cf-account-edit__input', {
    width: '100%',
    padding: '6px 10px',
    fontSize: '13px',
    fontFamily: 'var(--font-mono)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    minWidth: '0',
  });
  css.addClass('cf-summary', {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '12px 14px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
  });
  css.addClass('cf-summary p', { margin: '0', wordBreak: 'break-all' });
  css.addClass('pat-scopes', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '12px 14px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
  });
  css.addClass('pat-scopes__label', {
    margin: '0',
    fontSize: '12px',
    color: 'var(--text-muted)',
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
    color: 'var(--text-muted)',
    cursor: 'pointer',
  });
  // Checkboxes — accent-tinted to match the theme instead of default blue.
  css.addTag('input[type="checkbox"]', { accentColor: 'var(--accent)' });
  css.addTag('input[type="radio"]', { accentColor: 'var(--accent)' });

  css.addClass('claim-form', {
    display: 'flex',
    gap: '8px',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    marginTop: '8px',
  });

  // ─── Users / members tables ────────────────────────────────────────────
  css.addClass('users-table', {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  });
  css.addClass('users-table th', {
    padding: '10px 12px',
    textAlign: 'left',
    borderBottom: '1px solid var(--border)',
    fontSize: '12px',
    textTransform: 'uppercase',
    color: 'var(--text-subtle)',
    fontWeight: 600,
    letterSpacing: '0.04em',
  });
  css.addClass('users-table td', {
    padding: '10px 12px',
    borderBottom: '1px solid var(--border-subtle)',
    verticalAlign: 'middle',
    color: 'var(--text)',
  });
  css.addPseudoClass('hover', { background: 'var(--bg-hover)' }, '.users-table tbody tr');
  css.addClass('users-table__identity', { display: 'flex', alignItems: 'center', gap: '8px' });
  css.addClass('users-table__actions', { display: 'flex', gap: '6px' });

  css.addClass('member-list', {
    listStyle: 'none',
    padding: 0,
    margin: '12px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  });
  css.addClass('member-item', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 12px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: '13px',
    background: 'var(--bg)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { borderColor: 'var(--border-strong)' }, '.member-item');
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

  // ─── Audit log ─────────────────────────────────────────────────────────
  // `.audit-filters` sits inside a `.project-section` card now — keep the
  // flex row layout but drop the double-stacked card styling (bg/border/
  // padding/radius) that pre-dated the redesign.
  css.addClass('audit-filters', {
    display: 'flex',
    gap: '12px',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
  });
  css.addClass('audit-filters__label', {
    fontSize: '12px',
    color: 'var(--text-subtle)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    marginBottom: '4px',
    display: 'block',
  });
  css.addClass('audit-filters__apply', { flexShrink: 0 });

  css.addClass('audit-table', {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  });
  css.addClass('audit-table th', {
    padding: '10px 12px',
    textAlign: 'left',
    borderBottom: '1px solid var(--border)',
    fontSize: '12px',
    textTransform: 'uppercase',
    color: 'var(--text-subtle)',
    fontWeight: 600,
    letterSpacing: '0.04em',
  });
  css.addClass('audit-table td', {
    padding: '10px 12px',
    borderBottom: '1px solid var(--border-subtle)',
    verticalAlign: 'middle',
    color: 'var(--text)',
  });
  css.addPseudoClass('hover', { background: 'var(--bg-hover)' }, '.audit-table tbody tr');
  css.addClass('audit-cell__time', {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    color: 'var(--text-muted)',
    whiteSpace: 'nowrap',
  });
  css.addClass('audit-cell__ip', {
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    color: 'var(--text-subtle)',
  });
  css.addClass('audit-target', {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  });

  css.addClass('action-badge', {
    display: 'inline-block',
    padding: '2px 8px',
    fontSize: '11px',
    fontWeight: 600,
    borderRadius: '10px',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
    fontFamily: 'var(--font-mono)',
    whiteSpace: 'nowrap',
  });
  css.addClass('action-badge--create', { background: 'var(--success-soft)', color: 'var(--success)' });
  css.addClass('action-badge--destructive', {
    background: 'var(--danger-soft)',
    color: 'var(--danger)',
  });
  css.addClass('action-badge--muted', { background: 'var(--bg-hover)', color: 'var(--text-subtle)' });

  css.addClass('audit-loadmore', { marginTop: '16px', textAlign: 'center' });

  // ─── Project shell ─────────────────────────────────────────────────────
  css.addClass('project-shell', {
    display: 'flex',
    gap: '32px',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '32px 24px',
    alignItems: 'flex-start',
  });
  css.addClass('project-sidebar', {
    width: '220px',
    flexShrink: 0,
    position: 'sticky',
    top: '80px',
  });
  css.addClass('project-sidebar__header', {
    fontSize: '14px',
    fontWeight: 600,
    padding: '10px 12px',
    borderBottom: '1px solid var(--border)',
    marginBottom: '12px',
    wordBreak: 'break-word',
    color: 'var(--text)',
  });
  css.addClass('project-sidebar__nav', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  });
  css.addClass('project-sidebar__link', {
    display: 'block',
    padding: '8px 12px',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-muted)',
    fontSize: '14px',
    textDecoration: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--bg-hover)', color: 'var(--text)', textDecoration: 'none' },
    '.project-sidebar__link'
  );
  css.addClass('project-sidebar__link--active', {
    background: 'var(--accent-soft)',
    color: 'var(--accent)',
    fontWeight: 500,
  });
  css.addClass('project-content', { flex: 1, minWidth: 0 });

  // ─── Project Overview page (hero + info grid + sections) ──────────────
  // Single source of truth for the new Overview layout. Distinct from the
  // .project-card family on the /projects grid (those are list cells;
  // these are dashboard panels inside a detail page).

  // Hero — the identity panel at the top. Padded elevated surface so it
  // reads as the page's "masthead." Flex column: top identity row,
  // URL row, actions row.
  css.addClass('project-hero', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '24px',
    marginBottom: '24px',
    boxShadow: 'var(--shadow-sm)',
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  });
  css.addClass('project-hero__top', {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '16px',
    flexWrap: 'wrap',
  });
  // Icon tile — slightly larger than the list-card tile, accent-tinted bg
  // so it reads as a "logo" for the project.
  css.addClass('project-hero__icon', {
    flexShrink: 0,
    width: '48px',
    height: '48px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius)',
    background: 'var(--bg-hover)',
    color: 'var(--text)',
  });
  css.addClass('project-hero__id', {
    flex: '1 1 auto',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('project-hero__name', {
    fontSize: '24px',
    fontWeight: 700,
    color: 'var(--text)',
    margin: 0,
    lineHeight: 1.2,
    wordBreak: 'break-word',
  });
  css.addClass('project-hero__subtitle', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    color: 'var(--text-muted)',
    flexWrap: 'wrap',
  });
  css.addClass('project-hero__branch', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    padding: '2px 8px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
  });
  // Status placeholder when no deploys yet — keeps the right column from
  // collapsing on fresh projects.
  css.addClass('project-hero__status--none', {
    fontSize: '12px',
    color: 'var(--text-subtle)',
    flexShrink: 0,
    alignSelf: 'center',
  });

  // URL row — pill link + copy button.
  css.addClass('project-hero__url-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('project-hero__url', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '14px',
    color: 'var(--accent)',
    textDecoration: 'none',
    padding: '8px 12px',
    borderRadius: 'var(--radius)',
    background: 'var(--accent-softer)',
    border: '1px solid var(--border-accent)',
    maxWidth: '100%',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--accent-soft)', textDecoration: 'none' },
    '.project-hero__url',
  );
  css.addClass('project-hero__url-text', {
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: '320px',
  });
  css.addClass('project-hero__url--pending', {
    color: 'var(--text-subtle)',
    background: 'transparent',
    border: '1px dashed var(--border)',
    fontStyle: 'italic',
  });
  css.addClass('project-hero__copy', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    background: 'var(--bg-input)',
    color: 'var(--text-muted)',
    border: '1px solid var(--border)',
    flexShrink: 0,
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--bg-hover)', color: 'var(--text)' },
    '.project-hero__copy',
  );
  css.addClass('project-hero__copy--done', {
    background: 'var(--success-soft)',
    color: 'var(--success)',
    borderColor: 'rgba(34, 197, 94, 0.3)',
  });

  // Actions row — primary Visit URL + secondary Redeploy + View Logs.
  css.addClass('project-hero__actions', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });

  // ─── Quick info grid ────────────────────────────────────────────────
  // Responsive auto-fit — collapses to 2 cols on tablet, 1 col on mobile
  // without breakpoint soup (same trick as .projects__grid).
  css.addClass('project-info-grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
    gap: '12px',
    marginBottom: '24px',
  });
  css.addClass('project-info-card', {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '14px 16px',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    transition: 'var(--transition)',
  });
  css.addClass('project-info-card__icon', {
    flexShrink: 0,
    width: '32px',
    height: '32px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });
  css.addClass('project-info-card__body', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    minWidth: 0,
  });
  css.addClass('project-info-card__label', {
    fontSize: '11px',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    fontWeight: 500,
  });
  css.addClass('project-info-card__value', {
    fontSize: '14px',
    color: 'var(--text)',
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });

  // ─── Section panels (shared by Recent deps / Domains / Danger) ──────
  css.addClass('project-section', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '20px',
    marginBottom: '20px',
  });
  css.addClass('project-section__head', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '12px',
    gap: '12px',
  });
  css.addClass('project-section__title', {
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--text)',
    margin: 0,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('project-section__sub', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    margin: 0,
    marginBottom: '12px',
    lineHeight: 1.5,
  });
  css.addClass('project-section__link', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    fontSize: '12px',
    color: 'var(--accent)',
    textDecoration: 'none',
    fontWeight: 500,
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { textDecoration: 'underline' },
    '.project-section__link',
  );
  css.addClass('project-section__empty', {
    fontSize: '13px',
    color: 'var(--text-subtle)',
    margin: 0,
    padding: '12px 0',
  });

  // ─── Recent deployments preview list ────────────────────────────────
  css.addClass('project-dep-list', {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('project-dep-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    textDecoration: 'none',
    color: 'var(--text)',
    transition: 'var(--transition)',
    border: '1px solid transparent',
    cursor: 'pointer',
  });
  css.addPseudoClass(
    'hover',
    {
      background: 'var(--bg-hover)',
      borderColor: 'var(--border)',
      textDecoration: 'none',
    },
    '.project-dep-row',
  );
  css.addClass('project-dep-row__dot', {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: 'var(--dot-color, var(--text-subtle))',
    boxShadow: '0 0 8px var(--dot-color, var(--text-subtle))',
    flexShrink: 0,
  });
  // Tiny spinner shown next to the dot for active deploys. Uses the same
  // wd-spin keyframe as the rest of the app.
  css.addClass('project-dep-row__spinner', {
    display: 'inline-block',
    width: '10px',
    height: '10px',
    border: '1.5px solid var(--text-subtle)',
    borderTopColor: 'var(--text)',
    borderRadius: '50%',
    animation: 'wd-spin 0.7s linear infinite',
    flexShrink: 0,
  });
  css.addClass('project-dep-row__msg', {
    flex: '1 1 auto',
    minWidth: 0,
    fontSize: '13px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('project-dep-row__sha', {
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '3px',
    padding: '1px 6px',
    color: 'var(--text-muted)',
    flexShrink: 0,
  });
  css.addClass('project-dep-row__time', {
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    color: 'var(--text-muted)',
    flexShrink: 0,
  });

  // ─── Custom domains preview ────────────────────────────────────────
  css.addClass('project-domain-list', {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('project-domain-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
  });
  css.addClass('project-domain-row__host', {
    flex: '1 1 auto',
    minWidth: 0,
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    color: 'var(--text)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('project-domain-row__error', {
    fontSize: '11px',
    color: 'var(--danger)',
    maxWidth: '300px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });

  // Danger zone — muted border to keep it present but unobtrusive.
  css.addClass('project-danger', {
    borderColor: 'rgba(239, 68, 68, 0.2)',
  });

  // ─── Responsive: hero collapses nicely on narrow viewports ─────────
  css.mediaScreen('(max-width: 640px)', {
    '.project-hero__top': { flexDirection: 'column', alignItems: 'flex-start' },
    '.project-hero__icon': { width: '40px', height: '40px' },
    '.project-hero__name': { fontSize: '20px' },
    '.project-info-grid': { gridTemplateColumns: '1fr' },
    '.project-dep-row__msg': { minWidth: '120px' },
    '.project-domain-row__error': { display: 'none' },
  });

  // ─── Project sub-pages (Deployments/Members/EnvVars/Scripts/Webhook/ ───
  //    PreviewDeploys/Notifications/Settings) — shared header + section
  //    vocabulary. Brings the 8 sub-pages into the Overview design language.
  //    See components/ProjectSection.ts for the consumers.

  // Per-page masthead — icon tile + title + subtitle + right-aligned action
  // slot. Smaller than the Overview hero (which gets the 48px icon + 24px
  // name); sub-pages are second-level so they read as children of the hero.
  css.addClass('project-page-header', {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
    marginBottom: '24px',
    flexWrap: 'wrap',
  });
  css.addClass('project-page-header__icon', {
    flexShrink: 0,
    width: '36px',
    height: '36px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius)',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });
  css.addClass('project-page-header__text', {
    flex: '1 1 auto',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  });
  css.addClass('project-page-header__title', {
    fontSize: '20px',
    fontWeight: 700,
    color: 'var(--text)',
    margin: 0,
    letterSpacing: '-0.01em',
    lineHeight: 1.2,
  });
  css.addClass('project-page-header__sub', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    margin: 0,
  });
  css.addClass('project-page-header__actions', {
    display: 'flex',
    gap: '8px',
    flexShrink: 0,
    flexWrap: 'wrap',
  });

  // Section card extensions — the base .project-section class lives above
  // (defined in the Overview batch). Here we add the heading column (title +
  // optional subtitle) and the danger variant used for Delete project cards.
  css.addClass('project-section__heading', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    minWidth: 0,
    flex: 1,
  });
  css.addClass('project-section--danger', {
    borderColor: 'rgba(239, 68, 68, 0.3)',
    background: 'var(--danger-soft)',
  });

  // ─── Members page ──────────────────────────────────────────────────────
  // Member cards in a responsive grid (1 col mobile → 2 col tablet → 3 col
  // wide desktop). Each card carries avatar + identity + role + joined time
  // + (for owners) remove button.
  css.addClass('member-grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '12px',
  });
  css.addClass('member-card', {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '14px 16px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { borderColor: 'var(--border-accent)' }, '.member-card');
  css.addClass('member-card__top', {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  });
  // Avatar — 32px round. Fallback tile shows the user's initial when no
  // avatarUrl is set; same shape either way so card height stays stable.
  css.addClass('member-card__avatar', {
    flexShrink: 0,
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    objectFit: 'cover',
    background: 'var(--bg-hover)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-muted)',
    fontSize: '13px',
    fontWeight: 600,
  });
  css.addClass('member-card__identity', {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '1px',
  });
  css.addClass('member-card__name', {
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--text)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('member-card__username', {
    fontSize: '12px',
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-muted)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('member-card__meta', {
    fontSize: '11px',
    color: 'var(--text-subtle)',
    fontFamily: 'var(--font-mono)',
  });
  css.addClass('member-card__actions', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginTop: 'auto',
  });
  // Role pill — what non-managers see. Managers get a <select> instead
  // (existing .form__select styling); both shapes occupy the same slot so
  // card layout doesn't shift between viewer roles.
  css.addClass('member-card__role', {
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    padding: '3px 10px',
    borderRadius: '999px',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
  });
  css.addClass('member-invite', {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
  });
  css.addClass('member-invite__field', {
    flex: '1 1 200px',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  });
  css.addClass('member-invite__label', {
    fontSize: '11px',
    fontWeight: 600,
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });

  // ─── Env vars page ─────────────────────────────────────────────────────
  // Each var renders as a flex row: key input | value input | scope toggle
  // | reveal | remove. Build-scope rows get a left accent stripe so the
  // scope distribution is scannable at a glance.
  css.addClass('envvar-list', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('envvar-card', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 12px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    transition: 'var(--transition)',
  });
  css.addClass('envvar-card--build', {
    borderLeft: '3px solid var(--accent)',
  });
  css.addClass('envvar-card__key', {
    flex: '0 1 200px',
    minWidth: 0,
  });
  css.addClass('envvar-card__value', {
    flex: 1,
    minWidth: 0,
  });
  css.addClass('envvar-card__actions', {
    display: 'flex',
    gap: '4px',
    flexShrink: 0,
  });
  // Hint block under section title — small muted helper explaining scopes.
  css.addClass('form__hint', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    background: 'var(--bg-hover)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '10px 12px',
    margin: '0 0 12px',
    lineHeight: 1.5,
  });

  // ─── Scripts page ──────────────────────────────────────────────────────
  // Refinement of the existing .scripts__col family. The header row gets a
  // subtle bottom border so it reads as a table header; the row hover
  // matches .project-dep-row for visual consistency.
  css.addClass('scripts-table', {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });
  css.addClass('scripts-table__head', {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
    padding: '6px 12px',
    borderBottom: '1px solid var(--border-subtle)',
  });
  css.addClass('scripts-table__row', {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  });

  // ─── Webhook page ──────────────────────────────────────────────────────
  // Refinement of the existing .webhook__field family. The label/value row
  // now reads as a definition list — 180px label column, then mono value
  // with inline action buttons (Copy/Reveal) right-aligned.
  css.addClass('webhook-field', {
    display: 'flex',
    gap: '16px',
    alignItems: 'center',
    padding: '12px 0',
    borderBottom: '1px solid var(--border-subtle)',
  });
  css.addClass('webhook-field:last-child', {
    borderBottom: 'none',
  });
  css.addClass('webhook-field__label', {
    flexShrink: 0,
    width: '160px',
    fontSize: '11px',
    fontWeight: 600,
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  });
  css.addClass('webhook-field__value', {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    color: 'var(--text)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('webhook-field__text', {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('webhook-field__actions', {
    display: 'flex',
    gap: '4px',
    flexShrink: 0,
  });
  css.addClass('webhook-events', {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  });
  css.addClass('webhook-events__pill', {
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: '11px',
    fontFamily: 'var(--font-mono)',
    padding: '2px 8px',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    color: 'var(--text-muted)',
  });

  // ─── Preview Deploys (VCS token) page ──────────────────────────────────
  // Replaces the legacy .vcs-token* family. Status pill at the top, then a
  // row with the password input + Save/Remove buttons, then the scope hint.
  css.addClass('token-card', {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  });
  css.addClass('token-card__row', {
    display: 'flex',
    gap: '8px',
    alignItems: 'stretch',
    flexWrap: 'wrap',
  });
  css.addClass('token-card__input', {
    flex: 1,
    minWidth: '220px',
    fontFamily: 'var(--font-mono)',
  });
  css.addClass('token-card__hint', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    margin: 0,
    lineHeight: 1.5,
  });
  // Bullet list used in the "How previews work" section.
  css.addClass('info-list', {
    margin: 0,
    paddingLeft: '20px',
    color: 'var(--text-muted)',
    fontSize: '13px',
    lineHeight: 1.6,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  });

  // ─── Notifications page ────────────────────────────────────────────────
  // Two channel cards in a grid (Slack + Discord). Each card carries the
  // brand icon, a status pill (Configured / Not configured), the URL input,
  // and a per-card Save button so users don't have to retype the other URL.
  css.addClass('notify-grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: '12px',
  });
  css.addClass('notify-card', {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '16px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
  });
  css.addClass('notify-card__head', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  });
  css.addClass('notify-card__brand', {
    flexShrink: 0,
    width: '28px',
    height: '28px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius-sm)',
  });
  css.addClass('notify-card__name', {
    flex: 1,
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--text)',
  });
  css.addClass('notify-card__input', {
    width: '100%',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  });
  css.addClass('notify-card__actions', {
    display: 'flex',
    gap: '6px',
  });
  // Read-only pill list of events that fire notifications.
  css.addClass('notify-events', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });
  css.addClass('notify-events__row', {
    display: 'flex',
    alignItems: 'baseline',
    gap: '10px',
    padding: '8px 0',
    borderBottom: '1px solid var(--border-subtle)',
  });
  css.addClass('notify-events__pill', {
    flexShrink: 0,
    display: 'inline-flex',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    padding: '3px 10px',
    borderRadius: '999px',
    background: 'var(--bg-hover)',
    color: 'var(--text-muted)',
    fontFamily: 'var(--font-mono)',
  });
  css.addClass('notify-events__desc', {
    fontSize: '13px',
    color: 'var(--text-muted)',
  });

  // ─── Danger zone (Settings) ───────────────────────────────────────────
  // The destructive-action card. Red border + tinted bg (via the
  // .project-section--danger modifier) plus a destructive CTA on the right.
  css.addClass('danger-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    flexWrap: 'wrap',
  });
  css.addClass('danger-row__text', {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    fontSize: '13px',
    color: 'var(--text-muted)',
    lineHeight: 1.5,
  });

  // ─── Responsive: sub-pages collapse on narrow viewports ──────────────
  css.mediaScreen('(max-width: 640px)', {
    '.project-page-header': { flexWrap: 'wrap' },
    '.project-page-header__actions': { width: '100%' },
    '.member-grid': { gridTemplateColumns: '1fr' },
    '.envvar-card': { flexWrap: 'wrap' },
    '.envvar-card__value': { flex: '1 1 100%' },
    '.envvar-card__actions': { width: '100%', justifyContent: 'flex-end' },
    '.notify-grid': { gridTemplateColumns: '1fr' },
    '.webhook-field': { flexDirection: 'column', alignItems: 'flex-start' },
    '.webhook-field__label': { width: 'auto' },
    '.webhook-field__value': { width: '100%' },
  });

  // ─── Settings shell ────────────────────────────────────────────────────
  css.addClass('settings-shell', {
    display: 'flex',
    gap: '32px',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '32px 24px',
    alignItems: 'flex-start',
  });
  css.addClass('settings-sidebar', {
    width: '220px',
    flexShrink: 0,
    position: 'sticky',
    top: '80px',
  });
  css.addClass('settings-sidebar__header', {
    fontSize: '14px',
    fontWeight: 600,
    padding: '10px 12px',
    borderBottom: '1px solid var(--border)',
    marginBottom: '12px',
    color: 'var(--text)',
  });
  css.addClass('settings-sidebar__nav', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  });
  css.addClass('settings-sidebar__link', {
    display: 'block',
    padding: '8px 12px',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-muted)',
    fontSize: '14px',
    textDecoration: 'none',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { background: 'var(--bg-hover)', color: 'var(--text)', textDecoration: 'none' },
    '.settings-sidebar__link'
  );
  css.addClass('settings-sidebar__link--active', {
    background: 'var(--accent-soft)',
    color: 'var(--accent)',
    fontWeight: 500,
  });
  css.addClass('settings-content', { flex: 1, minWidth: 0 });
  css.addClass('two-factor-qr', {
    display: 'contents',
    padding: '12px',
    margin: '8px 0 16px',
    borderRadius: 'var(--radius)',
    border: '1px solid var(--border)',
    background: '#fff',
  });
  css.addClass('two-factor-qr__image', {
    display: 'block',
    width: '240px',
    height: '240px',
    maxWidth: '100%',
  });

  // ─── New project page: tabs + repo picker ──────────────────────────────
  css.addClass('create-tabs', {
    display: 'flex',
    gap: '4px',
    borderBottom: '1px solid var(--border)',
    marginBottom: '20px',
  });
  css.addClass('create-tabs__tab', {
    padding: '10px 16px',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: 'var(--text-muted)',
    fontSize: '14px',
    cursor: 'pointer',
    marginBottom: '-1px',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { color: 'var(--text)' }, '.create-tabs__tab');
  css.addClass('create-tabs__tab--active', {
    color: 'var(--accent)',
    borderBottom: '2px solid var(--accent)',
    fontWeight: 500,
  });

  css.addClass('repo-picker', { marginTop: '16px' });
  css.addClass('repo-picker__search', {
    width: '100%',
    padding: '10px 12px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg-input)',
    color: 'var(--text)',
    fontSize: '14px',
    marginBottom: '8px',
    boxSizing: 'border-box',
  });
  css.addClass('repo-picker__count', { fontSize: '12px', margin: '0', color: 'var(--text-muted)' });
  css.addClass('repo-picker__meta-row', {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    margin: '0 0 12px 0',
  });
  css.addClass('repo-picker__disconnect', {
    color: 'var(--text-muted)',
    background: 'transparent',
    border: '1px solid var(--border)',
    fontWeight: 'normal',
    transition: 'var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { color: 'var(--danger)', borderColor: 'var(--danger)' },
    '.repo-picker__disconnect'
  );
  css.addClass('repo-picker__list', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    maxHeight: '480px',
    overflowY: 'auto',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--bg)',
    padding: '8px',
  });
  css.addClass('repo-picker__connect', {
    padding: '24px',
    border: '1px dashed var(--border-strong)',
    borderRadius: 'var(--radius)',
    textAlign: 'center',
    background: 'var(--bg)',
  });
  css.addClass('repo-picker__scope-hint', {
    fontSize: '12px',
    marginTop: '12px',
    color: 'var(--text-muted)',
  });
  css.addClass('repo-picker__empty', { padding: '24px', textAlign: 'center', color: 'var(--text-muted)' });
  css.addClass('repo-picker__empty-actions', {
    display: 'flex',
    justifyContent: 'center',
    gap: '8px',
    marginTop: '12px',
  });
  css.addClass('repo-picker__load-more', {
    display: 'flex',
    justifyContent: 'center',
    padding: '12px 0 4px 0',
  });
  css.addClass('repo-picker__error', { padding: '16px' });

  // Repo card
  css.addClass('repo-card', {
    padding: '12px 14px',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    cursor: 'pointer',
    background: 'var(--bg-elevated)',
    transition: 'border-color var(--transition), background var(--transition)',
  });
  css.addPseudoClass(
    'hover',
    { borderColor: 'var(--border-strong)', background: 'var(--bg-hover)' },
    '.repo-card'
  );
  css.addClass('repo-card--selected', {
    borderColor: 'var(--accent)',
    borderWidth: '2px',
    background: 'var(--accent-softer)',
    padding: '11px 13px',
  });
  css.addClass('repo-card__header', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  });
  css.addClass('repo-card__name', {
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--text)',
    flex: 1,
  });
  css.addClass('repo-card__badge', {
    fontSize: '11px',
    padding: '2px 8px',
    borderRadius: '10px',
    fontWeight: 500,
  });
  css.addClass('repo-card__badge--private', {
    background: 'var(--warning-soft)',
    color: 'var(--warning)',
  });
  css.addClass('repo-card__badge--public', {
    background: 'var(--success-soft)',
    color: 'var(--success)',
  });
  css.addClass('repo-card__desc', {
    margin: '6px 0 0 0',
    fontSize: '13px',
    color: 'var(--text-muted)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  css.addClass('repo-card__meta', {
    margin: '6px 0 0 0',
    fontSize: '12px',
    color: 'var(--text-subtle)',
    display: 'flex',
    gap: '4px',
  });
  css.addClass('repo-card__link', {
    display: 'inline-block',
    marginTop: '6px',
    fontSize: '12px',
  });

  // ─── Modal dialog ──────────────────────────────────────────────────────
  css.addClass('dialog-overlay', {
    position: 'fixed',
    inset: '0',
    background: 'var(--overlay-scrim)',
    backdropFilter: 'blur(4px)',
    WebkitBackdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: '1000',
    padding: '24px',
  });
  css.addClass('dialog', {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: 'var(--shadow-lg)',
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
    borderBottom: '1px solid var(--border)',
  });
  css.addClass('dialog__title', {
    margin: '0',
    fontSize: '18px',
    fontWeight: 600,
    color: 'var(--text)',
  });
  css.addClass('dialog__close', {
    background: 'transparent',
    border: 'none',
    fontSize: '24px',
    lineHeight: '1',
    cursor: 'pointer',
    color: 'var(--text-muted)',
    padding: '4px 8px',
    transition: 'var(--transition)',
  });
  css.addPseudoClass('hover', { color: 'var(--text)' }, '.dialog__close');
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
    borderTop: '1px solid var(--border)',
  });

  // ─── GitHub picker trigger row ─────────────────────────────────────────
  css.addClass('repo-picker__trigger-row', {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    margin: '12px 0',
  });
  css.addClass('repo-picker__current', { fontSize: '14px', color: 'var(--text-muted)' });
  css.addClass('repo-picker__current-name', { fontWeight: 500, color: 'var(--text)' });

  // ─── Usage page (per-user resource quotas) ──────────────────────────────
  // Horizontal usage meter — track + colored fill + label/value line. The
  // fill width + color are inline-style driven (CSS can't read the dynamic
  // percentage), so these classes only paint the track + typography.
  css.addClass('usage-meter', {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    margin: '12px 0',
  });
  css.addClass('usage-meter__head', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: '8px',
  });
  css.addClass('usage-meter__label', {
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--text)',
  });
  css.addClass('usage-meter__value', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    fontVariantNumeric: 'tabular-nums',
  });
  css.addClass('usage-meter__pct', {
    marginLeft: '6px',
    fontWeight: 500,
    color: 'var(--text)',
  });
  css.addClass('usage-meter__track', {
    width: '100%',
    height: '8px',
    borderRadius: '999px',
    background: 'var(--bg-elevated)',
    overflow: 'hidden',
    border: '1px solid var(--border)',
  });
  css.addClass('usage-meter__fill', {
    height: '100%',
    borderRadius: '999px',
    transition: 'width 200ms ease, background-color 200ms ease',
  });
  // Muted "actual: X · Ymin ago" line under meters that have a real-usage
  // snapshot from metrics-server. Smaller + lighter than the meter value
  // above so it reads as a secondary signal — the allocated bar is still
  // the primary number that gates deploys.
  css.addClass('usage-meter__actual', {
    marginTop: '4px',
    fontSize: '0.8em',
    color: 'var(--text-muted, var(--muted))',
  });

  // Read-only per-deploy caps grid on the Usage page.
  css.addClass('usage-caps-grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
    gap: '12px',
    marginTop: '12px',
  });
  css.addClass('usage-caps-cell', {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '10px 12px',
    background: 'var(--bg-elevated)',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
  });
  css.addClass('usage-caps-cell__label', {
    fontSize: '12px',
    color: 'var(--text-muted)',
  });
  css.addClass('usage-caps-cell__value', {
    fontSize: '15px',
    fontWeight: 500,
    color: 'var(--text)',
    fontVariantNumeric: 'tabular-nums',
  });

  // Inline code-like styling — used for ISO timestamps and numeric defaults.
  css.addClass('usage-inline-code', {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.9em',
    background: 'var(--bg-elevated)',
    padding: '1px 4px',
    borderRadius: '3px',
    border: '1px solid var(--border)',
  });

  // ─── Project Usage page — per-deploy table + status badges ──────────────
  // Rendered as a CSS grid (5 cols) so columns line up regardless of content
  // length. Head row is muted + smaller font; data rows get standard weight.
  css.addClass('usage-deploy-table', {
    display: 'grid',
    gridTemplateColumns: 'minmax(120px, 1fr) 100px 80px minmax(140px, 1fr) minmax(140px, 1fr)',
    gap: '8px 12px',
    alignItems: 'center',
  });
  css.addClass('usage-deploy-table__head', {
    padding: '8px 0',
    borderBottom: '1px solid var(--border)',
    color: 'var(--text-muted)',
    fontSize: '12px',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    display: 'contents', // the head's children participate in the parent grid
  });
  css.addClass('usage-deploy-table__row', {
    padding: '10px 0',
    borderBottom: '1px solid var(--border)',
    fontSize: '14px',
    display: 'contents',
  });
  css.addClass('usage-deploy-table__cell', {
    minWidth: 0, // allow truncation inside grid cells
  });

  // Status badge — color-coded per state. Reused across the Deployments list
  // and this page's table. The dot prefix is decorative; the label carries
  // the meaning for screen readers.
  css.addClass('deploy-status', {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '2px 8px',
    borderRadius: '12px',
    fontSize: '12px',
    fontWeight: 500,
    fontFamily: 'var(--font-mono)',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
  });
  // Status-specific tints. We use a pseudo-dot via ::before rather than a
  // real element so callers just render `<span class="deploy-status
  // deploy-status--ready">ready</span>`.
  for (const [status, color] of Object.entries({
    queued: 'var(--text-muted)',
    building: 'var(--warning)',
    deploying: 'var(--warning)',
    ready: 'var(--success)',
    failed: 'var(--danger)',
    destroyed: 'var(--text-muted)',
  })) {
    css.addPseudoClass('before', {
      content: '""',
      display: 'inline-block',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: color,
    }, `.deploy-status--${status}`);
  }

  // ─── Resource limits editor (admin panel inside /users row) ─────────────
  css.addClass('users-table__limits-cell', {
    background: 'var(--bg-elevated)',
    padding: '16px',
  });
  css.addClass('resource-limits-editor', {
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  });
  css.addClass('resource-limits-editor__grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: '12px',
  });
  css.addClass('resource-limits-editor__actions', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  css.addClass('resource-limits-editor__save-group', {
    display: 'flex',
    gap: '8px',
  });

  // ─── Project Settings → Resource limits (editable grid) ─────────────────
  // Distinct from `usage-caps-grid` / `usage-caps-cell` (read-only, on the
  // Usage page): editable fields need more breathing room — label, input,
  // and default hint stack vertically with a comfortable gap, and the grid
  // uses a larger column min + spacing so three fields don't visually merge.
  css.addClass('resource-limits-grid', {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: '16px',
    marginTop: '14px',
  });
  css.addClass('resource-limits-field', {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '14px 16px',
    background: 'var(--bg-elevated)',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
    transition: 'border-color 120ms ease',
  });
  // Subtle focus-within so the active field is easy to find in a 3+ column grid.
  css.addPseudoClass('focus-within', {
    borderColor: 'var(--accent, var(--primary))',
  }, '.resource-limits-field');
  css.addClass('resource-limits-field__label', {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text)',
    letterSpacing: '0.01em',
  });
  css.addClass('resource-limits-field__hint', {
    fontSize: '12px',
    color: 'var(--text-muted)',
    lineHeight: 1.4,
  });
  // Action row for the Resource limits section. Right-aligned (conventional
  // for primary actions) with breathing room above so the buttons don't sit
  // flush against the fields or status message.
  css.addClass('resource-limits-actions', {
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    marginTop: '16px',
  });

  // Generic settings hint + actions classes — shared across settings tabs.
  css.addClass('settings__hint', {
    fontSize: '13px',
    color: 'var(--text-muted)',
    margin: '6px 0',
  });
  css.addClass('settings__actions', {
    display: 'flex',
    gap: '8px',
    marginTop: '16px',
  });

  // ─── App shell: pin the global footer to the viewport bottom ────────────
  // .app wraps Header + main + Footer (see main.ts). min-height:100vh +
  // column flex let .app__main grow so the footer rests at the bottom on
  // short pages (login, legal) instead of floating mid-screen.
  css.addClass('app', {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
  });
  css.addClass('app__main', {
    flex: '1 1 auto',
  });

  // ─── Global footer (Terms | Privacy) ───────────────────────────────────
  css.addClass('footer', {
    borderTop: '1px solid var(--border-subtle)',
    padding: '20px 24px',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap',
    color: 'var(--text-subtle)',
    fontSize: '13px',
    fontFamily: 'var(--font-sans)',
    background: 'var(--bg)',
  });
  css.addClass('footer__brand', {
    color: 'var(--text-subtle)',
  });
  css.addClass('footer__nav', {
    marginLeft: 'auto',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  });
  css.addClass('footer__link', {
    color: 'var(--text-muted)',
    textDecoration: 'none',
    transition: 'color var(--transition)',
  });
  css.addPseudoClass('hover', { color: 'var(--text)' }, '.footer__link');
  css.addPseudoClass('focus', { outline: 'none', boxShadow: 'var(--ring)' }, '.footer__link');
  css.addClass('footer__sep', {
    color: 'var(--border-strong)',
    userSelect: 'none',
  });
  // Invisible flex spacer — lets the nav keep right alignment when the brand
  // wraps onto its own line on very narrow viewports.
  css.addClass('footer__spacer', { display: 'none' });
  css.mediaScreen('(max-width: 520px)', {
    '.footer__nav': { marginLeft: '0', width: '100%', marginTop: '4px' },
    '.footer__spacer': { display: 'none' },
  });

  // ─── Legal pages (Terms / Privacy) — readable column layout ─────────────
  css.addClass('legal', {
    maxWidth: '760px',
    margin: '0 auto',
    padding: '48px 24px 64px',
    fontFamily: 'var(--font-sans)',
    color: 'var(--text-muted)',
  });
  css.addClass('legal__head', {
    marginBottom: '32px',
  });
  css.addClass('legal__title', {
    fontSize: '28px',
    fontWeight: '600',
    color: 'var(--text)',
    margin: '0 0 6px',
    letterSpacing: '-0.01em',
  });
  css.addClass('legal__updated', {
    fontSize: '13px',
    color: 'var(--text-subtle)',
    margin: '0',
  });
  css.addClass('legal__intro', {
    fontSize: '15px',
    lineHeight: '1.65',
    color: 'var(--text-muted)',
    margin: '0 0 12px',
  });
  css.addClass('legal__h', {
    fontSize: '17px',
    fontWeight: '600',
    color: 'var(--text)',
    margin: '28px 0 10px',
  });
  // Paragraphs + list items inside legal sections share the same body style.
  css.addTag('.legal p, .legal ul', {
    fontSize: '14px',
    lineHeight: '1.65',
    color: 'var(--text-muted)',
    margin: '0 0 10px',
  });
  css.addTag('.legal ul', {
    paddingLeft: '20px',
  });
  css.addTag('.legal li', {
    margin: '0 0 6px',
  });

  // Pass STYLE_TAG_ID so the <style> element gets the id we check for at the
  // top of this function. Without it, the idempotent removal can't find the
  // prior tag and a second injectStyles() call would append a new <style>
  // block (e.g. if we ever re-run injection at runtime, or in tests).
  css.inject(STYLE_TAG_ID);
}

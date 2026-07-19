import { div, h2, h3, p, button, input, select, option, label, strong, code, ul, ol, li, a, span, svgSvg, svgPath } from '@elitjs/el';
import { reactive, createState, bindValue, computed } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import { ENGINE_VERSIONS, DEFAULT_ENGINE_VERSION, defaultEngineForFramework, DEFAULT_PROJECT_LIMITS, type Engine, type Framework, type CustomDomain, type CustomDomainDiagnosis, type CustomDomainProbe, type ProjectCloudflareStatus, type CloudflareAccountSummary, type PlatformCloudflareStatus, type ResourceLimits } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { authState } from '../../state/auth.ts';
import { setCachedProject, clearCachedProject } from '../../state/project-cache.ts';
import { inspectZip } from '../../utils/zip-inspect.ts';
import { router } from '../../router.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

/**
 * Engines the user can switch a project to. Mirrors detect-engine.ts
 * SUPPORTED_ENGINES so what the dashboard offers matches what /api/config
 * advertises. Order matches ProjectCreate.ts for consistency.
 */
const ENGINES: Engine[] = [
  'node', 'bun', 'deno',
  'python', 'go', 'ruby', 'php', 'java', 'csharp', 'elixir', 'rust', 'zig',
];

/**
 * Frameworks the user can pick from. Mirrors server-side
 * SUPPORTED_FRAMEWORKS in detect-framework.ts AND the FRAMEWORKS list in
 * ProjectCreate.ts — kept in the same order (auto → SSR → backend → PHP →
 * Python → SPA → legacy) so the dropdown groups match across pages.
 *
 * The server re-validates against this list on PATCH /api/projects/:id, so
 * values not present here are 400'd. Legacy projects that hold an old
 * framework value still load (the select just shows it as unselected —
 * picking a new value replaces it on save).
 */
const FRAMEWORKS: Framework[] = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // PHP (informational for the UI; all route to php.ts server-side which
  // shares one Dockerfile. WordPress/Drupal/Joomla sites are also PHP.)
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
  // Python (informational for the UI; all route to python.ts server-side
  // which shares one Dockerfile. WSGI/ASGI entrypoint is auto-detected.)
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
  // Go (informational for the UI; all route to go.ts server-side.)
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
  // Java (informational for the UI; all route to java.ts server-side.)
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
  // Ruby (informational for the UI; all route to ruby.ts server-side.)
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
  // Elixir (informational for the UI; all route to elixir.ts server-side.)
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
  // C# / .NET (informational for the UI; all route to csharp.ts server-side.)
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // Legacy
  'elit', 'vite', 'static',
];

type SettingsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; provider: string; sourceKind?: 'git' | 'zip'; zipUploadedAt?: string };

const MAX_ZIP_BYTES = 100 * 1024 * 1024; // match server's maxZipBytes (100 MiB)

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Status badge for a custom domain. Maps CustomDomain.status to a small
 * inline label with color-coded class so the user can scan the domain list
 * at a glance: yellow=pending (CNAME not yet added/verified), green=active
 * (live), red=failed (last verify didn't match).
 *
 * Pure presentation helper — no business logic. Could've inlined but the
 * three-variant switch would clutter the row render.
 */
function statusBadge(status: CustomDomain['status']): VNode {
  const cls =
    status === 'active'
      ? 'badge badge--success'
      : status === 'pending'
        ? 'badge badge--pending'
        : 'badge badge--error';
  const text =
    status === 'active' ? 'Active' : status === 'pending' ? 'Pending' : 'Failed';
  return span({ className: cls }, text);
}

/**
 * Render the inline diagnostic panel for a custom domain. Takes either a
 * successful `CustomDomainDiagnosis` or an `{ error }` shape (when the
 * diagnose call itself failed — e.g. server returned 500).
 *
 * Layout: headline verdict + three-row checklist (DNS / Tunnel rule /
 * Connector). Each row shows ✓/✗ + a one-line explanation so the user
 * knows exactly what to fix without reading raw JSON.
 */
function diagnosisPanel(
  entry: CustomDomainDiagnosis | { error: string }
): VNode {
  if ('error' in entry) {
    return div(
      { className: 'diagnosis diagnosis--error' },
      strong('Diagnose failed: '),
      entry.error
    );
  }
  const d = entry;
  // Map verdict to headline copy. The verdict is computed server-side
  // (single root cause if possible); we just translate it to user-friendly
  // text here.
  const headline: Record<CustomDomainDiagnosis['verdict'], string> = {
    ok: 'Everything looks right. If CF still returns an error, wait ~1 min for config propagation and retry.',
    'dns-pending': 'DNS does not resolve to the tunnel yet. Add the CNAME (or wait for propagation).',
    'rule-missing': 'Public Hostname rule is missing on the tunnel. Click Re-provision to add it.',
    'connector-down': 'cloudflared connector is not Ready. Click Re-provision to restart it.',
    'ingress-missing': 'k8s Ingress rule for this hostname is missing. Click Re-provision to re-apply it.',
    'app-not-ready': 'Ingress routes here but the app has no ready pods. Deploy (or wait for an in-flight deploy) — Re-provision won\'t help.',
    'multiple-issues': 'Multiple issues detected — see the checklist below.',
  };
  const dnsOk = d.dns.cnameMatches || d.dns.aRecordsAreCloudflare;
  const ruleOk = d.tunnelRules.hasRuleForHostname;
  const connectorOk = d.connector.status?.ready === true;
  const ingressOk = d.k8sRouting.ingressExists && d.k8sRouting.hasRuleForHostname;
  const appOk = d.k8sRouting.serviceExists && (d.k8sRouting.endpoints?.ready ?? 0) > 0;
  return div(
    { className: 'diagnosis' },
    p({ className: 'diagnosis__headline' }, headline[d.verdict]),
    ul(
      { className: 'diagnosis__checks' },
      li(
        { className: dnsOk ? 'check check--ok' : 'check check--bad' },
        span({ className: 'check__icon' }, dnsOk ? '✓' : '✗'),
        span(
          { className: 'check__label' },
          strong('DNS: '),
          dnsOk
            ? d.dns.cnameMatches
              ? `CNAME matches → ${d.dns.cnameRecords[0]}`
              : `Proxied (CF edge IPs: ${d.dns.aRecords.slice(0, 2).join(', ')}${d.dns.aRecords.length > 2 ? ', …' : ''})`
            : d.dns.error
              ? `lookup failed (${d.dns.error})`
              : 'no records yet — CNAME not added or still propagating'
        )
      ),
      li(
        { className: ruleOk ? 'check check--ok' : 'check check--bad' },
        span({ className: 'check__icon' }, ruleOk ? '✓' : '✗'),
        span(
          { className: 'check__label' },
          strong('Tunnel rule: '),
          ruleOk
            ? d.tunnelRules.coveredByWildcard
              ? `Routed via wildcard rule — no per-host rule needed (${d.tunnelRules.rules.length} total on tunnel)`
              : `Public Hostname rule exists (${d.tunnelRules.rules.length} total on tunnel)`
            : d.tunnelRules.error
              ? `CF API error: ${d.tunnelRules.error}`
              : 'rule missing — Re-provision will add it'
        )
      ),
      li(
        { className: connectorOk ? 'check check--ok' : 'check check--bad' },
        span({ className: 'check__icon' }, connectorOk ? '✓' : '✗'),
        span(
          { className: 'check__label' },
          strong('Connector: '),
          d.connector.status
            ? connectorOk
              ? `${d.connector.deploymentName} Ready (${d.connector.status.readyReplicas} replica)`
              : `${d.connector.deploymentName} not Ready — ${d.connector.status.failureReason ?? 'unknown reason'}`
            : `${d.connector.deploymentName ?? 'Deployment'} does not exist`
        )
      ),
      li(
        { className: ingressOk ? 'check check--ok' : 'check check--bad' },
        span({ className: 'check__icon' }, ingressOk ? '✓' : '✗'),
        span(
          { className: 'check__label' },
          strong('k8s Ingress: '),
          d.k8sRouting.error
            ? `k8s API error: ${d.k8sRouting.error}`
            : !d.k8sRouting.ingressExists
              ? `${d.k8sRouting.ingressName} does not exist — first deploy may not have completed`
              : !d.k8sRouting.hasRuleForHostname
                ? `Ingress exists but no rule for ${d.hostname} — Re-provision will add it`
                : `rule for ${d.hostname} → ${d.k8sRouting.serviceName}`
        )
      ),
      li(
        { className: appOk ? 'check check--ok' : 'check check--bad' },
        span({ className: 'check__icon' }, appOk ? '✓' : '✗'),
        span(
          { className: 'check__label' },
          strong('App pods: '),
          !d.k8sRouting.serviceExists
            ? `${d.k8sRouting.serviceName} Service does not exist — deploy first`
            : d.k8sRouting.endpoints
              ? appOk
                ? `${d.k8sRouting.endpoints.ready}/${d.k8sRouting.endpoints.total} endpoint(s) ready`
                : `${d.k8sRouting.endpoints.ready}/${d.k8sRouting.endpoints.total} endpoint(s) ready — deploy or check pod status`
              : 'no endpoints — Service exists but selects zero pods'
        )
      )
    ),
    p(
      { className: 'diagnosis__meta muted' },
      'Tunnel source: ',
      code(d.tunnelSource),
      ' · Tunnel ID: ',
      code(typeof d.tunnelId === 'string' ? d.tunnelId.slice(0, 8) + '…' : d.tunnelId),
      ' · Expected CNAME: ',
      code(d.expectedCnameTarget)
    )
  );
}

/**
 * Inline "Copy" button that writes `text` to the clipboard and flashes a
 * "Copied!" confirmation for ~1.5s. Each call creates its own state, so
 * multiple buttons in the same view don't all flash together (copying the
 * CNAME target in the description doesn't make every per-domain hint
 * flash too).
 *
 * Used next to the long CNAME target string (`<tunnel-id>.cfargotunnel.com`)
 * wherever it appears — description, help panel, per-domain hint — so users
 * never have to manually select a 36-char UUID by hand.
 */
function copyButton(text: string): VNode {
  const copied = createState(false);
  return reactive(copied, (isCopied) =>
    button(
      {
        className: 'btn btn--ghost btn--small',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(text);
            copied.value = true;
            window.setTimeout(() => {
              copied.value = false;
            }, 1500);
          } catch (err) {
            console.warn('[Settings] clipboard write failed:', err);
          }
        },
      },
      isCopied ? 'Copied!' : 'Copy'
    )
  );
}

/**
 * Type-guard distinguishing a user-account summary (has `id` + `label`) from
 * a platform-default projection. Used by the account picker to decide which
 * option to mark selected: CloudflareAccountSummary → its UUID;
 * PlatformCloudflareStatus → the `'platform-default'` sentinel.
 */
function isAccountSummary(
  s: CloudflareAccountSummary | PlatformCloudflareStatus
): s is CloudflareAccountSummary {
  return (s as CloudflareAccountSummary).id !== undefined;
}

/**
 * Render the inline active-probe panel for a custom domain. Two HTTP probes
 * (internal bypass-CF + external full-CF-path) with a combined verdict that
 * tells the user exactly which layer is failing — app vs CF cache vs tunnel
 * misroute. Reach for this when the static diagnose endpoint says
 * "everything looks right" but the user still sees HTTP 503.
 */
function probePanel(entry: CustomDomainProbe | { error: string }): VNode {
  if ('error' in entry) {
    return div(
      { className: 'probe probe--error' },
      strong('Probe failed: '),
      entry.error
    );
  }
  const probe = entry;
  // Map verdict to headline + tone. Tone drives border/background color so
  // the user can scan at a glance: red = something's broken, amber = mixed
  // signals (probably CF cache), green = both probes fine.
  const headlineCopy: Record<CustomDomainProbe['verdict'], string> = {
    'both-ok': 'Both probes OK (app reachable via stable URL AND custom domain). If you still see 503 in your browser, hard-refresh or try incognito — it\'s a stale browser cache.',
    'cf-cached-5xx': 'CF edge is serving a CACHED 5xx (cf-cache-status: HIT). The app itself is fine (stable URL works) — purge the cache in your Cloudflare dashboard (Caching → Configuration → Purge Everything) and retry.',
    'cf-edge-error': 'App is fine (stable URL works) but CF returned a live 5xx on the custom domain (not cached). Could be a brief edge hiccup or your tunnel momentarily unavailable — retry in a minute, and if it persists run Re-provision.',
    'cf-tunnel-misroute': 'App reachable via stable URL but custom-domain request failed entirely. Your CF Tunnel isn\'t routing — run Re-provision to re-add the rule + restart the connector.',
    'app-returning-5xx': 'Both probes got 5xx via independent CF paths — the APP is returning the 5xx, not CF. Check your pod logs (Overview → latest deployment → Logs); the ingress layer is fine.',
    'app-returning-4xx': 'Both probes got 4xx via independent CF paths — the app is rejecting the request (auth, 404, etc.). Inspect pod logs to see what status it\'s returning and why.',
    'reference-unreachable': 'Couldn\'t reach the project\'s stable URL — either APPS_BASE_DOMAIN isn\'t configured on the server, or the platform-default tunnel is down. Probe is inconclusive; fix the reference path first.',
    'custom-only-error': 'Custom-domain probe errored while stable-URL probe was OK-ish — mixed signal. See the raw error below; if it mentions TLS, the CF cert may still be issuing (wait 5–60 min for Universal SSL).',
    'unknown': 'Mixed result — see the raw status codes below.',
  };
  const tone: Record<CustomDomainProbe['verdict'], 'ok' | 'warn' | 'bad'> = {
    'both-ok': 'ok',
    'cf-cached-5xx': 'warn',
    'cf-edge-error': 'warn',
    'cf-tunnel-misroute': 'bad',
    'app-returning-5xx': 'bad',
    'app-returning-4xx': 'warn',
    'reference-unreachable': 'bad',
    'custom-only-error': 'warn',
    'unknown': 'warn',
  };
  const toneClass = tone[probe.verdict];
  const refStatus = probe.reference.status;
  const custStatus = probe.customDomain.status;
  return div(
    { className: `probe probe--${toneClass}` },
    p({ className: 'probe__headline' }, headlineCopy[probe.verdict]),
    ul(
      { className: 'probe__checks' },
      li(
        { className: 'probe__check' },
        strong('Reference (stable URL): '),
        probe.reference.error
          ? code(`error: ${probe.reference.error}`)
          : code(`${refStatus ?? '?'} · ${probe.reference.durationMs}ms · → ${probe.reference.target}`)
      ),
      li(
        { className: 'probe__check' },
        strong('Custom domain (your CF): '),
        probe.customDomain.error
          ? code(`error: ${probe.customDomain.error}`)
          : code(
              `${custStatus ?? '?'} · ${probe.customDomain.durationMs}ms` +
                (probe.customDomain.cfCacheStatus ? ` · cf-cache-status: ${probe.customDomain.cfCacheStatus}` : '') +
                (probe.customDomain.cfRay ? ` · cf-ray: ${probe.customDomain.cfRay}` : '')
            )
      )
    ),
    p(
      { className: 'probe__meta muted' },
      'Probed at ',
      code(new Date(probe.probedAt).toLocaleTimeString())
    )
  );
}

/**
 * The `<option value>` the picker should mark selected given the project's
 * resolved CF status. `'platform-default'` covers both explicit-binding-to-
 * default and implicit-undefined (the runtime falls back either way). When
 * nothing is resolved (no accounts, no platform default), returns `''` so
 * the dropdown renders with no selection.
 */
function selectedPickerValue(cf: ProjectCloudflareStatus | null): string {
  if (!cf?.selected) return '';
  if (isAccountSummary(cf.selected)) return cf.selected.id;
  return 'platform-default';
}

/**
 * The CNAME target the user should point their registrar at for this project.
 * Pulled from the resolved selection — when there's no selection, returns an
 * empty string so the UI shows a placeholder rather than stale data.
 */
function selectedCnameTarget(cf: ProjectCloudflareStatus | null): string {
  return cf?.selected?.cnameTarget ?? '';
}

/**
 * Settings tab — rename project / change branch / switch framework / point at
 * a different repo (same provider). Provider is fixed; switching providers
 * requires delete + create.
 *
 * For zip-sourced projects, also renders a Re-upload section so the user can
 * push a fresh zip without going through ProjectCreate. The server endpoint
 * re-detects scripts + strip prefix and preserves the user's prior script
 * picks (start/build/install) when the named scripts still exist in the new
 * package.json.
 *
 * After a successful save, the cache is updated so the sidebar header repaints
 * with the new name on the next reactive tick.
 */
export function SettingsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<SettingsState>({ kind: 'loading' });
  // Draft fields are split into 4 independent states (instead of one object)
  // so each input can use `bindValue` — two-way binding that updates the
  // state value WITHOUT re-rendering the parent. Storing them in a single
  // object + reactive() wrapper would re-create the <input> on every
  // keystroke and steal focus after the first character.
  const draftName = createState('');
  const draftBranch = createState('');
  const draftFramework = createState('');
  const draftRepo = createState('');
  /**
   * Engine + version drafts. Initialized from the loaded project; updated
   * server-side on save. When the user changes engine, version auto-resets
   * to the new engine's default (old version is almost certainly invalid
   * for the new engine — node's '22' isn't a valid python tag, etc.).
   */
  const draftEngine = createState<Engine>('node');
  const draftEngineVersion = createState<string>(DEFAULT_ENGINE_VERSION.node);
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  // Tracks in-flight DELETE /api/projects/:id. Used by the Danger zone button
  // to swap its label + disable itself mid-request. Mirrors Overview's pattern.
  const deleting = createState(false);

  // ─── Re-upload zip state (zip projects only) ──────────────────────────────
  // Mirrors ProjectCreate's Manual upload flow but trimmed: file pick → inspect
  // → upload. We don't show the scripts editor here because the server
  // preserves the user's existing picks when the script names still resolve.
  const zipFileName = createState('');
  const zipBytes = createState<ArrayBuffer>(new ArrayBuffer(0));
  const zipInspecting = createState(false);
  const zipInspection = createState<{
    name: string;
    engine: string;
    scriptsCount: number;
  } | null>(null);
  const zipUploading = createState(false);
  const zipMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  // ─── Custom domains state ───────────────────────────────────────────────────
  // Loaded from the project detail response's `cloudflare` field — covers the
  // owner's CF accounts (any of which this project can bind to) plus the
  // platform-default fallback the operator may have configured via .env.
  // `selected` is the route this project actually uses right now
  // (CloudflareAccountSummary when bound to a user account, PlatformCloudflare
  // Status when bound to platform default / undefined → fallback).
  // When `selected` is missing the project has no route — the CTA renders
  // instead of the form. `domainBusy` tracks which (hostname, action) is
  // in-flight so we can disable just that row's button — not a global lock,
  // since verify on one domain shouldn't block remove on another.
  const cloudflare = createState<ProjectCloudflareStatus | null>(null);
  const ownerId = createState<string | null>(null);
  const customDomains = createState<CustomDomain[]>([]);
  const draftDomain = createState('');
  const addingDomain = createState(false);
  const domainMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const domainBusy = createState<{
    hostname: string;
    action: 'verify' | 'remove' | 'diagnose' | 'reprobe' | 'probe';
  } | null>(null);
  // Per-hostname diagnostic snapshot, shown inline when the user clicks
  // "Diagnose". Cleared when the user clicks Diagnose again, hits
  // Re-provision, or removes the domain. Keyed by hostname so multiple
  // domains can be diagnosed independently without overwriting each other.
  const diagnosis = createState<
    Record<string, CustomDomainDiagnosis | { error: string }>
  >({});
  // Per-hostname active HTTP probe result, shown inline when the user clicks
  // "Probe". The probe is more invasive than diagnose (it makes real HTTP
  // requests), so we keep it in its own slot rather than overwriting the
  // static diagnosis. Keyed by hostname for the same reason as `diagnosis`.
  const probe = createState<
    Record<string, CustomDomainProbe | { error: string }>
  >({});
  // Inline help toggle for the Custom domains section. Off by default so the
  // section stays compact for users who already know the flow; new users tap
  // "How does this work?" to expand a step-by-step walkthrough.
  const showDomainHelp = createState(false);
  // CF binding mutation in-flight (picker dropdown → PATCH /api/projects/:id
  // with cloudflareAccountId). Gates the select so the user can't queue
  // multiple swaps on top of each other.
  const cfBindingBusy = createState(false);

  // ─── Resource limits state ────────────────────────────────────────────────
  // Per-project override (admin/owner only). When `projectHasOverride` is
  // false, the inputs show the inherited owner-or-platform values; saving
  // writes a fresh override. "Reset to owner defaults" sends `null` to clear
  // the override so the project re-inherits.
  //
  // We seed drafts from the project Usage endpoint (already returns the
  // project's effective limits via computeProjectUsage). One extra GET per
  // page load — cheap, and lets us reuse server-side defaulting logic
  // rather than duplicating the three-tier resolution on the client.
  const projectHasOverride = createState(false);
  const limitsBusy = createState(false);
  const limitsMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const draftMaxMemoryMi = createState(String(DEFAULT_PROJECT_LIMITS.maxMemoryMi));
  const draftMaxCpuM = createState(String(DEFAULT_PROJECT_LIMITS.maxCpuM));
  const draftMaxDiskGi = createState(String(DEFAULT_PROJECT_LIMITS.maxDiskGi));
  // Owner's user-level limits — the ceiling each project field is soft-capped
  // against. Seeded from `usage.userLimits` (server returns the owner's
  // effective limits, not the project's, so the UI can show "max: X").
  const userLimits = createState<ResourceLimits>(DEFAULT_PROJECT_LIMITS);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const project = await api.getProject(projectId);
      draftName.value = project.name;
      draftBranch.value = project.gitSource.branch;
      draftFramework.value = project.framework;
      draftRepo.value = project.gitSource.repo;
      // Project.engine is `Engine | null | undefined` on the wire — every
      // project should have one set (server defaults to 'node'), but the
      // type-level optional means we defend here too.
      const engine: Engine = project.engine ?? 'node';
      draftEngine.value = engine;
      // Legacy projects created before engine-version selection land here
      // with engineVersion=undefined. Fall back to the engine's default so
      // the dropdown shows a sensible selection instead of empty.
      draftEngineVersion.value = project.engineVersion ?? DEFAULT_ENGINE_VERSION[engine];
      // Refresh custom-domain list from the authoritative server copy.
      // Stale client state here would make the Verify/Remove buttons act on
      // ghost entries (or miss freshly-added ones).
      customDomains.value = project.customDomains ?? [];
      // Project detail now embeds the resolved CF binding (M7.6) — what
      // account the project routes through + the owner's full account list +
      // the operator's platform-default fallback (if any). Null on legacy
      // servers (pre-M7.6); the section renders a CTA in that case.
      cloudflare.value = project.cloudflare ?? null;
      ownerId.value = project.ownerId ?? null;
      // Resource limits: detect whether the project has its own override
      // (vs inheriting from owner). The drafts are seeded from the project
      // Usage endpoint because it returns the project's effective limits —
      // this avoids duplicating the three-tier defaulting on the client.
      projectHasOverride.value = project.resourceLimits !== undefined;
      try {
        const usage = await api.getProjectUsage(projectId);
        // null (= unlimited) → empty string so the input shows the
        // "Unlimited" placeholder and Save sends null back to the server.
        draftMaxMemoryMi.value = usage.limits.maxMemoryMi === null ? '' : String(usage.limits.maxMemoryMi);
        draftMaxCpuM.value = usage.limits.maxCpuM === null ? '' : String(usage.limits.maxCpuM);
        draftMaxDiskGi.value = usage.limits.maxDiskGi === null ? '' : String(usage.limits.maxDiskGi);
        userLimits.value = usage.userLimits;
      } catch (err) {
        // Fallback to platform defaults if the Usage endpoint is unreachable
        // (older server without the endpoint, or transient network). The
        // section still renders; the user can still edit + save.
        console.error('[project/settings] failed to load effective limits:', err);
      }
      state.value = {
        kind: 'ready',
        provider: project.gitSource.provider,
        sourceKind: project.sourceKind,
        zipUploadedAt: project.zipUploadedAt,
      };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  /**
   * Switch which CF account this project routes custom domains through.
   * PATCHes `cloudflareAccountId` on the project (`'platform-default'`
   * sentinel, owner-account UUID, or null to clear back to undefined →
   * runtime fallback). Server re-validates that any UUID belongs to the
   * project's owner; invalid bindings return 400 and surface in
   * `domainMessage`.
   *
   * The response is a fresh Project; we update both the project cache and
   * the local `cloudflare` state so the picker + CNAME target snap to the
   * new route without a separate GET.
   */
  async function onCfBindingChange(next: string) {
    if (cfBindingBusy.value) return;
    cfBindingBusy.value = true;
    domainMessage.value = null;
    try {
      const bindingValue =
        next === 'platform-default' ? 'platform-default' : next === '' ? null : next;
      const updated = await api.updateProject(projectId, {
        cloudflareAccountId: bindingValue,
      });
      cloudflare.value = updated.cloudflare ?? null;
      setCachedProject(updated);
    } catch (err) {
      domainMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      cfBindingBusy.value = false;
    }
  }

  /**
   * Save the project's per-project resource-limits override. Sends only the
   * 6 fields relevant at project scope (network is CF-account-attributed,
   * hidden here, never sent). Server merges with current effective limits
   * so omitted fields preserve their value.
   *
   * On success, flips `projectHasOverride` to true so the badge updates from
   * "Using owner defaults" → "Using project-specific limits", and refreshes
   * the project cache so other tabs (Usage) see the new caps.
   */
  async function onSaveResourceLimits(): Promise<void> {
    if (limitsBusy.value) return;
    limitsBusy.value = true;
    limitsMessage.value = null;
    try {
      // Empty input → null (= unlimited). Valid number → that number. The
      // server validates null is acceptable per field, so this stays a
      // proper "unlimited" rather than being coerced to 0.
      const parseDraft = (s: string, label: string): number | null => {
        const trimmed = s.trim();
        if (trimmed === '') return null;
        const n = Number(trimmed);
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error(`${label} must be a positive number or empty (unlimited)`);
        }
        return n;
      };
      const mem = parseDraft(draftMaxMemoryMi.value, 'Memory');
      const cpu = parseDraft(draftMaxCpuM.value, 'CPU');
      const disk = parseDraft(draftMaxDiskGi.value, 'Disk');
      const patch: Partial<ResourceLimits> = {
        maxMemoryMi: mem,
        maxCpuM: cpu,
        maxDiskGi: disk,
      };
      // Project limits can't exceed the owner's user-level ceilings — the
      // admin sized the user on /users first; per-project caps should fit
      // inside that envelope. If they need more, raise the user template.
      // Skipped per-field when the corresponding ceiling is null (unlimited
      // user template → no constraint to exceed).
      const ceil = userLimits.value;
      const over: string[] = [];
      if (mem !== null && ceil.maxMemoryMi !== null && mem > ceil.maxMemoryMi) {
        over.push(`memory ${mem} > ${ceil.maxMemoryMi}`);
      }
      if (cpu !== null && ceil.maxCpuM !== null && cpu > ceil.maxCpuM) {
        over.push(`CPU ${cpu} > ${ceil.maxCpuM}`);
      }
      if (disk !== null && ceil.maxDiskGi !== null && disk > ceil.maxDiskGi) {
        over.push(`disk ${disk} > ${ceil.maxDiskGi}`);
      }
      if (over.length > 0) {
        throw new Error(
          `Exceeds your user limit (${over.join('; ')}). Raise the user template on /users first.`
        );
      }
      const updated = await api.updateProject(projectId, { resourceLimits: patch });
      projectHasOverride.value = updated.resourceLimits !== undefined;
      setCachedProject(updated);
      limitsMessage.value = {
        kind: 'success',
        text: 'Resource limits saved. New deploys will use these caps.',
      };
    } catch (err) {
      limitsMessage.value = {
        kind: 'error',
        text: err instanceof ApiError ? err.message : (err as Error).message,
      };
    } finally {
      limitsBusy.value = false;
    }
  }

  /**
   * Clear the per-project resource-limits override. Sends `null` to the
   * PATCH endpoint; the project re-inherits the owner's limits (or platform
   * defaults if the owner has no override either). Drafts reseed on next
   * reload — we trigger that immediately so the inputs visibly snap back.
   */
  async function onResetResourceLimits(): Promise<void> {
    if (limitsBusy.value) return;
    limitsBusy.value = true;
    limitsMessage.value = null;
    try {
      const updated = await api.updateProject(projectId, { resourceLimits: null });
      projectHasOverride.value = updated.resourceLimits !== undefined;
      setCachedProject(updated);
      // Reseed drafts from the freshly-resolved effective limits.
      const usage = await api.getProjectUsage(projectId);
      draftMaxMemoryMi.value = usage.limits.maxMemoryMi === null ? '' : String(usage.limits.maxMemoryMi);
      draftMaxCpuM.value = usage.limits.maxCpuM === null ? '' : String(usage.limits.maxCpuM);
      draftMaxDiskGi.value = usage.limits.maxDiskGi === null ? '' : String(usage.limits.maxDiskGi);
      userLimits.value = usage.userLimits;
      limitsMessage.value = {
        kind: 'success',
        text: 'Reset to owner defaults. New deploys will use the inherited caps.',
      };
    } catch (err) {
      limitsMessage.value = {
        kind: 'error',
        text: err instanceof ApiError ? err.message : (err as Error).message,
      };
    } finally {
      limitsBusy.value = false;
    }
  }

  // ─── Custom domain handlers ────────────────────────────────────────────────
  // All three update `customDomains` from the server response so the UI snaps
  // to the authoritative state (status flips, verifiedAt timestamps appear,
  // lastError gets cleared or set). Errors surface in `domainMessage` with
  // the server's message — `ApiError` carries the right text.

  async function onAddDomain() {
    if (addingDomain.value) return;
    const hostname = draftDomain.value.trim().toLowerCase();
    if (!hostname) {
      domainMessage.value = { kind: 'error', text: 'Enter a hostname first.' };
      return;
    }
    addingDomain.value = true;
    domainMessage.value = null;
    try {
      const updated = await api.addCustomDomain(projectId, hostname);
      customDomains.value = updated.customDomains ?? [];
      draftDomain.value = '';
      domainMessage.value = { kind: 'success', text: `Added ${hostname}. Add the CNAME at your registrar, then click Verify.` };
    } catch (err) {
      domainMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      addingDomain.value = false;
    }
  }

  async function onVerifyDomain(hostname: string) {
    if (domainBusy.value) return;
    domainBusy.value = { hostname, action: 'verify' };
    domainMessage.value = null;
    try {
      const updated = await api.verifyCustomDomain(projectId, hostname);
      customDomains.value = updated.customDomains ?? [];
      const entry = (updated.customDomains ?? []).find((d) => d.hostname === hostname);
      if (entry?.status === 'active') {
        domainMessage.value = { kind: 'success', text: `${hostname} is now active.` };
      } else if (entry?.status === 'failed') {
        domainMessage.value = {
          kind: 'error',
          text: entry.lastError ?? `Verification failed for ${hostname}.`,
        };
      }
    } catch (err) {
      domainMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      domainBusy.value = null;
    }
  }

  async function onRemoveDomain(hostname: string) {
    if (domainBusy.value) return;
    domainBusy.value = { hostname, action: 'remove' };
    domainMessage.value = null;
    try {
      await api.removeCustomDomain(projectId, hostname);
      customDomains.value = customDomains.value.filter((d) => d.hostname !== hostname);
      // Clear any stale diagnosis + probe for this hostname.
      const nextDiag = { ...diagnosis.value };
      delete nextDiag[hostname];
      diagnosis.value = nextDiag;
      const nextProbe = { ...probe.value };
      delete nextProbe[hostname];
      probe.value = nextProbe;
      domainMessage.value = { kind: 'success', text: `Removed ${hostname}.` };
    } catch (err) {
      domainMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      domainBusy.value = null;
    }
  }

  /**
   * Pull a diagnostic snapshot for a domain + stash it in per-hostname state
   * so the UI can render a checklist inline. Read-only — safe to fire
   * anytime, even on active domains (to confirm everything still lines up).
   * Doesn't take a domainBusy slot from verify/remove because it's purely
   * informational; the Diagnose button has its own disabled-while-loading
   * state via the local busy flag.
   */
  async function onDiagnoseDomain(hostname: string) {
    if (domainBusy.value?.hostname === hostname && domainBusy.value.action === 'diagnose') return;
    domainBusy.value = { hostname, action: 'diagnose' };
    try {
      const result = await api.diagnoseCustomDomain(projectId, hostname);
      diagnosis.value = { ...diagnosis.value, [hostname]: result };
    } catch (err) {
      diagnosis.value = {
        ...diagnosis.value,
        [hostname]: { error: err instanceof ApiError ? err.message : String(err) },
      };
    } finally {
      // Only clear if we're still the active slot — a later action on the
      // same row shouldn't have its busy state clobbered.
      if (domainBusy.value?.hostname === hostname && domainBusy.value.action === 'diagnose') {
        domainBusy.value = null;
      }
    }
  }

  /**
   * Force-fix for CF Error 1033. Re-runs CF Tunnel rule provisioning +
   * restarts the cloudflared Deployment backing this project so the
   * connector re-pulls its config. After this, the user clicks Verify
   * once the connector is back up (~30s).
   *
   * Destructive enough to warrant a confirm — restarting the operator
   * cloudflared Deployment affects every project on platform-default
   * (rolling update preserves availability, but mid-rollout there's a
   * brief 5xx window).
   */
  async function onReprobeDomain(hostname: string) {
    if (domainBusy.value) return;
    const confirmed = window.confirm(
      `Re-provision ${hostname}?\n\n` +
        `This re-adds the CF Tunnel Public Hostname rule and RESTARTS the cloudflared ` +
        `connector backing this project. If the project is on the platform-default ` +
        `tunnel, every other project on platform-default sees a brief 5xx window ` +
        `(~10s) during the rolling update.\n\n` +
        `Continue?`
    );
    if (!confirmed) return;
    domainBusy.value = { hostname, action: 'reprobe' };
    domainMessage.value = null;
    // Clear any prior diagnosis so the user doesn't see stale info while
    // we're reprovisioning.
    const nextDiag = { ...diagnosis.value };
    delete nextDiag[hostname];
    diagnosis.value = nextDiag;
    try {
      const result = await api.reprobeCustomDomain(projectId, hostname);
      // Refresh customDomains from the server (the reprobe endpoint
      // doesn't return the project shape — re-fetch).
      const updated = await api.getProject(projectId);
      customDomains.value = updated.customDomains ?? [];
      const bits = [
        result.tunnelRuleEnsured ? 'CF rule re-provisioned' : null,
        result.connectorRestarted ? 'connector restarted' : null,
        result.ingressEnsured ? 'k8s Ingress re-applied' : null,
      ]
        .filter(Boolean)
        .join(' + ');
      const errorBits = [
        result.tunnelRuleError ? `CF rule: ${result.tunnelRuleError}` : null,
        result.connectorRestartError ? `connector: ${result.connectorRestartError}` : null,
        result.ingressEnsureError ? `ingress: ${result.ingressEnsureError}` : null,
      ]
        .filter(Boolean)
        .join(' | ');
      const text =
        (bits ? `Re-provisioned (${bits}). ` : '') +
        'Wait ~30s for the connector to reload, then click Verify.' +
        (errorBits ? ` ⚠️ ${errorBits}` : '');
      domainMessage.value = { kind: errorBits ? 'error' : 'success', text };
    } catch (err) {
      domainMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      domainBusy.value = null;
    }
  }

  /**
   * Active HTTP probe of a custom domain — the diagnostic to reach for when
   * /diagnose says "everything looks right" but the user is still seeing
   * HTTP 503. Server performs two real HTTP requests (internal bypass-CF +
   * external full-CF-path) and returns status codes + CF headers; the UI
   * panel interprets the combination to pinpoint the failing layer.
   *
   * Same "diagnose" busy-slot pattern — independent per-row, doesn't block
   * Verify/Remove on other rows. Probe makes real CF edge requests on the
   * external hit (counts against zone rate limits), so we keep it
   * click-triggered rather than polling.
   */
  async function onProbeDomain(hostname: string) {
    if (domainBusy.value?.hostname === hostname && domainBusy.value.action === 'probe') return;
    domainBusy.value = { hostname, action: 'probe' };
    try {
      const result = await api.probeCustomDomain(projectId, hostname);
      probe.value = { ...probe.value, [hostname]: result };
    } catch (err) {
      probe.value = {
        ...probe.value,
        [hostname]: { error: err instanceof ApiError ? err.message : String(err) },
      };
    } finally {
      if (domainBusy.value?.hostname === hostname && domainBusy.value.action === 'probe') {
        domainBusy.value = null;
      }
    }
  }

  /**
   * Engine dropdown handler. Resets version to the new engine's default
   * because version strings don't carry across engines — node's '22' isn't
   * a valid python tag, etc. The server re-validates on save and would 400
   * otherwise; pre-emptive reset avoids that round-trip.
   */
  function onEngineChanged(next: Engine) {
    draftEngine.value = next;
    draftEngineVersion.value = DEFAULT_ENGINE_VERSION[next];
  }

  function onEngineVersionChanged(next: string) {
    draftEngineVersion.value = next;
  }

  /**
   * Framework dropdown handler. When the picked framework is engine-coupled
   * (PHP frameworks → php, Python frameworks → python), snap the engine to
   * that framework's default via `defaultEngineForFramework`. Saves a second
   * dropdown pick for the common case (Laravel → PHP, Django → Python).
   * 'auto' leaves the engine alone (means "no framework preference").
   *
   * The cascading onEngineChanged call also resets the version to the new
   * engine's default — version strings don't carry across engines.
   */
  function onFrameworkChanged(next: Framework) {
    draftFramework.value = next;
    const defaultEngine = defaultEngineForFramework(next);
    if (defaultEngine && defaultEngine !== draftEngine.value) {
      onEngineChanged(defaultEngine);
    }
  }

  async function onSave() {
    if (busy.value || state.value.kind !== 'ready') return;
    const name = draftName.value;
    const framework = draftFramework.value;
    const branch = draftBranch.value;
    const repo = draftRepo.value;
    if (!name.trim()) {
      message.value = { kind: 'error', text: 'Name cannot be empty.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      // Server treats PATCH as idempotent; sending unchanged fields is fine.
      // Empty/undefined fields are skipped server-side, so the framework list
      // placeholder and branch default survive.
      //
      // Engine + engineVersion are always sent together: the server resolves
      // them as a pair (engine swap invalidates the previous version) and
      // validates the version against ENGINE_VERSIONS[engine].
      const updated = await api.updateProject(projectId, {
        name: name.trim(),
        framework: framework || undefined,
        engine: draftEngine.value,
        engineVersion: draftEngineVersion.value,
        branch: branch.trim() || undefined,
        repo: repo.trim() || undefined,
      });
      // Refresh draft state from server response so normalized values
      // (e.g., trimmed names, default branch) reflect in the inputs.
      draftName.value = updated.name;
      draftBranch.value = updated.gitSource.branch;
      draftFramework.value = updated.framework;
      draftRepo.value = updated.gitSource.repo;
      const updatedEngine: Engine = updated.engine ?? 'node';
      draftEngine.value = updatedEngine;
      draftEngineVersion.value = updated.engineVersion ?? DEFAULT_ENGINE_VERSION[updatedEngine];
      setCachedProject(updated);
      message.value = {
        kind: 'success',
        text: 'Saved. New deployments will use the updated config.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onZipSelected(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    if (!file) {
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      zipMessage.value = {
        kind: 'error',
        text: `Zip is ${formatBytes(file.size)} — max is ${formatBytes(MAX_ZIP_BYTES)}.`,
      };
      el.value = '';
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      return;
    }
    zipMessage.value = null;
    zipFileName.value = file.name;
    zipInspecting.value = true;
    zipBytes.value = new ArrayBuffer(0);
    zipInspection.value = null;

    const bytes = await file.arrayBuffer();
    // Inspect for preview — name + script count. We don't offer to change them
    // here; the server preserves the existing picks when names match.
    let preview: { name: string; engine: string; scriptsCount: number } | null = null;
    try {
      const inspection = await inspectZip(bytes);
      const name =
        typeof inspection.packageJson?.['name'] === 'string'
          ? inspection.packageJson['name'].trim()
          : file.name.replace(/\.zip$/i, '');
      const scripts = inspection.packageJson?.['scripts'];
      const scriptsCount =
        scripts && typeof scripts === 'object' && !Array.isArray(scripts)
          ? Object.keys(scripts).length
          : 0;
      preview = { name, engine: '(unchanged)', scriptsCount };
    } catch (err) {
      console.warn('[Settings] zip inspection failed:', err);
      // Don't fail the whole upload — the server validates magic bytes + size
      // itself; client-side inspection is purely for the preview. If it
      // failed, we proceed with no preview and let the upload speak for itself.
    }

    zipInspection.value = preview;
    zipBytes.value = bytes;
    zipInspecting.value = false;
  }

  async function onReupload() {
    if (zipUploading.value) return;
    if (zipBytes.value.byteLength === 0) {
      zipMessage.value = { kind: 'error', text: 'Pick a zip file first.' };
      return;
    }
    zipUploading.value = true;
    zipMessage.value = null;
    try {
      const result = await api.reuploadProjectZip(projectId, zipBytes.value);
      zipMessage.value = {
        kind: 'success',
        text: `Uploaded. Deployment ${result.deployment.id.slice(0, 8)} is now ${result.deployment.status}.`,
      };
      // Clear the picker so the same file can be selected again if needed.
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      // Refresh the uploaded-at timestamp on the page.
      if (state.value.kind === 'ready') {
        state.value = {
          ...state.value,
          zipUploadedAt: result.project.zipUploadedAt,
        };
      }
    } catch (err) {
      zipMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      zipUploading.value = false;
    }
  }

  /**
   * DELETE /api/projects/:id. Same handler as Overview's danger zone —
   * duplicated intentionally so either entry point works. Server tears down
   * all k8s resources (Deployment, Service, Ingress, cloudflared connector)
   * and clears custom-domain cert config; Harbor images are retained.
   * On success, the project cache is invalidated + the user is bounced to
   * the projects list.
   */
  async function onDeleteProject() {
    if (deleting.value) return;
    const name = draftName.value || 'this project';
    const msg =
      `Delete project "${name}"?\n\n` +
      `This tears down ALL deployments, ingresses, custom-domain certificates, ` +
      `env-vars, and VCS tokens. Harbor images are kept. This cannot be undone.`;
    if (!window.confirm(msg)) return;
    deleting.value = true;
    try {
      await api.deleteProject(projectId);
      clearCachedProject(projectId);
      router.push('/projects');
    } catch (err) {
      window.alert(`Failed to delete project: ${(err as Error).message}`);
    } finally {
      deleting.value = false;
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      return div(
        PageHeader({
          icon: GearIcon(18),
          title: 'Settings',
          subtitle: 'Project configuration. Provider cannot be changed — create a new project for that.',
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : null,
        ),
        Section(
          {
            title: 'General',
            subtitle: 'Project name + framework. Engine auto-couples from framework on save.',
          },
          div(
            { className: 'settings__row' },
            input({
              className: 'settings__input settings__input--name',
              type: 'text',
              placeholder: 'Project name',
              ...bindValue(draftName),
            }),
            // Framework dropdown — wrapped in reactive so programmatic
            // updates (initial load, save response) re-render the
            // <option selected> markers so the visible selection follows
            // state. Mirrors the engine select pattern below.
            reactive(draftFramework, (fw) =>
              select(
                {
                  id: 'settings-framework',
                  className: 'settings__input settings__input--framework',
                  onchange: (e: Event) => {
                    onFrameworkChanged((e.target as HTMLSelectElement).value as Framework);
                  },
                },
                ...FRAMEWORKS.map((opt) =>
                  option({ value: opt, selected: opt === fw }, opt)
                )
              )
            ),
            reactive(busy, (b) =>
              button(
                {
                  className: 'btn btn--primary',
                  onclick: onSave,
                  disabled: b,
                },
                b ? 'Saving…' : 'Save settings'
              )
            )
          ),
        ),
        Section(
          {
            title: 'Runtime',
            subtitle: 'Engine + version used for builds and the running pod.',
          },
          div(
            { className: 'settings__row' },
            // Engine dropdown — wrapped in reactive so programmatic updates
            // (none here, but defensive) re-render the <option selected>
            // markers. Plain select would lose the visual selection on
            // re-render otherwise.
            reactive(draftEngine, (en) =>
              div(
                { className: 'settings__field' },
                label({ for: 'settings-engine', className: 'settings__field-label' }, 'Engine'),
                select(
                  {
                    id: 'settings-engine',
                    className: 'settings__input settings__input--engine',
                    onchange: (e: Event) => {
                      onEngineChanged((e.target as HTMLSelectElement).value as Engine);
                    },
                  },
                  ...ENGINES.map((opt) =>
                    option({ value: opt, selected: opt === en }, opt)
                  )
                )
              )
            ),
            // Version dropdown — options depend on engine, selection follows
            // draftEngineVersion. Flat reactive on a computed combines both
            // signals so we re-render on either change (avoiding the nested-
            // reactive subscription-drop quirk — see ProjectCreate.ts note).
            reactive(
              computed(
                [draftEngine, draftEngineVersion],
                (en, v) => ({ en, v })
              ),
              ({ en, v }) => {
                const versions = ENGINE_VERSIONS[en];
                // Defense in depth: if draft holds a stale version that's
                // not in the new engine's allowlist (e.g. mid-engine-swap
                // race), snap the displayed selection to the engine's
                // default rather than rendering an empty selection.
                const current = versions.includes(v)
                  ? v
                  : DEFAULT_ENGINE_VERSION[en];
                return div(
                  { className: 'settings__field' },
                  label(
                    { for: 'settings-engine-version', className: 'settings__field-label' },
                    'Engine version'
                  ),
                  select(
                    {
                      id: 'settings-engine-version',
                      className: 'settings__input settings__input--engine-version',
                      onchange: (e: Event) => {
                        onEngineVersionChanged((e.target as HTMLSelectElement).value);
                      },
                    },
                    ...versions.map((opt) =>
                      option({ value: opt, selected: opt === current }, opt)
                    )
                  )
                );
              }
            )
          ),
        ),
        Section(
          {
            title: 'Source',
            subtitle: 'Repository + tracked branch. Read-only for zip-uploaded projects.',
          },
          div(
            { className: 'settings__row' },
            input({
              className: 'settings__input settings__input--repo',
              type: 'text',
              placeholder: 'owner/repo',
              ...bindValue(draftRepo),
            }),
            input({
              className: 'settings__input settings__input--branch',
              type: 'text',
              placeholder: 'branch',
              ...bindValue(draftBranch),
            })
          ),
          p(
            { className: 'muted' },
            `Provider stays fixed at ${s.provider}. Use Delete project (below) + Create to switch providers.`,
          ),
        ),
        // ─── Resource limits section ────────────────────────────────────────
        // Owner-or-admin only. Six inputs (network hidden — project-scoped
        // network is meaningless since egress is CF-account-attributed). When
        // the project has its own override, badge shows "project-specific";
        // otherwise "inherited from owner". "Reset to owner defaults" clears
        // the override (sends null). Wrapped in a reactive over authState.user
        // + ownerId so the badge + section re-render correctly on auth state
        // changes (not that those happen often, but defensive).
        reactive(
          computed(
            [authState.user, ownerId],
            (me, oid) => ({ me, oid })
          ),
          ({ me, oid }) => {
            // Hide the whole section for non-owners (and non-admins). Viewers
            // still see the limits read-only on the Usage tab.
            const isOwner = me != null && oid != null && me.id === oid;
            const canEdit = isOwner || me?.isAdmin === true;
            if (!canEdit) return null;
            return Section(
              {
                title: 'Resource limits',
                subtitle:
                  "Per-project ceilings applied at deploy time. When no override is set, the project inherits the owner's limits (or platform defaults). Network is not shown here — it's metered per CF account on /settings/usage.",
              },
              // Status badge: project-specific vs inherited. Drives the
              // "Reset to owner defaults" button's visibility too — only
              // meaningful when there's an override to clear.
              reactive(projectHasOverride, (has) =>
                div(
                  { className: 'settings__hint' },
                  has
                    ? 'Using project-specific limits. Save to update them or reset to re-inherit.'
                    : "No project-specific limits set — inheriting the owner's limits (or platform defaults). Editing + Save creates an override."
                )
              ),
              div(
                { className: 'resource-limits-grid' },
                LimitsField({
                  label: 'Project memory (MiB)',
                  defaultValue: DEFAULT_PROJECT_LIMITS.maxMemoryMi,
                  maxValue: userLimits.value.maxMemoryMi,
                  state: draftMaxMemoryMi,
                  disabled: limitsBusy.value,
                }),
                LimitsField({
                  label: 'Project CPU (m)',
                  defaultValue: DEFAULT_PROJECT_LIMITS.maxCpuM,
                  maxValue: userLimits.value.maxCpuM,
                  state: draftMaxCpuM,
                  disabled: limitsBusy.value,
                }),
                LimitsField({
                  label: 'Disk ceiling (GiB)',
                  defaultValue: DEFAULT_PROJECT_LIMITS.maxDiskGi,
                  maxValue: userLimits.value.maxDiskGi,
                  state: draftMaxDiskGi,
                  disabled: limitsBusy.value,
                })
              ),
              reactive(limitsMessage, (msg) =>
                msg
                  ? p(
                      { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                      msg.text
                    )
                  : null
              ),
              div(
                { className: 'resource-limits-actions' },
                reactive(
                  computed(
                    [projectHasOverride, limitsBusy],
                    (has, busy) => ({ has, busy })
                  ),
                  ({ has, busy }) =>
                    has
                      ? button(
                          {
                            className: 'btn',
                            onclick: () => {
                              void onResetResourceLimits();
                            },
                            disabled: busy,
                          },
                          'Reset to owner defaults'
                        )
                      : null
                ),
                reactive(limitsBusy, (busy) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: () => {
                        void onSaveResourceLimits();
                      },
                      disabled: busy,
                    },
                    busy ? 'Saving…' : 'Save limits'
                  )
                )
              )
            );
          }
        ),
        // ─── Custom domains section ─────────────────────────────────────────
        // Consolidated into a single Section so the card chrome (border +
        // title + subtitle) wraps every sub-piece. Two top-level branches:
        //   1. cf?.selected → full section: binding picker, description,
        //      add-domain form, per-domain list, inline diagnosis/probe
        //      panels. Children stay as independent reactive() blocks so
        //      each sub-piece keeps its own subscription (no global re-render
        //      when one input changes).
        //   2. cf && !cf.selected → CTA: the owner gets an actionable link
        //      to /settings; collaborators get a static message.
        //   3. cf is null → section not rendered yet (still loading).
        reactive(cloudflare, (cf) => {
          // CTA branch — owner sees a link, collaborator sees static msg.
          if (cf && !cf.selected) {
            return Section(
              {
                title: 'Custom domains',
                subtitle: 'Add branded URLs that route to this project via Cloudflare Tunnel.',
              },
              reactive(
                computed(
                  [cloudflare, ownerId, authState.user],
                  (cf2, oid, me) => ({ cf: cf2, oid, me })
                ),
                ({ cf: cf2, oid, me }) => {
                  if (!cf2) return null;
                  return p(
                    { className: 'muted' },
                    me && oid === me.id
                      ? cf2.available.length > 0
                        ? [
                            'Pick a Cloudflare account for this project to enable custom domains (dropdown appears here once a route is selected). If you need a new account, add one in ',
                            a({ href: '/settings' }, 'Settings'),
                            '.',
                          ]
                        : cf2.platformDefault
                          ? 'A platform default is configured — ask the owner to select it above to enable custom domains.'
                          : [
                              'Add a Cloudflare account in ',
                              a({ href: '/settings' }, 'Settings'),
                              ' to enable custom domains on this project, or ask the operator to configure the platform default.',
                            ]
                      : 'The project owner must add a Cloudflare account (or the operator must configure the platform default) before custom domains can be added.'
                  );
                }
              )
            );
          }
          // Full section — CF route is available.
          if (!cf?.selected) return null;
          return Section(
            {
              title: 'Custom domains',
              subtitle: 'Add branded URLs that route to this project via Cloudflare Tunnel.',
              action: reactive(showDomainHelp, (show) =>
                button(
                  {
                    className: 'btn btn--ghost btn--small',
                    onclick: () => {
                      showDomainHelp.value = !showDomainHelp.value;
                    },
                  },
                  show ? 'Hide help' : 'How does this work?'
                )
              ),
            },
            // CF binding picker — owner can swap accounts; collaborators see
            // the disabled current selection. Reactive over BOTH cloudflare
            // (option list / selected updates) AND cfBindingBusy (disabled
            // state during PATCH).
            reactive(
              computed(
                [cloudflare, cfBindingBusy],
                (cf2, busy) => ({ cf: cf2, busy })
              ),
              ({ cf: cf2, busy }) => {
                if (!cf2) return null;
                const current = selectedPickerValue(cf2);
                const isOwner =
                  ownerId.value !== null &&
                  authState.user.value?.id === ownerId.value;
                const opts: VNode[] = [];
                if (cf2.platformDefault) {
                  opts.push(
                    option({
                      value: 'platform-default',
                      selected: current === 'platform-default',
                    }, `Platform default (operator) — ${cf2.platformDefault.cnameTarget}`)
                  );
                }
                for (const acct of cf2.available) {
                  opts.push(
                    option({
                      value: acct.id,
                      selected: current === acct.id,
                    }, `${acct.label || 'Untitled account'} — ${acct.cnameTarget}`)
                  );
                }
                return div(
                  {
                    className: 'cf-binding-row',
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      flexWrap: 'wrap',
                      marginBottom: '12px',
                    },
                  },
                  label(
                    {
                      for: 'cf-account-picker',
                      className: 'muted',
                      style: { fontWeight: '600' },
                    },
                    'Routes through:'
                  ),
                  select(
                    {
                      id: 'cf-account-picker',
                      className: 'settings__input',
                      style: { minWidth: '320px' },
                      disabled: !isOwner || busy,
                      onchange: (e: Event) => {
                        const next = (e.target as HTMLSelectElement).value;
                        void onCfBindingChange(next);
                      },
                    },
                    ...opts
                  ),
                  busy ? span({ className: 'muted' }, 'Switching…') : null
                );
              }
            ),
            p(
              { className: 'muted' },
              'Attach a domain you own (e.g. ',
              code('myapp.com'),
              ') so this project is reachable at a branded URL. The domain ',
              strong('must be on Cloudflare'),
              ' — add a proxied (orange-cloud) CNAME pointing at ',
              code(selectedCnameTarget(cf)),
              ' ',
              copyButton(selectedCnameTarget(cf)),
              ', then click Verify. SSL is auto-issued via Cloudflare Universal SSL.'
            ),
            // Inline help panel — toggled by the action button. Reads
            // cloudflare.value directly for the CNAME target because it's
            // stable within a single selected route.
            reactive(showDomainHelp, (show) =>
              show && cloudflare.value?.selected
                ? div(
                    {
                      className: 'domain-help',
                      style: {
                        margin: '12px 0px',
                        padding: '16px 20px',
                        background: 'var(--bg-subtle, #f6f8fa)',
                        border: '1px solid var(--border, #d0d7de)',
                        borderRadius: '8px',
                      },
                    },
                    h3(
                      { style: { marginTop: '0', marginBottom: '12px' } },
                      'How custom domains work'
                    ),
                    ol(
                      li(
                        strong('Add your domain. '),
                        'Type the hostname (e.g. ',
                        code('myapp.com'),
                        ' or ',
                        code('www.myapp.com'),
                        ') into the box below and click ',
                        strong('Add domain'),
                        '. It appears in the list as ',
                        span({ className: 'badge badge--pending' }, 'Pending'),
                        '.'
                      ),
                      li(
                        strong('Create a CNAME record at your registrar. '),
                        'Log into wherever the DNS for your domain lives (Cloudflare, Namecheap, GoDaddy, Route 53, …) and add:',
                        ul(
                          li(strong('Type: '), code('CNAME')),
                          li(strong('Name / Host: '), code('myapp.com'), ' (or the subdomain you want, e.g. ', code('www'), ')'),
                          li(
                            strong('Target / Points to: '),
                            code(selectedCnameTarget(cloudflare.value)),
                            ' ',
                            copyButton(selectedCnameTarget(cloudflare.value))
                          )
                        )
                      ),
                      li(
                        strong('Use a Cloudflare-managed domain. '),
                        'Your domain ',
                        strong('must'),
                        ' be on Cloudflare for custom-domain routing to work. The CNAME target (',
                        code(selectedCnameTarget(cloudflare.value)),
                        ') is an internal Cloudflare Tunnel hostname that returns a non-routable address — Cloudflare only intercepts it when the parent zone is on Cloudflare. If your domain is at another registrar (Namecheap, GoDaddy, Z.com, Route 53, …), move its nameservers to Cloudflare first (free) at dash.cloudflare.com → Add a Site. Then add the CNAME in the Cloudflare dashboard as a Proxied (orange-cloud) record so SSL is auto-issued via Cloudflare Universal SSL.'
                      ),
                      li(
                        strong('Wait for DNS propagation. '),
                        'Usually 1–5 minutes. Some registrars can take up to 30. You can check with ',
                        code('dig myapp.com'),
                        ' or ',
                        code('nslookup myapp.com'),
                        ' — propagation is done when the CNAME answer matches the target.'
                      ),
                      li(
                        strong('Click Verify. '),
                        'We do a public DNS lookup and confirm the CNAME points at our tunnel. On match, the status flips to ',
                        span({ className: 'badge badge--success' }, 'Active'),
                        ' and the domain is live.'
                      ),
                      li(
                        strong('First visit may take a few minutes. '),
                        'For a brand-new hostname, the Cloudflare Universal SSL cert takes 5–60 min to issue on the first request; subsequent domains on the same zone are fast. Until the cert is ready, a Cloudflare SSL handshake page may appear — refresh after a few minutes.'
                      )
                    ),
                    p(
                      { className: 'muted', style: { marginTop: '12px', marginBottom: '0' } },
                      strong('Tips: '),
                      'the domain must be managed by Cloudflare — this platform routes traffic through a Cloudflare Tunnel, which only works when CF controls the zone. If your domain is at another registrar, transfer its nameservers to Cloudflare (free) at dash.cloudflare.com → Add a Site. Apex domains (',
                      code('myapp.com'),
                      ') work on Cloudflare via CNAME flattening. Wildcard custom domains (',
                      code('*.myapp.com'),
                      ') are not supported yet. Removing a domain cleans up both the DNS routing and the tunnel rule.'
                    )
                  )
                : null
            ),
            // Add-domain form. Reactive over addingDomain + draftDomain so
            // the button's disabled state tracks both.
            div(
              { className: 'settings__row' },
              input({
                className: 'settings__input',
                type: 'text',
                placeholder: 'myapp.com',
                ...bindValue(draftDomain),
              }),
              reactive(
                computed(
                  [addingDomain, draftDomain],
                  (busy, draft) => ({ busy, hasText: draft.trim().length > 0 })
                ),
                ({ busy, hasText }) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: onAddDomain,
                      disabled: busy || !hasText,
                    },
                    busy ? 'Adding…' : 'Add domain'
                  )
              )
            ),
            // Per-domain list. Reactive over BOTH customDomains AND domainBusy
            // so verify/remove buttons reflect in-flight state.
            reactive(
              computed(
                [customDomains, domainBusy],
                (domains, busy) => ({ domains, busy })
              ),
              ({ domains, busy }) =>
                domains.length === 0
                  ? null
                  : ul(
                      { className: 'domain-list' },
                      ...domains.map((d) => {
                        const isVerifying =
                          busy?.hostname === d.hostname && busy.action === 'verify';
                        const isRemoving =
                          busy?.hostname === d.hostname && busy.action === 'remove';
                        const isDiagnosing =
                          busy?.hostname === d.hostname && busy.action === 'diagnose';
                        const isReprobing =
                          busy?.hostname === d.hostname && busy.action === 'reprobe';
                        const isProbing =
                          busy?.hostname === d.hostname && busy.action === 'probe';
                        const cname = selectedCnameTarget(cf);
                        return li(
                          { className: 'domain-list__item', key: d.hostname },
                          div(
                            { className: 'domain-list__row' },
                            span({
                              className: `domain-list__dot domain-list__dot--${d.status}`,
                            }),
                            code({ className: 'domain-list__hostname' }, d.hostname),
                            statusBadge(d.status),
                            div(
                              { className: 'domain-list__actions' },
                              button(
                                {
                                  className: 'btn btn--secondary btn--small',
                                  onclick: () => onVerifyDomain(d.hostname),
                                  disabled: busy !== null || isVerifying,
                                },
                                isVerifying ? 'Verifying…' : 'Verify'
                              ),
                              button(
                                {
                                  className: 'btn btn--ghost btn--small',
                                  onclick: () => onDiagnoseDomain(d.hostname),
                                  disabled: isDiagnosing,
                                },
                                isDiagnosing ? 'Diagnosing…' : 'Diagnose'
                              ),
                              button(
                                {
                                  className: 'btn btn--ghost btn--small',
                                  onclick: () => onReprobeDomain(d.hostname),
                                  disabled: busy !== null || isReprobing,
                                },
                                isReprobing ? 'Re-provisioning…' : 'Re-provision'
                              ),
                              button(
                                {
                                  className: 'btn btn--ghost btn--small',
                                  onclick: () => onProbeDomain(d.hostname),
                                  disabled: isProbing,
                                },
                                isProbing ? 'Probing…' : 'Probe'
                              ),
                              button(
                                {
                                  className: 'btn btn--ghost btn--small',
                                  onclick: () => onRemoveDomain(d.hostname),
                                  disabled: busy !== null || isRemoving,
                                },
                                isRemoving ? 'Removing…' : 'Remove'
                              )
                            )
                          ),
                          d.status === 'active'
                            ? null
                            : div(
                                { className: 'domain-list__hint muted' },
                                d.status === 'failed' && d.lastError
                                  ? p({ className: 'form__error' }, d.lastError)
                                  : null,
                                p(
                                  'Add this CNAME on Cloudflare (domain must be CF-managed, proxied orange-cloud):',
                                  ul(
                                    li(strong('Name/Host: '), code(d.hostname)),
                                    li(
                                      strong('Target/Points to: '),
                                      code(cname),
                                      ' ',
                                      copyButton(cname)
                                    ),
                                    li(
                                      'Record must be Proxied (orange cloud), not DNS-only.'
                                    )
                                  )
                                )
                              ),
                          reactive(
                            computed(
                              [diagnosis],
                              (map) => map[d.hostname]
                            ),
                            (entry) => (entry ? diagnosisPanel(entry) : null)
                          ),
                          reactive(
                            computed(
                              [probe],
                              (map) => map[d.hostname]
                            ),
                            (entry) => (entry ? probePanel(entry) : null)
                          )
                        );
                      })
                    )
            ),
            reactive(domainMessage, (msg) =>
              msg
                ? p(
                    { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                    msg.text
                  )
                : null
            )
          );
        }),
        // ─── Re-upload zip section (zip-sourced projects only) ──────────────
        // Visible only when sourceKind='zip'. Renders a file picker that
        // inspects the chosen zip client-side (preview name + script count)
        // and an Upload button that POSTs the raw bytes to /reupload-zip.
        // Server-side the upload re-detects scripts + strip prefix, preserves
        // the user's prior script picks when names still match, and triggers
        // an immediate deployment.
        s.sourceKind === 'zip'
          ? Section(
              {
                title: 'Re-upload zip',
                subtitle: 'Push a fresh zip to deploy an updated snapshot. Script picks are preserved when names still exist.',
              },
              s.zipUploadedAt
                ? p(
                    { className: 'muted' },
                    strong('Last upload: '),
                    new Date(s.zipUploadedAt).toLocaleString()
                  )
                : div(),
              div(
                { className: 'settings__row' },
                input({
                  type: 'file',
                  accept: '.zip,application/zip',
                  onchange: onZipSelected,
                  style: { flex: '1' },
                }),
                reactive(zipUploading, (uploading) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: onReupload,
                      disabled:
                        uploading ||
                        zipInspecting.value ||
                        zipBytes.value.byteLength === 0,
                    },
                    uploading
                      ? 'Uploading…'
                      : zipInspecting.value
                        ? 'Inspecting…'
                        : 'Upload and deploy'
                  )
                )
              ),
              reactive(zipInspecting, (inspecting) =>
                inspecting ? p({ className: 'muted' }, 'Inspecting package.json…') : div()
              ),
              reactive(zipInspection, (preview) =>
                preview
                  ? div(
                      { className: 'muted' },
                      ul(
                        li(strong('Detected name: '), code(preview.name)),
                        li(strong('Scripts found: '), code(String(preview.scriptsCount))),
                        li(
                          'Engine + script picks preserved from prior deploy (server re-validates each name).'
                        )
                      )
                    )
                  : div()
              ),
              reactive(zipMessage, (msg) =>
                msg
                  ? p(
                      { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                      msg.text
                    )
                  : div()
              )
            )
          : div(),
        // ─── Danger zone ──────────────────────────────────────────────────────
        // Mirrors Overview's danger zone. DELETE tears down all k8s resources
        // (Deployment, Service, Ingress, cloudflared connector, custom-domain
        // certs) and clears the DB row; Harbor images are retained. Two entry
        // points (here + Overview) are intentional — both hit the same
        // idempotent endpoint.
        Section(
          {
            title: 'Danger zone',
            subtitle: 'Deleting tears down all deployments, ingresses, certificates, env-vars, and VCS tokens. Harbor images are retained.',
            danger: true,
          },
          reactive(deleting, (d) =>
            button(
              {
                className: 'btn btn--danger',
                onclick: onDeleteProject,
                disabled: d,
              },
              d ? 'Deleting…' : 'Delete project'
            )
          )
        )
      );
    })
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

/**
 * LimitsField — single labeled number input for the Resource limits Section.
 * Mirrors the pattern in `settings/ResourceLimitsEditor.ts`'s `Field` helper
 * (uncontrolled input seeded from a `createState<string>`; oninput writes back
 * to state). Hint line shows the platform default + the owner's user-level
 * ceiling so the user has a reference point without having to look it up.
 *
 * Empty input (= "unlimited") is the legitimate null state — placeholder text
 * shows "Unlimited", and `maxValue === null` (= owner ceiling unlimited)
 * suppresses the `max` attribute and renders "Unlimited" on the hint line.
 */
function LimitsField(props: {
  label: string;
  defaultValue: number | null;
  maxValue: number | null;
  state: ReturnType<typeof createState<string>>;
  disabled: boolean;
}): VNode {
  return div(
    { className: 'resource-limits-field' },
    label({ className: 'resource-limits-field__label' }, props.label),
    reactive(props.state, (v) =>
      input({
        type: 'number',
        className: 'settings__input',
        min: '0',
        ...(props.maxValue !== null ? { max: String(props.maxValue) } : {}),
        placeholder: 'Unlimited',
        value: v,
        disabled: props.disabled,
        oninput: (e: Event) => {
          props.state.value = (e.target as HTMLInputElement).value;
        },
      })
    ),
    span(
      { className: 'resource-limits-field__hint' },
      'default: ',
      strong(props.defaultValue === null ? 'Unlimited' : String(props.defaultValue)),
      ' · max: ',
      strong(props.maxValue === null ? 'Unlimited' : String(props.maxValue))
    )
  );
}

/**
 * Gear / cog icon for the Settings page header. Matches the inline-icon
 * convention used across the redesigned pages: currentColor stroke, 2px
 * weight, rounded line caps. Sized by the caller.
 */
function GearIcon(size: number): VNode {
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
    svgPath({ d: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' }),
    svgPath({
      d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
    })
  );
}


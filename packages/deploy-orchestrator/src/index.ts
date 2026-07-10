import {
  createDeployment,
  createService,
  getService,
  replaceService,
  createIngress,
  getIngress,
  replaceIngress,
  createSecret,
  deleteDeployment,
  deleteService,
  deleteIngress,
  deleteSecret,
  type V1Secret,
} from '@web-deploy/k8s-client';
import {
  createAppDeploymentManifest,
  createAppServiceManifest,
  createAppIngressManifest,
  createProjectStableServiceManifest,
  createProjectStableIngressManifest,
} from './manifests.ts';

const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';
const APPS_BASE_DOMAIN = process.env.APPS_BASE_DOMAIN;
if (!APPS_BASE_DOMAIN) {
  throw new Error(
    'APPS_BASE_DOMAIN env var is required (e.g. apps.yourdomain.com)'
  );
}

// Live URLs are HTTPS at the apex (no port suffix). Cloudflare terminates TLS
// at its edge; the public DNS for *.${APPS_BASE_DOMAIN} resolves to CF Edge
// which serves 443. Inside the cluster the Ingress is HTTP only — see
// manifests.ts.
function buildAppUrl(host: string): string {
  return `https://${host}/`;
}

/**
 * Per-framework container port. Static-output frameworks (static, vite,
 * elit + the SPA frameworks react/vue/angular/svelte/solid/preact/lit +
 * Astro's static-output mode) listen on port 80 (nginx). SSR meta-frameworks
 * (next, nuxt, sveltekit, remix) and backend frameworks (nestjs, express,
 * fastify, hono, adonis, elysia) listen on 4000 (Node.js runtime via the
 * universal engine Dockerfile or framework-specific factories).
 *
 * Frameworks not in this map (typos, future additions) fall back to 4000
 * rather than 400-ing, since the universal engine Dockerfile always exposes
 * 4000 and we want unknown frameworks to deploy successfully.
 */
const FRAMEWORK_PORT: Record<string, number> = {
  // Legacy + SPA frameworks (nginx on 80).
  static: 80,
  vite: 80,
  elit: 80,
  react: 80,
  vue: 80,
  angular: 80,
  svelte: 80,
  solid: 80,
  preact: 80,
  lit: 80,
  // Astro v1 — static output via nginx (same port as SPA).
  astro: 80,
  // SSR + backend frameworks (Node.js on 4000).
  next: 4000,
  nuxt: 4000,
  sveltekit: 4000,
  remix: 4000,
  nestjs: 4000,
  express: 4000,
  fastify: 4000,
  hono: 4000,
  adonis: 4000,
  elysia: 4000,
  // Universal default.
  auto: 4000,
};
const DEFAULT_CONTAINER_PORT = 4000;

export interface StartDeployInput {
  deploymentId: string;
  projectId: string;
  framework: string;
  imageTag: string;
  envVars?: Record<string, string>;
  /**
   * Full host segment for the per-deployment URL (the part before
   * `.${APPS_BASE_DOMAIN}`). Required — callers (control-plane's build
   * pipeline) compute it from sha + slug + username so the deploy URL looks
   * like `<short-sha>-<slug>-<username>.<base>` instead of a bare UUID.
   *
   * The project-stable URL (`<slug>.<base>`) is handled separately by
   * applyProjectStableRouting — that one doesn't need to be passed here.
   */
  host: string;
  /**
   * Per-deploy memory cap in MiB, stamped on the pod's `resources.limits`.
   * Sourced from the project owner's per-deploy limit by the control plane.
   * `null` = unlimited (the limits block for this dimension is omitted; only
   * a safe `requests` fallback is applied).
   */
  memoryMi: number | null;
  /**
   * Per-deploy CPU cap in millicores, stamped on the pod's `resources.limits`.
   * Same source/lifecycle as `memoryMi`. `null` = unlimited.
   */
  cpuM: number | null;
}

export interface StartDeployResult {
  namespace: string;
  k8sDeployment: string;
  host: string;
  url: string;
}

function frameworkPort(framework: string): number {
  // Unknown/empty framework resolves to the default (4000) — matches what
  // the universal engine Dockerfile in build-orchestrator exposes.
  const port = FRAMEWORK_PORT[framework];
  return port ?? DEFAULT_CONTAINER_PORT;
}

function buildHost(hostSegment: string): string {
  return `${hostSegment}.${APPS_BASE_DOMAIN}`;
}

function buildEnvSecret(deploymentId: string, envVars: Record<string, string>): V1Secret {
  return {
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: {
      name: `env-app-${deploymentId}`,
      namespace: APPS_NAMESPACE,
    },
    type: 'Opaque',
    stringData: envVars,
  } as V1Secret;
}

export async function startDeploy(input: StartDeployInput): Promise<StartDeployResult> {
  const containerPort = frameworkPort(input.framework);
  const host = buildHost(input.host);
  const envVars = input.envVars ?? {};
  const hasEnv = Object.keys(envVars).length > 0;
  const envSecretName = hasEnv ? `env-app-${input.deploymentId}` : undefined;
  const manifestsInput = {
    deploymentId: input.deploymentId,
    projectId: input.projectId,
    namespace: APPS_NAMESPACE,
    imageTag: input.imageTag,
    containerPort,
    host,
    envSecretName,
    memoryMi: input.memoryMi,
    cpuM: input.cpuM,
  };

  // Drop any previous objects so re-deploys don't 409 on Ingress name collision.
  await teardownDeploy(input.deploymentId);

  if (hasEnv) {
    try {
      await createSecret(APPS_NAMESPACE, buildEnvSecret(input.deploymentId, envVars));
    } catch (err) {
      console.error('[deploy-orchestrator] createSecret failed', err);
      throw err;
    }
  }

  const deployment = createAppDeploymentManifest(manifestsInput);
  const service = createAppServiceManifest(manifestsInput);
  const ingress = createAppIngressManifest(manifestsInput);

  try {
    await createDeployment(APPS_NAMESPACE, deployment);
  } catch (err) {
    console.error('[deploy-orchestrator] createDeployment failed', err);
    throw err;
  }
  try {
    await createService(APPS_NAMESPACE, service);
  } catch (err) {
    console.error('[deploy-orchestrator] createService failed', err);
    throw err;
  }
  try {
    await createIngress(APPS_NAMESPACE, ingress);
  } catch (err) {
    console.error('[deploy-orchestrator] createIngress failed', err);
    throw err;
  }

  return {
    namespace: APPS_NAMESPACE,
    k8sDeployment: deployment.metadata!.name!,
    host,
    url: buildAppUrl(host),
  };
}

export async function teardownDeploy(deploymentId: string): Promise<void> {
  const name = `app-${deploymentId}`;
  await Promise.all([
    deleteIngress(APPS_NAMESPACE, name),
    deleteService(APPS_NAMESPACE, name),
    deleteDeployment(APPS_NAMESPACE, name),
    deleteSecret(APPS_NAMESPACE, `env-app-${deploymentId}`),
  ]);
}

// ─── Project-stable routing ────────────────────────────────────────────────
//
// See manifests.ts for the design. Public surface: `projectStableUrl` lets
// callers compute the stable URL from the project slug without touching k8s
// (used to surface on the dashboard even before the first deploy succeeds),
// and `applyProjectStableRouting` is the side-effectful "point the stable
// Service at deployment X" call, invoked once per successful main-branch deploy.
//
// The stable URL host is derived from the project SLUG (DNS-safe name), not
// the projectId — `https://<slug>.<APPS_BASE_DOMAIN>/`. k8s resource names
// (Service/Ingress `app-<projectId>-stable`) keep using the projectId because
// (a) slugs can collide on rename, (b) projectId is guaranteed-unique already,
// and (c) we don't want a rename to require renaming k8s resources. The Ingress
// `host` field is the only place the slug shows up at the k8s layer.

export function projectStableUrl(slug: string): string {
  return buildAppUrl(`${slug}.${APPS_BASE_DOMAIN}`);
}

/**
 * Idempotent: ensure the project's stable Service + Ingress exist, then point
 * the stable Service at the freshly-ready deployment by patching its selector.
 * Safe to call on every deploy — the Ingress is only created once (its host is
 * fixed per-project), and the Service selector is a cheap PUT.
 *
 * We look up the deployment's container port via the framework map (same logic
 * as startDeploy) so the stable Service's targetPort matches what the
 * deployment's pod actually listens on.
 *
 * @param projectId  Used for k8s resource names (`app-<projectId>-stable`).
 * @param slug       Used for the Ingress host (`<slug>.<APPS_BASE_DOMAIN>`).
 *                   Immutable per-project — the host is set on first deploy
 *                   and never re-derived, so renames don't break URLs.
 * @param deploymentId  Labels stamped onto the Service selector so traffic
 *                      routes to this deployment's pods.
 * @param framework     Drives the container port (nginx=80, node=4000, ...).
 * @param customDomainHosts  Active custom-domain hostnames to bake into the
 *                           Ingress rules on first creation. Ignored on
 *                           subsequent calls (Ingress already exists); custom-
 *                           domain add/remove at runtime goes through
 *                           `applyCustomDomainsToIngress`.
 */
export async function applyProjectStableRouting(
  projectId: string,
  slug: string,
  deploymentId: string,
  framework: string,
  customDomainHosts?: string[]
): Promise<{ url: string }> {
  const containerPort = frameworkPort(framework);
  const host = `${slug}.${APPS_BASE_DOMAIN}`;
  const stableServiceName = `app-${projectId}-stable`;
  const stableIngressName = `app-${projectId}-stable`;

  // Selector that points traffic at the freshly-ready deployment. Matches the
  // labels stamped on the deployment's pod template (LABELS in manifests.ts).
  const targetSelector = {
    'app.kubernetes.io/managed-by': 'web-deploy',
    'web-deploy/project-id': projectId,
    'web-deploy/deployment-id': deploymentId,
  };

  // Read-modify-write so we don't blow away labels/metadata that k8s or other
  // controllers may have added. If the Service doesn't exist yet (first deploy
  // for this project), create it with the patched selector already applied.
  const existingService = await getService(APPS_NAMESPACE, stableServiceName);
  if (existingService) {
    const patched: typeof existingService = {
      ...existingService,
      spec: {
        ...(existingService.spec ?? {}),
        // Override the port too in case the framework changed since last deploy
        // (e.g., static → next switches port 80 → 4000). Cheap and correct.
        selector: targetSelector,
        ports: [{ port: 80, targetPort: containerPort, protocol: 'TCP' }],
      },
    };
    try {
      await replaceService(APPS_NAMESPACE, stableServiceName, patched);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] replaceService(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  } else {
    const fresh = createProjectStableServiceManifest({
      projectId,
      namespace: APPS_NAMESPACE,
      containerPort,
    });
    // Stamp the target selector on the just-created empty selector so the
    // first deploy is immediately routable.
    fresh.spec!.selector = targetSelector;
    try {
      await createService(APPS_NAMESPACE, fresh);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] createService(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  }

  // Ingress host never changes per-project, so only create if missing.
  const existingIngress = await getIngress(APPS_NAMESPACE, stableIngressName);
  if (!existingIngress) {
    const ingressManifest = createProjectStableIngressManifest({
      projectId,
      namespace: APPS_NAMESPACE,
      host,
      // Bake active custom domains in on first creation so they're routable
      // the moment the stable Ingress is born. Subsequent add/remove goes
      // through applyCustomDomainsToIngress (read-modify-write on the
      // existing Ingress).
      extraHosts: customDomainHosts,
    });
    try {
      await createIngress(APPS_NAMESPACE, ingressManifest);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] createIngress(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  }

  return { url: buildAppUrl(host) };
}

/**
 * Tear down the project-stable Service + Ingress. Called when a project is
 * deleted entirely. Safe to call even if the resources were never created.
 */
export async function teardownProjectStableRouting(projectId: string): Promise<void> {
  const name = `app-${projectId}-stable`;
  await Promise.all([
    deleteIngress(APPS_NAMESPACE, name),
    deleteService(APPS_NAMESPACE, name),
  ]);
}

// ─── Custom domains (user-owned hostnames) ─────────────────────────────────
//
// Custom domains attach user-owned hostnames (e.g. myapp.com) to a project's
// existing stable Service — no new Service or Deployment is needed, just an
// extra `rules[]` entry per hostname on the stable Ingress. nginx routes by
// Host header so the same backend serves both the project-stable URL and any
// number of custom domains.
//
// See manifests.ts `ProjectStableIngressInput.extraHosts` for how the rules
// are shaped, and apps/control-plane/src/cloudflare/tunnel.ts for the CF
// Tunnel side (cloudflared also needs a Public Hostname rule per custom
// domain, handled separately at the route layer).

/**
 * Rebuild the stable Ingress's rules[] with `[stableHost, ...hosts]`,
 * preserving everything else (labels, annotations, ingressClassName).
 *
 * Read-modify-write so we don't blow away fields other controllers may have
 * added. If the Ingress doesn't exist yet (caller hit "verify" before the
 * first deploy succeeded), this is a no-op logged at info level — the
 * Ingress gets created on the first successful deploy with the custom
 * domains already in extraHosts via backfill.
 *
 * Safe to call with an empty `hosts` array — restores stable-only routing.
 *
 * @param projectId  Matches the resource name (`app-<projectId>-stable`).
 * @param slug       Used to derive the stable host (`<slug>.<base>`).
 * @param hosts      Custom-domain hostnames to add (besides the stable host).
 *                   Pass an empty array to clear all extras.
 */
export async function applyCustomDomainsToIngress(
  projectId: string,
  slug: string,
  hosts: string[]
): Promise<void> {
  const stableIngressName = `app-${projectId}-stable`;
  const stableHost = `${slug}.${APPS_BASE_DOMAIN}`;

  const existing = await getIngress(APPS_NAMESPACE, stableIngressName);
  if (!existing) {
    // First deploy hasn't succeeded yet — the stable Ingress doesn't exist.
    // When it's eventually created by `applyProjectStableRouting`, that call
    // reads the project's customDomains from the DB via the control-plane
    // caller, so they're baked into the initial rules[] already. Nothing
    // to patch here.
    console.info(
      `[deploy-orchestrator] applyCustomDomainsToIngress: stable Ingress ${stableIngressName} not found — will be created on first deploy with custom domains baked in`
    );
    return;
  }

  // Rebuild rules: stable host always first, then each custom domain. Dedup
  // defensively — caller should already dedupe but a stray duplicate would
  // produce a confusing Ingress spec.
  const seenHosts = new Set<string>([stableHost]);
  const rules: NonNullable<typeof existing.spec>['rules'] = [
    {
      host: stableHost,
      http: {
        paths: [
          {
            path: '/',
            pathType: 'Prefix' as const,
            backend: {
              service: { name: `app-${projectId}-stable`, port: { number: 80 } },
            },
          },
        ],
      },
    },
  ];
  for (const h of hosts) {
    if (!h || seenHosts.has(h)) continue;
    seenHosts.add(h);
    rules.push({
      host: h,
      http: {
        paths: [
          {
            path: '/',
            pathType: 'Prefix' as const,
            backend: {
              service: { name: `app-${projectId}-stable`, port: { number: 80 } },
            },
          },
        ],
      },
    });
  }

  const patched = {
    ...existing,
    spec: {
      ...(existing.spec ?? {}),
      ingressClassName: existing.spec?.ingressClassName ?? 'nginx',
      rules,
    },
  };
  try {
    await replaceIngress(APPS_NAMESPACE, stableIngressName, patched);
    console.log(
      `[deploy-orchestrator] patched stable Ingress ${stableIngressName}: ${rules.length} host rule(s)`
    );
  } catch (err) {
    console.error(
      `[deploy-orchestrator] replaceIngress(stable) failed for project ${projectId}:`,
      err
    );
    throw err;
  }
}

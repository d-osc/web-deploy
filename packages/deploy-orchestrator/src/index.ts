import {
  createDeployment,
  createService,
  getService,
  replaceService,
  createIngress,
  getIngress,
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
 */
export async function applyProjectStableRouting(
  projectId: string,
  slug: string,
  deploymentId: string,
  framework: string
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

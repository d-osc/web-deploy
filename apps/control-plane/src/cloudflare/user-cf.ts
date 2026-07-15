// Per-user multi-account Cloudflare Tunnel lifecycle.
//
// Each user can connect multiple CF accounts (e.g. personal + work) via
// /settings. Each account becomes its own (CF Tunnel + cloudflared Deployment
// + Secret) trio in the user's CF account + the platform's `cloudflared`
// namespace. Projects the user owns bind to one of these by
// `CloudflareAccount.id` via `Project.cloudflareAccountId` to pick which
// tunnel routes their custom domains.
//
// Resources per (user, account) pair:
//   - CF Tunnel in the user's CF account (name: `web-deploy-{userIdShort}-{accountIdShort}`)
//   - Secret `cloudflared-token-{userIdShort}-{accountIdShort}` in the
//     `cloudflared` namespace (holds the derived `TUNNEL_TOKEN`)
//   - Deployment `cloudflared-{userIdShort}-{accountIdShort}` (1 replica)
//
// Add/remove is idempotent within the user's account list — a second token
// for the same CF account is rejected (look up by `accountId`) to avoid
// orphan tunnels. Removing an account cascades to bound projects: their
// `cloudflareAccountId` flips to undefined (fall back to platform default)
// and their custom domains re-pending.
//
// Platform-default (operator-provided) is a separate code path; see
// platform-default.ts. This file never reads CF env vars directly — every
// helper takes explicit parameters.

import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CloudflareAccount,
  CloudflareAccountSummary,
  Project,
  ProjectCloudflareStatus,
  User,
} from '@web-deploy/shared-types';
import {
  type V1Deployment,
  type V1Secret,
  type V1ObjectMeta,
  type V1Container,
  type V1ContainerPort,
  type V1Probe,
  type V1ResourceRequirements,
  type V1SecurityContext,
  type V1Volume,
  type V1VolumeMount,
  type V1EnvVar,
  type V1EnvVarSource,
  type V1SecretKeySelector,
} from '@kubernetes/client-node';
import {
  createDeployment,
  deleteDeployment,
  getDeployment,
  getDeploymentStatus,
  restartDeployment,
  createSecret,
  deleteSecret,
  getSecret,
  replaceSecret,
  type DeploymentStatusSnapshot,
} from '@web-deploy/k8s-client';
import { getUser, patchUser } from '../db/users.ts';
import { listProjects, saveProjects } from '../db/projects.ts';
import { encrypt, decrypt } from '../crypto/aes.ts';
import {
  cfApiCall,
  ensureTunnelHostnameRule,
  removeTunnelHostnameRule,
  resolveAccountIdFromToken,
  type UserCloudflareCreds,
} from './tunnel.ts';
import {
  getPlatformDefaultCreds,
  getPlatformDefaultStatus,
} from './platform-default.ts';

const NAMESPACE = 'cloudflared';

/**
 * 8-char prefix of a UUID (userId or accountId — both are UUIDs). Used in
 * pairs to build k8s resource names + CF tunnel names that fit comfortably
 * under the 63-char DNS label limit and are reproduceable from the IDs
 * (so remove can find what add created).
 */
function idShort(id: string): string {
  return id.replace(/-/g, '').slice(0, 8);
}

function deploymentName(userId: string, accountId: string): string {
  return `cloudflared-${idShort(userId)}-${idShort(accountId)}`;
}

function secretName(userId: string, accountId: string): string {
  return `cloudflared-token-${idShort(userId)}-${idShort(accountId)}`;
}

function tunnelName(userId: string, accountId: string): string {
  return `web-deploy-${idShort(userId)}-${idShort(accountId)}`;
}

// Lowercase FQDN shape — at least two dot-separated labels, each 1-63 chars,
// alphanumeric + hyphens (no leading/trailing hyphen). Same character rules
// as `validateHostname` in custom-domains.ts but stripped of the platform-
// zone exclusion (not relevant when picking a wildcard base for a tunnel).
const BASE_DOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Validate + normalize a base domain for the wildcard ingress rule. Returns
 * the trimmed+lowercased domain. Throws on malformed input — caught by the
 * route handler and surfaced as 400 to the user.
 *
 * Rejects the `*.` prefix if the user typed it (we prepend it ourselves).
 * Rejects single-label hostnames (e.g. "localhost") — needs at least one
 * dot to be a real base domain.
 */
function validateBaseDomain(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('domain must be a string.');
  }
  let d = raw.trim().toLowerCase();
  if (!d) {
    throw new Error('domain is required (a wildcard ingress rule *.<domain> will be created on the tunnel).');
  }
  if (d.startsWith('*.')) {
    d = d.slice(2);
  }
  if (d.length > 253) {
    throw new Error('domain too long (max 253 chars).');
  }
  if (!BASE_DOMAIN_RE.test(d)) {
    throw new Error(
      'domain must be a lowercase DNS name with at least one dot (e.g. myapp.com).'
    );
  }
  return d;
}

/**
 * Derive the cloudflared connector `TUNNEL_TOKEN` from account ID, tunnel ID,
 * and tunnel secret. Format: `base64(JSON({a, t, s}))` where `a` is the
 * account tag, `t` is the tunnel UUID, `s` is the 64-hex-char tunnel secret.
 *
 * Matches the encoding in `infra/k8s/setup-cloudflared-api.sh::encode_tunnel_token`.
 */
export function deriveTunnelToken(accountId: string, tunnelId: string, tunnelSecret: string): string {
  const payload = JSON.stringify({ a: accountId, t: tunnelId, s: tunnelSecret });
  return Buffer.from(payload, 'utf8').toString('base64');
}

// ─── CF API helpers ──────────────────────────────────────────────────────────

interface CfTunnelCreateResult {
  id: string;
  name: string;
  account_tag?: string;
  // CF returns the connector token; we sanity-check our derivation against it.
  token?: string;
}

interface CfTokenVerifyResult {
  id: string;
  status: string;
}

/**
 * Validate a CF API token by hitting `/user/tokens/verify`. Cheap CF-side
 * check — catches malformed/expired/over-scoped tokens before we try to
 * create a tunnel with them. Throws on anything other than `status: 'active'`.
 */
async function verifyApiToken(apiToken: string): Promise<void> {
  const j = await cfApiCall<CfTokenVerifyResult>(apiToken, 'GET', '/user/tokens/verify');
  const status = j.result?.status;
  if (status !== 'active') {
    throw new Error(`CF token is ${status ?? 'unknown'} (expected 'active'). Token may be expired or revoked.`);
  }
}

/**
 * Create a CF Tunnel in the user's account. Body shape matches the operator
 * setup script — name + 64-hex-char tunnel secret + is_remote_modified:false
 * (so cloudflared's local config doesn't conflict with API-managed config).
 */
async function createTunnel(
  apiToken: string,
  accountId: string,
  userId: string,
  userAccountId: string
): Promise<{ tunnelId: string; tunnelSecret: string; tunnelTokenFromCf: string | undefined }> {
  const tunnelSecret = randomBytes(32).toString('hex');
  const body = {
    name: tunnelName(userId, userAccountId),
    tunnel_secret: tunnelSecret,
    is_remote_modified: false,
  };
  const j = await cfApiCall<CfTunnelCreateResult>(
    apiToken,
    'POST',
    `/accounts/${accountId}/cfd_tunnel`,
    body
  );
  // CF returns an ARRAY under result for tunnel-create — extract the id.
  // Defensive: if CF changes shape to a single object, accept that too.
  let tunnelId: string | undefined;
  let tunnelTokenFromCf: string | undefined;
  if (Array.isArray(j.result) && j.result.length > 0) {
    tunnelId = j.result[0]?.id;
    tunnelTokenFromCf = j.result[0]?.token;
  } else if (j.result && typeof j.result === 'object' && !Array.isArray(j.result)) {
    tunnelId = (j.result as CfTunnelCreateResult).id;
    tunnelTokenFromCf = (j.result as CfTunnelCreateResult).token;
  }
  if (!tunnelId) {
    throw new Error('CF tunnel create succeeded but response had no id. The tunnel may have been created — check CF dashboard.');
  }
  return { tunnelId, tunnelSecret, tunnelTokenFromCf };
}

/**
 * Delete a CF Tunnel by ID. Best-effort — failure logged but not thrown
 * (account removal must continue to clean up local state regardless).
 */
async function deleteTunnel(apiToken: string, accountId: string, tunnelId: string): Promise<void> {
  try {
    await cfApiCall(apiToken, 'DELETE', `/accounts/${accountId}/cfd_tunnel/${tunnelId}`);
  } catch (err) {
    console.error(`[cloudflare/user-cf] failed to delete tunnel ${tunnelId.slice(0, 8)} (continuing):`, err);
  }
}

/**
 * Verify a tunnel exists under the given CF account. Used by the "bring your
 * own tunnel" path in `addCloudflareAccount` — we want to fail fast (with a
 * clear message) when a user pastes a typo'd Tunnel ID instead of letting
 * cloudflared fail to connect minutes later.
 *
 * CF returns 200 + the tunnel object on hit, 404 when no such tunnel under
 * this account, 403 when the token lacks Tunnel:Read. We treat any non-hit
 * as "not found under this account" so the message stays user-actionable.
 *
 * NOTE: the tunnel secret is NOT verifiable through CF's API — CF stores
 * only a derived hash and never returns the original. We trust whatever
 * the user pasted and let cloudflared fail at boot if it's wrong; that
 * failure surfaces as a Deployment that never becomes Ready, which the
 * dashboard can detect via the existing per-account health read (TODO).
 */
async function lookupTunnel(
  apiToken: string,
  accountId: string,
  tunnelId: string
): Promise<void> {
  try {
    await cfApiCall(
      apiToken,
      'GET',
      `/accounts/${accountId}/cfd_tunnel/${tunnelId}`
    );
  } catch (err) {
    const msg = (err as Error).message ?? '';
    if (msg.includes('→ 404') || msg.includes('→ 403')) {
      throw new Error(
        `Tunnel ${tunnelId.slice(0, 8)} not found under CF account ${accountId.slice(0, 8)} — check the Tunnel ID, or make sure your API token has the Cloudflare Tunnel: Read permission.`
      );
    }
    throw new Error(`Could not verify tunnel at Cloudflare: ${msg.slice(0, 200)}`);
  }
}

/**
 * Rotate a CF Tunnel's connector secret via PATCH. Generates a fresh
 * 32-byte hex secret and updates the tunnel server-side, then returns
 * the new secret + the tunnel's CF-side name to the caller (CF doesn't
 * expose the secret again after this call — only a derived hash is stored).
 *
 * Used by the "I lost my secret" flow in /settings: when a user is adopting
 * an existing tunnel but can't find the original secret, this rotates it
 * server-side and hands back the new value to paste into the form. The
 * returned tunnel name lets the UI identify which tunnel was affected
 * ("Rotated secret for 'my-prod-tunnel'") so the user can verify they
 * hit the right one.
 *
 * Requires "Cloudflare Tunnel: Write" permission on the API token. A
 * token scoped only to Read will get a 403 from CF — surface that message
 * to the user so they can re-issue the token.
 *
 * WARNING: rotating invalidates the prior secret. Any cloudflared connector
 * currently using this tunnel will lose its connection within ~30s and must
 * be re-provisioned with the new derived token. The caller MUST confirm
 * with the user before invoking this.
 */
export async function rotateTunnelSecret(
  apiToken: string,
  accountId: string,
  tunnelId: string
): Promise<{ tunnelSecret: string; tunnelName: string }> {
  const newSecret = randomBytes(32).toString('hex');
  // CF's PATCH on /cfd_tunnel/:id accepts the tunnel_secret field and
  // updates the stored hash. The tunneled name is required in the body —
  // we read the existing tunnel first to preserve its name, otherwise CF
  // would reject the PATCH as missing a required field.
  let existingName: string | undefined;
  try {
    const j = await cfApiCall<{ name?: string }>(
      apiToken,
      'GET',
      `/accounts/${accountId}/cfd_tunnel/${tunnelId}`
    );
    existingName = (j.result as { name?: string } | undefined)?.name;
  } catch {
    // lookup failure already gives the caller a clear message; re-run a
    // plain lookupTunnel to surface that error path consistently.
    await lookupTunnel(apiToken, accountId, tunnelId);
  }
  if (!existingName) {
    throw new Error(
      `Tunnel ${tunnelId.slice(0, 8)} exists but has no name on CF's side — refusing to rotate without preserving it. Re-create the tunnel instead.`
    );
  }
  try {
    await cfApiCall(apiToken, 'PATCH', `/accounts/${accountId}/cfd_tunnel/${tunnelId}`, {
      name: existingName,
      tunnel_secret: newSecret,
    });
  } catch (err) {
    const msg = (err as Error).message ?? '';
    if (msg.includes('→ 403')) {
      throw new Error(
        'CF API rejected the rotation (403). Your API token needs "Cloudflare Tunnel: Write" permission to rotate a tunnel secret — re-issue the token and try again.'
      );
    }
    throw new Error(`CF rejected the secret rotation: ${msg.slice(0, 200)}`);
  }
  return { tunnelSecret: newSecret, tunnelName: existingName };
}

// ─── k8s Deployment + Secret lifecycle ───────────────────────────────────────

function buildSecretManifest(userId: string, accountId: string, tunnelToken: string): V1Secret {
  const meta: V1ObjectMeta = {
    name: secretName(userId, accountId),
    namespace: NAMESPACE,
    labels: {
      'app.kubernetes.io/name': 'cloudflared',
      'app.kubernetes.io/part-of': 'web-deploy',
      'web-deploy/user-id': userId,
      'web-deploy/account-id': accountId,
    },
  };
  // `stringData` is preferred over `data` — kubernetes-client base64-encodes
  // on the wire; we don't have to handle encoding ourselves. K8s returns
  // only `data` (base64) on read.
  return {
    metadata: meta,
    type: 'Opaque',
    stringData: { token: tunnelToken },
  } as V1Secret;
}

function buildDeploymentManifest(userId: string, accountId: string): V1Deployment {
  const labels = {
    'app.kubernetes.io/name': 'cloudflared',
    'app.kubernetes.io/part-of': 'web-deploy',
    'web-deploy/user-id': userId,
    'web-deploy/account-id': accountId,
    'web-deploy/cloudflared-scope': 'per-user-account',
  };
  // 1 replica per (user, account) — cost optimization. Operator tunnel has
  // 2 for platform HA; a single user's account tunnel briefly dropping on
  // a node drain is ~5s 5xx, CF retries. No PDB for the same reason.
  const secretRef: V1SecretKeySelector = { name: secretName(userId, accountId), key: 'token' };
  const envSource: V1EnvVarSource = { secretKeyRef: secretRef };
  const envToken: V1EnvVar = { name: 'TUNNEL_TOKEN', valueFrom: envSource };
  const ports: V1ContainerPort[] = [{ name: 'metrics', containerPort: 2000, protocol: 'TCP' }];
  const probeLiveness: V1Probe = {
    httpGet: { path: '/metrics', port: 'metrics' },
    initialDelaySeconds: 10,
    periodSeconds: 30,
    timeoutSeconds: 5,
    failureThreshold: 3,
  };
  const probeReadiness: V1Probe = {
    httpGet: { path: '/metrics', port: 'metrics' },
    initialDelaySeconds: 5,
    periodSeconds: 10,
    timeoutSeconds: 3,
    failureThreshold: 2,
  };
  const resources: V1ResourceRequirements = {
    requests: { cpu: '50m', memory: '32Mi' },
    limits: { cpu: '200m', memory: '128Mi' },
  };
  const security: V1SecurityContext = {
    runAsNonRoot: true,
    runAsUser: 65532,
    allowPrivilegeEscalation: false,
    capabilities: { drop: ['ALL'] },
    readOnlyRootFilesystem: true,
  };
  const volumeMounts: V1VolumeMount[] = [{ name: 'tmp', mountPath: '/tmp' }];
  const container: V1Container = {
    name: 'cloudflared',
    image: 'cloudflare/cloudflared:2024.10.0',
    imagePullPolicy: 'IfNotPresent',
    args: ['tunnel', '--no-autoupdate', '--metrics', '0.0.0.0:2000', 'run'],
    env: [envToken],
    ports,
    livenessProbe: probeLiveness,
    readinessProbe: probeReadiness,
    resources,
    securityContext: security,
    volumeMounts,
  };
  const volumes: V1Volume[] = [{ name: 'tmp', emptyDir: {} }];
  return {
    metadata: {
      name: deploymentName(userId, accountId),
      namespace: NAMESPACE,
      labels,
    },
    spec: {
      replicas: 1,
      selector: {
        matchLabels: {
          'app.kubernetes.io/name': 'cloudflared',
          'web-deploy/user-id': userId,
          'web-deploy/account-id': accountId,
        },
      },
      template: {
        metadata: { labels },
        spec: { containers: [container], volumes },
      },
    },
  } as V1Deployment;
}

/**
 * Idempotent: ensure the cloudflared Secret + Deployment exist for this
 * (user, account) pair. If they already exist (e.g. re-running after a
 * partial failure), no-op.
 *
 * Order matters: Secret first so the Deployment's envFrom doesn't reference
 * a missing key (k8s won't fail the Deployment on a missing Secret, but the
 * pod sits in CreateContainerConfigError until it appears).
 */
async function ensureDeployment(userId: string, accountId: string, tunnelToken: string): Promise<void> {
  const sName = secretName(userId, accountId);
  const dName = deploymentName(userId, accountId);

  const existingSecret = await getSecret(NAMESPACE, sName);
  if (!existingSecret) {
    await createSecret(NAMESPACE, buildSecretManifest(userId, accountId, tunnelToken));
    console.log(`[cloudflare/user-cf] created Secret ${sName}`);
  }

  const existingDeploy = await getDeployment(NAMESPACE, dName);
  if (!existingDeploy) {
    await createDeployment(NAMESPACE, buildDeploymentManifest(userId, accountId));
    console.log(`[cloudflare/user-cf] created Deployment ${dName}`);
  }
}

/**
 * Idempotent: delete the cloudflared Secret + Deployment for this
 * (user, account) pair. Safe to call when neither exists.
 */
async function removeDeployment(userId: string, accountId: string): Promise<void> {
  const sName = secretName(userId, accountId);
  const dName = deploymentName(userId, accountId);
  await deleteDeployment(NAMESPACE, dName);
  await deleteSecret(NAMESPACE, sName);
}

// ─── Per-project cloudflared health + restart ────────────────────────────────

/**
 * Resolve which cloudflared Deployment backs this project's custom domains
 * + return its k8s status. Returns null for `deploymentName` when the
 * project is on platform-default (the operator tunnel — Deployment is
 * `cloudflared` in the `cloudflared` namespace, which we surface as a
 * fixed string so the caller doesn't have to know).
 *
 * Used by the custom-domain diagnose flow to answer "is the connector
 * actually running?" — a common root cause of CF Error 1033 (tunnel has
 * no route) is the per-user cloudflared Deployment never having come up,
 * e.g. because the adopted tunnel secret was wrong.
 */
export async function getProjectCloudflaredStatus(
  project: Project
): Promise<{
  source: 'user-account' | 'platform-default' | 'unresolved';
  deploymentName: string | null;
  namespace: string;
  status: DeploymentStatusSnapshot | null;
}> {
  const bindingId = project.cloudflareAccountId;
  if (!bindingId || bindingId === 'platform-default') {
    // Platform-default tunnel — fixed name in the cloudflared namespace.
    // Same for every project on platform-default; one shared Deployment.
    const status = await getDeploymentStatus(NAMESPACE, 'cloudflared').catch(() => null);
    return {
      source: 'platform-default',
      deploymentName: 'cloudflared',
      namespace: NAMESPACE,
      status,
    };
  }
  if (!project.ownerId) {
    return { source: 'unresolved', deploymentName: null, namespace: NAMESPACE, status: null };
  }
  const dName = deploymentName(project.ownerId, bindingId);
  const status = await getDeploymentStatus(NAMESPACE, dName).catch(() => null);
  return {
    source: 'user-account',
    deploymentName: dName,
    namespace: NAMESPACE,
    status,
  };
}

/**
 * Restart the cloudflared Deployment backing this project's custom domains.
 * Used by the custom-domain re-probe flow to force the connector to re-pull
 * its Public Hostname rules from CF's control plane when requests are
 * hitting Error 1033 with stale config.
 *
 * For platform-default bindings, this restarts the operator's cloudflared
 * Deployment — affecting EVERY project on platform-default. We accept that
 * blast radius because the operator Deployment is HA (2 replicas) and the
 * rolling update preserves availability. For user-account bindings, only
 * that user's connector is affected.
 *
 * No-op (returns false) when the Deployment doesn't exist — the caller
 * surfaces this as a distinct diagnostic ("connector was never deployed").
 */
export async function restartProjectCloudflaredDeployment(
  project: Project
): Promise<boolean> {
  const { deploymentName, namespace } = await getProjectCloudflaredStatus(project);
  if (!deploymentName) return false;
  const existing = await getDeployment(namespace, deploymentName);
  if (!existing) return false;
  await restartDeployment(namespace, deploymentName);
  return true;
}

// ─── Account → public summary projection ─────────────────────────────────────

/**
 * Project a stored `CloudflareAccount` to the public summary shape returned
 * by the API. Strips `apiToken` + `tunnelSecret` (encrypted at rest, never
 * surfaced). Adds the derived `cnameTarget` so the dashboard can render the
 * CNAME instruction without computing it client-side.
 */
function accountToSummary(account: CloudflareAccount): CloudflareAccountSummary {
  return {
    id: account.id,
    label: account.label,
    accountId: account.accountId,
    tunnelId: account.tunnelId,
    domain: account.domain ?? '',
    cnameTarget: `${account.tunnelId}.cfargotunnel.com`,
  };
}

// ─── Public API: per-account CRUD ────────────────────────────────────────────

/**
 * Add a CF account to a user's list. Validates the token, resolves account
 * ID, then either creates a new tunnel OR adopts an existing one (when
 * `existingTunnel` is provided), adds a wildcard ingress rule `*.<domain>`
 * on the tunnel, spawns a cloudflared Deployment, persists encrypted creds
 * on the User record. Returns the new account's id + summary.
 *
 * `domain` (required): base domain used to build the wildcard ingress
 * hostname (`*.<domain>`). Must be a non-empty lowercase FQDN. The rule
 * points at ingress-nginx so any `<sub>.<domain>` request the tunnel
 * receives is routed into the cluster.
 *
 * Dedup: if the user already has an account with the same CF `accountId`,
 * throws "Account {accountId} already added as '{label}' — remove it first."
 * Prevents orphan tunnels when a user pastes a second token for the same
 * CF account.
 *
 * No "default" concept on user accounts — the platform default (env) is
 * THE default for any project without an explicit binding. User accounts
 * exist only as explicit per-project bindings via `Project.cloudflareAccountId`.
 *
 * `existingTunnel` (optional): when provided, the platform adopts the user's
 * pre-existing tunnel instead of creating a new one. We validate the tunnel
 * exists under the resolved CF account via `lookupTunnel`, then trust the
 * supplied secret. This is the right path for users who already run a tunnel
 * for other services and want this platform to share it — avoids spawning
 * a second connector that does the same job.
 */
export async function addCloudflareAccount(
  userId: string,
  apiToken: string,
  label: string,
  domain: string,
  existingTunnel?: { tunnelId: string; tunnelSecret: string }
): Promise<CloudflareAccountSummary> {
  // 1. Validate inputs before any side-effects.
  if (!apiToken || typeof apiToken !== 'string' || apiToken.length < 16) {
    throw new Error('CF API token looks invalid (too short).');
  }
  apiToken = apiToken.trim();
  const trimmedLabel = (label ?? '').trim() || `Account ${Date.now()}`;
  const trimmedDomain = validateBaseDomain(domain);

  // When existingTunnel is provided, both fields must be present and shaped
  // sanely. Tunnel secret is 64 hex chars (32 bytes) — CF's own format.
  if (existingTunnel) {
    const { tunnelId, tunnelSecret } = existingTunnel;
    if (!tunnelId || typeof tunnelId !== 'string') {
      throw new Error('Tunnel ID is required when adopting an existing tunnel.');
    }
    if (!tunnelSecret || typeof tunnelSecret !== 'string') {
      throw new Error('Tunnel Secret is required when adopting an existing tunnel.');
    }
    if (!/^[0-9a-fA-F]{64}$/.test(tunnelSecret.trim())) {
      throw new Error(
        'Tunnel Secret must be 64 hex characters (32 bytes). Find it in the CF dashboard under Tunnels → your tunnel → Rotate, or in the cloudflared connector config.'
      );
    }
    existingTunnel = { tunnelId: tunnelId.trim(), tunnelSecret: tunnelSecret.trim() };
  }

  const user = await getUser(userId);
  if (!user) throw new Error('User not found.');

  // 2. CF-side validation: token is active + has the right scopes.
  await verifyApiToken(apiToken);

  // 3. Resolve CF account ID via /accounts (or /zones fallback).
  const accountId = await resolveAccountIdFromToken(apiToken);

  // 4. Dedup: same CF account already in this user's list?
  const existing = (user.cloudflareAccounts ?? []).find((a) => a.accountId === accountId);
  if (existing) {
    throw new Error(
      `CF account ${accountId.slice(0, 8)} already added as '${existing.label}' — remove it first to re-add.`
    );
  }

  const userAccountId = randomUUID();

  // 5. Resolve the tunnel: either adopt the user's existing one or create
  // a fresh one. Both paths produce (tunnelId, tunnelSecret) we can persist.
  let tunnelId: string;
  let tunnelSecret: string;
  let derivedToken: string;
  let createdTunnelOurselves = false; // for rollback decisions in step 7
  if (existingTunnel) {
    // Adopt path: validate the tunnel exists under this account, then trust
    // the user's secret. We can't sanity-check derivation against CF's
    // response because the GET endpoint doesn't return the secret; if the
    // secret is wrong, cloudflared will fail to connect at boot.
    await lookupTunnel(apiToken, accountId, existingTunnel.tunnelId);
    tunnelId = existingTunnel.tunnelId;
    tunnelSecret = existingTunnel.tunnelSecret;
    derivedToken = deriveTunnelToken(accountId, tunnelId, tunnelSecret);
  } else {
    // Create path: original behavior — mint a fresh tunnel under the user's
    // CF account. CF returns the connector token, which we sanity-check
    // against our derivation.
    const created = await createTunnel(apiToken, accountId, userId, userAccountId);
    tunnelId = created.tunnelId;
    tunnelSecret = created.tunnelSecret;
    derivedToken = deriveTunnelToken(accountId, tunnelId, tunnelSecret);
    createdTunnelOurselves = true;
    if (created.tunnelTokenFromCf && created.tunnelTokenFromCf !== derivedToken) {
      await deleteTunnel(apiToken, accountId, tunnelId);
      throw new Error('Tunnel token derivation mismatch — local encoding differs from CF. Tunnel rolled back. This is a bug; please report it.');
    }
  }

  // 6. Spawn cloudflared Deployment. If this fails, roll back any tunnel we
  // created ourselves — but NEVER delete a user's pre-existing tunnel.
  try {
    await ensureDeployment(userId, userAccountId, derivedToken);
  } catch (err) {
    console.error('[cloudflare/user-cf] failed to spawn cloudflared Deployment, rolling back:', err);
    await removeDeployment(userId, userAccountId).catch((e) =>
      console.error('[cloudflare/user-cf] cleanup Deployment failed:', e)
    );
    if (createdTunnelOurselves) {
      await deleteTunnel(apiToken, accountId, tunnelId);
    }
    throw new Error(`Failed to start cloudflared connector: ${(err as Error).message.slice(0, 200)}`);
  }

  // 6.5. Add the wildcard Public Hostname ingress rule (`*.<domain>`) on
  // the tunnel, pointing at ingress-nginx. The rule lives in CF's control
  // plane and is what makes `<sub>.<domain>` requests route into our
  // cluster via this tunnel. (DNS record for `*.<domain>` →
  // `<tunnelId>.cfargotunnel.com` must exist separately for traffic to
  // actually arrive — out of scope here.)
  //
  // Rollback mirrors the Deployment branch: delete any tunnel we created
  // (deleting the tunnel also drops its config — ingress rules included),
  // remove the Deployment, but leave an adopted tunnel intact. If the rule
  // can't be set on an adopted tunnel, the user can fix it from CF's
  // dashboard without us having touched their tunnel.
  const wildcardHostname = `*.${trimmedDomain}`;
  try {
    await ensureTunnelHostnameRule(apiToken, accountId, tunnelId, wildcardHostname);
  } catch (err) {
    console.error(
      `[cloudflare/user-cf] failed to add wildcard ingress rule ${wildcardHostname}, rolling back:`,
      err
    );
    await removeDeployment(userId, userAccountId).catch((e) =>
      console.error('[cloudflare/user-cf] cleanup Deployment failed:', e)
    );
    if (createdTunnelOurselves) {
      await deleteTunnel(apiToken, accountId, tunnelId);
    }
    throw new Error(
      `Failed to add wildcard ingress rule ${wildcardHostname}: ${(err as Error).message.slice(0, 200)}`
    );
  }

  // 7. Build the account record + persist. No default-flag bookkeeping —
  // the platform default is sourced from .env, not per-user state.
  const now = new Date().toISOString();
  const newAccount: CloudflareAccount = {
    id: userAccountId,
    label: trimmedLabel,
    apiToken: encrypt(apiToken),
    accountId,
    tunnelId,
    tunnelSecret: encrypt(tunnelSecret),
    domain: trimmedDomain,
    connectedAt: now,
  };
  const nextAccounts = [...(user.cloudflareAccounts ?? []), newAccount];
  await patchUser(userId, { cloudflareAccounts: nextAccounts });

  console.log(
    `[cloudflare/user-cf] user ${userId.slice(0, 8)} added CF account ${accountId.slice(0, 8)} (label '${trimmedLabel}', tunnel ${tunnelId.slice(0, 8)}, ${existingTunnel ? 'adopted' : 'created'}, wildcard ${wildcardHostname})`
  );
  return accountToSummary(newAccount);
}

/**
 * Remove a CF account from a user's list. Cascades:
 *   1. Projects owned by this user with `cloudflareAccountId === accountId`
 *      → flip `cloudflareAccountId = undefined` (fall back to platform
 *      default at runtime) + flip all their custom domains to pending with
 *      a "Bound CF account removed" message.
 *   2. Remove the wildcard ingress rule `*.<domain>` from the tunnel
 *      (best-effort; only when `domain` was set on the account).
 *   3. Delete the CF tunnel (best-effort).
 *   4. Delete the cloudflared Deployment + Secret (idempotent).
 *   5. Filter the account out of `user.cloudflareAccounts`.
 *
 * Idempotent: no-op if the account id isn't in the user's list.
 */
export async function removeCloudflareAccount(userId: string, accountId: string): Promise<void> {
  const user = await getUser(userId);
  if (!user) return;
  const existing = (user.cloudflareAccounts ?? []).find((a) => a.id === accountId);
  if (!existing) return;

  // 1. Cascade: flip bound projects to undefined + their domains to pending.
  await flipBoundProjectsToPending(userId, accountId);

  // 2-4. Tunnel + Deployment teardown. Best-effort on each (logs + continues):
  //      wildcard rule first (symmetric with Add/Edit), then tunnel deletion
  //      (drops any remaining config), then the k8s Deployment + Secret.
  //      Ordering matters only when deleteTunnel fails — removing the
  //      wildcard first guarantees the rule is gone even if the tunnel
  //      itself can't be deleted.
  if (existing.domain) {
    const wildcardHostname = `*.${existing.domain}`;
    await removeTunnelHostnameRule(
      decrypt(existing.apiToken),
      existing.accountId,
      existing.tunnelId,
      wildcardHostname
    ).catch((err) =>
      console.error(
        `[cloudflare/user-cf] failed to remove wildcard ingress rule ${wildcardHostname} for user ${userId.slice(0, 8)} account ${accountId.slice(0, 8)} (continuing):`,
        err
      )
    );
  }
  await deleteTunnel(
    decrypt(existing.apiToken),
    existing.accountId,
    existing.tunnelId
  );
  await removeDeployment(userId, accountId).catch((err) =>
    console.error(`[cloudflare/user-cf] removeDeployment for user ${userId.slice(0, 8)} account ${accountId.slice(0, 8)}:`, err)
  );

  // 5. Filter account out.
  const remaining = (user.cloudflareAccounts ?? []).filter((a) => a.id !== accountId);
  await patchUser(userId, { cloudflareAccounts: remaining });

  console.log(
    `[cloudflare/user-cf] user ${userId.slice(0, 8)} removed CF account ${existing.accountId.slice(0, 8)} (label '${existing.label}'${existing.domain ? `, wildcard *.${existing.domain}` : ''})`
  );
}

/**
 * Update fields on an existing CF account. All fields are optional in the
 * patch — only those present are applied; absent fields keep their current
 * value. Returns the updated public summary.
 *
 * Field-by-field handling:
 *
 *   - `label`: free-form text, trimmed; empty falls back to existing (no
 *     silent clear). No CF or k8s side effects.
 *
 *   - `apiToken`: must be ≥16 chars (sanity), must verify active against
 *     CF's /user/tokens/verify, AND must resolve to the SAME CF account
 *     as the existing record (cross-account swap is a different operation
 *     — caller should remove + re-add). When valid, the encrypted value
 *     is replaced. No k8s side effect (TUNNEL_TOKEN doesn't include the
 *     apiToken — only the control-plane uses it for CF API calls).
 *
 *   - `tunnelId`: if changed (different from existing), the new tunnel
 *     must exist under the account (verified via lookupTunnel). Combined
 *     with the (possibly new) tunnelSecret to regenerate TUNNEL_TOKEN,
 *     replace the k8s Secret, and restart the cloudflared Deployment so
 *     the connector re-pulls config under the new tunnel.
 *
 *   - `tunnelSecret`: must be 64 hex chars (32 bytes — CF's format).
 *     Regenerates TUNNEL_TOKEN + replaces Secret + restarts Deployment,
 *     same as tunnelId.
 *
 *   - `domain`: base domain for the wildcard ingress rule. Empty/whitespace
 *     in the patch means "leave unchanged" (lets the user edit other fields
 *     without retyping the domain). When present and different from the
 *     stored value, the old `*.<oldDomain>` rule is removed from the
 *     previous tunnel and `*.<newDomain>` is added to the (possibly new)
 *     tunnel. CF API failures throw — surface to the user so they can
 *     retry instead of silently leaving stale rules.
 *
 * If BOTH tunnelId and tunnelSecret are provided, they're applied as a
 * unit (new tunnel + new secret). If only one is provided, the other
 * retains its current value but TUNNEL_TOKEN is still regenerated from
 * the (id, secret) pair after the patch is applied.
 */
export async function updateCloudflareAccount(
  userId: string,
  accountUuid: string,
  patch: {
    label?: string;
    apiToken?: string;
    tunnelId?: string;
    tunnelSecret?: string;
    domain?: string;
  }
): Promise<CloudflareAccountSummary> {
  const user = await getUser(userId);
  if (!user) throw new Error('User not found.');
  const accounts = user.cloudflareAccounts ?? [];
  const idx = accounts.findIndex((a) => a.id === accountUuid);
  if (idx === -1) throw new Error('CF account not found.');
  const existing = accounts[idx]!;

  // ─── Label (cosmetic, no validation beyond trim) ─────────────────────
  let nextLabel = existing.label;
  if (patch.label !== undefined) {
    nextLabel = patch.label.trim() || existing.label;
  }

  // ─── API token (re-validate + same-account check) ────────────────────
  let nextApiTokenEnc = existing.apiToken;
  let plainApiTokenForSubsequentChecks: string | null = null;
  if (patch.apiToken !== undefined && patch.apiToken.trim()) {
    const newToken = patch.apiToken.trim();
    if (newToken.length < 16) {
      throw new Error('CF API token looks invalid (too short).');
    }
    await verifyApiToken(newToken);
    const resolvedAccountId = await resolveAccountIdFromToken(newToken);
    if (resolvedAccountId !== existing.accountId) {
      throw new Error(
        `The new API token belongs to a different CF account (${resolvedAccountId.slice(0, 8)}). To switch accounts, remove this one and add the new one separately.`
      );
    }
    plainApiTokenForSubsequentChecks = newToken;
    nextApiTokenEnc = encrypt(newToken);
  }

  // ─── Tunnel ID + secret (validate, possibly regenerate TUNNEL_TOKEN) ─
  let nextTunnelId = existing.tunnelId;
  let nextTunnelSecretEnc = existing.tunnelSecret;
  let tunnelConfigChanged = false;

  const incomingTunnelId = patch.tunnelId !== undefined ? patch.tunnelId.trim() : null;
  const incomingTunnelSecret = patch.tunnelSecret !== undefined ? patch.tunnelSecret.trim() : null;

  if (incomingTunnelId || incomingTunnelSecret) {
    // Shape-check the secret if provided — 64 hex chars is CF's format.
    if (incomingTunnelSecret && !/^[0-9a-fA-F]{64}$/.test(incomingTunnelSecret)) {
      throw new Error(
        'Tunnel Secret must be 64 hex characters (32 bytes). Find it in the CF dashboard under Tunnels → your tunnel → Rotate, or in the cloudflared connector config.'
      );
    }

    // Effective new values: incoming if provided, else retain existing.
    const effectiveTunnelId = incomingTunnelId ?? existing.tunnelId;
    const effectiveTunnelSecret = incomingTunnelSecret ?? decrypt(existing.tunnelSecret);

    // If the tunnel ID actually changed, validate the new tunnel exists
    // under the account. Same-id-with-new-secret is a rotation — no
    // existence check needed (we'd be re-checking what we already know).
    if (effectiveTunnelId !== existing.tunnelId) {
      const tokenForLookup = plainApiTokenForSubsequentChecks ?? decrypt(existing.apiToken);
      await lookupTunnel(tokenForLookup, existing.accountId, effectiveTunnelId);
    }

    nextTunnelId = effectiveTunnelId;
    nextTunnelSecretEnc = encrypt(effectiveTunnelSecret);
    tunnelConfigChanged = true;
  }

  // ─── Domain (swap wildcard ingress rule on CF when it changes) ───────
  // Empty/whitespace patch value = "leave unchanged" so the user can edit
  // other fields without retyping the domain. Non-empty value is validated
  // + normalized to lowercase. When the effective value differs from the
  // stored domain, we remove the old `*.<oldDomain>` rule from the prior
  // tunnel and add `*.<newDomain>` on the (possibly new) tunnel.
  //
  // CF API failures throw — the user explicitly asked to change the domain
  // so we surface the error rather than silently leaving stale rules.
  let nextDomain = existing.domain;
  if (patch.domain !== undefined && patch.domain.trim()) {
    const newDomain = validateBaseDomain(patch.domain);
    const oldDomain = existing.domain;
    if (newDomain !== oldDomain) {
      const tokenForCf = plainApiTokenForSubsequentChecks ?? decrypt(existing.apiToken);
      // Remove the old wildcard from the OLD tunnel (existing.tunnelId).
      // Idempotent — no-op if the rule was already gone. Skip only when
      // there was no prior domain (nothing to remove).
      if (oldDomain) {
        await removeTunnelHostnameRule(
          tokenForCf,
          existing.accountId,
          existing.tunnelId,
          `*.${oldDomain}`
        );
      }
      // Add the new wildcard on the NEW tunnel (nextTunnelId — may equal
      // existing.tunnelId when only the domain is changing).
      await ensureTunnelHostnameRule(
        tokenForCf,
        existing.accountId,
        nextTunnelId,
        `*.${newDomain}`
      );
      nextDomain = newDomain;
      console.log(
        `[cloudflare/user-cf] user ${userId.slice(0, 8)} account ${accountUuid.slice(0, 8)}: swapped wildcard ingress ${oldDomain ? `*.${oldDomain} → ` : ''}*.${newDomain} on tunnel ${nextTunnelId.slice(0, 8)}`
      );
    }
  }

  // ─── Build the updated record ────────────────────────────────────────
  const updatedAccount: CloudflareAccount = {
    ...existing,
    label: nextLabel,
    apiToken: nextApiTokenEnc,
    tunnelId: nextTunnelId,
    tunnelSecret: nextTunnelSecretEnc,
    domain: nextDomain,
  };

  // ─── k8s side-effect: regenerate TUNNEL_TOKEN + restart pod ──────────
  // Only when the tunnel ID or secret changed. API-token-only changes
  // don't affect TUNNEL_TOKEN (accountId is enforced constant above; the
  // token itself isn't part of the cloudflared connector payload).
  if (tunnelConfigChanged) {
    const newDerivedToken = deriveTunnelToken(
      existing.accountId,
      nextTunnelId,
      decrypt(nextTunnelSecretEnc)
    );
    const sName = secretName(userId, accountUuid);
    const dName = deploymentName(userId, accountUuid);
    try {
      await replaceSecret(NAMESPACE, sName, buildSecretManifest(userId, accountUuid, newDerivedToken));
      await restartDeployment(NAMESPACE, dName);
      console.log(
        `[cloudflare/user-cf] user ${userId.slice(0, 8)} account ${accountUuid.slice(0, 8)}: tunnel config updated — Secret replaced + Deployment restarted`
      );
    } catch (err) {
      // The DB write below still goes through so the user record reflects
      // what was requested; the connector will pick up the new tunnel on
      // its next successful restart. Surface the k8s error so the operator
      // can investigate, but don't roll back the cred update — that would
      // leave the user unable to re-edit until the next boot.
      console.error(
        `[cloudflare/user-cf] failed to apply new tunnel config to k8s for user ${userId.slice(0, 8)} account ${accountUuid.slice(0, 8)}:`,
        err
      );
    }
  }

  const next = accounts.map((a, i) => (i === idx ? updatedAccount : a));
  await patchUser(userId, { cloudflareAccounts: next });
  return accountToSummary(updatedAccount);
}

/**
 * List the user's CF accounts as public summaries (no secrets). Returns []
 * when the user hasn't added any.
 */
export async function listUserCloudflareAccounts(userId: string): Promise<CloudflareAccountSummary[]> {
  const user = await getUser(userId);
  if (!user) return [];
  return (user.cloudflareAccounts ?? []).map(accountToSummary);
}

// ─── Public API: per-project creds resolution ────────────────────────────────

/**
 * Decrypt one account's creds for server-side CF API calls. Returns null
 * when the user or account doesn't exist.
 */
export async function getUserCloudflareAccountCreds(
  userId: string,
  accountId: string
): Promise<UserCloudflareCreds | null> {
  const user = await getUser(userId);
  if (!user) return null;
  const account = (user.cloudflareAccounts ?? []).find((a) => a.id === accountId);
  if (!account) return null;
  return {
    apiToken: decrypt(account.apiToken),
    accountId: account.accountId,
    tunnelId: account.tunnelId,
    tunnelSecret: decrypt(account.tunnelSecret),
  };
}

/**
 * Resolve which CF creds a project's custom domains should route through.
 * Reads `project.cloudflareAccountId`:
 *   - `'platform-default'` or `undefined` → platform-default creds (null if
 *     platform-default env not configured).
 *   - `<uuid>` → look up in owner's cloudflareAccounts (null if not found,
 *     i.e. orphan after account removal).
 *
 * Used by custom-domains.ts to drive parameterised CF API helpers
 * (`ensureTunnelHostnameRule` / `removeTunnelHostnameRule`).
 */
export async function getProjectCloudflareCreds(project: Project): Promise<UserCloudflareCreds | null> {
  const bindingId = project.cloudflareAccountId;
  if (bindingId && bindingId !== 'platform-default') {
    // UUID binding → look up in owner's accounts.
    if (!project.ownerId) return null;
    return getUserCloudflareAccountCreds(project.ownerId, bindingId);
  }
  // 'platform-default' or undefined → fall back to platform default.
  return getPlatformDefaultCreds();
}

/**
 * Build the per-project `cloudflare` response shape for the API. Resolves
 * the `selected` account (defaulting to platform-default if the project's
 * binding is undefined or 'platform-default'), lists `available` owner
 * accounts for the picker dropdown, and surfaces `platformDefault` if
 * configured.
 *
 * `ownerCache` is an optional Map<userId, User> that the list endpoint can
 * populate once per request so this doesn't become N×M reads on
 * `/api/projects`. Single-project GET passes nothing (one user lookup).
 */
export async function getProjectCloudflareSummary(
  project: Project,
  ownerCache?: Map<string, User>
): Promise<ProjectCloudflareStatus> {
  const platformDefault = getPlatformDefaultStatus() ?? undefined;

  // Resolve owner's accounts (cached or fresh).
  let owner: User | null | undefined;
  if (project.ownerId) {
    owner = ownerCache?.get(project.ownerId) ?? (await getUser(project.ownerId));
  }
  const available: CloudflareAccountSummary[] = (owner?.cloudflareAccounts ?? []).map(accountToSummary);

  // Resolve `selected` based on project.cloudflareAccountId.
  const bindingId = project.cloudflareAccountId;
  let selected: ProjectCloudflareStatus['selected'];
  if (bindingId && bindingId !== 'platform-default') {
    selected = available.find((a) => a.id === bindingId);
    // If binding UUID isn't in owner's accounts (orphan after removal),
    // selected stays undefined → caller treats as "needs CF setup".
  } else if (platformDefault) {
    selected = platformDefault;
  }
  // else: nothing available + no platform default → selected undefined.

  return { selected, available, platformDefault };
}

// ─── Cascade helper: flip bound projects on account removal ──────────────────

/**
 * For every project owned by `userId` with `cloudflareAccountId === accountId`,
 * flip the binding to undefined (fall back to platform default at runtime)
 * AND flip all its custom domains to `pending` with a reconnect message
 * (the tunnel they were routing through is being deleted). Single-write:
 * one `saveProjects` per boot removal regardless of project count.
 */
async function flipBoundProjectsToPending(userId: string, accountId: string): Promise<void> {
  const projects = await listProjects();
  let touched = 0;
  let changed = false;
  const next = projects.map((p) => {
    if (p.ownerId !== userId) return p;
    if (p.cloudflareAccountId !== accountId) return p;
    const domains = p.customDomains ?? [];
    if (domains.length === 0) {
      // Still clear the binding even with no domains; the bound tunnel is gone.
      touched += 1;
      changed = true;
      return { ...p, cloudflareAccountId: undefined };
    }
    let anyDomainFlipped = false;
    const nextDomains = domains.map((d) => {
      if (d.status === 'failed') return d;
      anyDomainFlipped = true;
      return {
        ...d,
        status: 'pending' as const,
        lastError: 'Bound Cloudflare account removed — pick an account in project settings and re-verify.',
      };
    });
    if (!anyDomainFlipped && p.cloudflareAccountId === undefined) return p;
    touched += 1;
    changed = true;
    return {
      ...p,
      cloudflareAccountId: undefined,
      customDomains: nextDomains,
    };
  });
  if (changed) {
    await saveProjects(next);
    console.log(
      `[cloudflare/user-cf] flipped ${touched} bound project(s) to platform-default fallback for user ${userId.slice(0, 8)}`
    );
  }
}

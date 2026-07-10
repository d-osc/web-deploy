/**
 * Harbor registry API client.
 *
 * Used today by the project-delete cascade (control-plane/routes/projects.ts)
 * to wipe image repositories when a project is deleted — reclaims the disk
 * space the build pipeline's kaniko pushes were using.
 *
 * Auth: HTTP Basic with HARBOR_USER / HARBOR_PASS env vars. Defaults match
 * the values used by infra/k8s/setup-apps-ns.sh and setup-build-ns.sh so dev
 * works out of the box.
 *
 * API base resolution:
 *   1. HARBOR_API_URL if set (full URL incl. scheme+host+port) — for setups
 *      where the control-plane runs outside the cluster (e.g. dev mode) and
 *      needs to reach Harbor via the externally-routed URL.
 *   2. else `http://${HARBOR_HOST}` — for in-cluster control-plane, where
 *      Harbor core service serves both registry and HTTP API on port 80.
 *
 * Disk reclamation note: Harbor marks blobs for deletion here; its garbage
 * collector (separate cron, configured at the Harbor level) actually frees
 * the PVC space. Deleting a repository is the right API call — but disk
 * usage won't drop until GC runs.
 */

const HARBOR_HOST = process.env.HARBOR_HOST ?? 'harbor-core.harbor.svc.cluster.local:80';
const HARBOR_PROJECT = process.env.HARBOR_PROJECT ?? 'web-deploy';
const HARBOR_USER = process.env.HARBOR_USER ?? 'admin';
const HARBOR_PASS = process.env.HARBOR_PASS ?? 'Harbor12345';
const HARBOR_API_URL = process.env.HARBOR_API_URL ?? `http://${HARBOR_HOST}`;

/**
 * One-time diagnostic printed when the harbor module first loads. Helps
 * debug `UNABLE_TO_VERIFY_LEAF_SIGNATURE` errors — if NODE_EXTRA_CA_CERTS
 * is unset here but the URL is HTTPS-with-mkcert, that's the smoking gun.
 * Reads a snapshot of the env at module load (not lazy) so the log captures
 * the state at server boot, not at first fetch.
 */
console.log('[harbor] init:', {
  HARBOR_API_URL,
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS ?? '(unset)',
  NODE_OPTIONS: process.env.NODE_OPTIONS ?? '(unset)',
  nodeVersion: process.version,
});

/**
 * Delete a project's entire image repository. Removes ALL tags pushed under
 * this project (one per deployment — kaniko pushes to
 * `<host>/<HARBOR_PROJECT>/<projectId>:<deploymentId>`).
 *
 * Idempotent: 404 returns without throwing (already gone or never created —
 * both are valid states for a project that was never deployed).
 *
 * Any other non-2xx response throws with a truncated body so the caller can
 * log the actual Harbor error message (e.g. 401 from a wrong admin password,
 * 403 if the project's repo policy forbids deletion, 500 from a sick Harbor).
 */
export async function deleteProjectRepository(projectId: string): Promise<void> {
  const url = `${HARBOR_API_URL}/api/v2.0/projects/${encodeURIComponent(
    HARBOR_PROJECT
  )}/repositories/${encodeURIComponent(projectId)}`;
  const auth = Buffer.from(`${HARBOR_USER}:${HARBOR_PASS}`).toString('base64');
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: 'application/json',
    },
  });
  // 200/204 = deleted now. 404 = already gone (idempotent success).
  if (res.status === 404 || res.status === 200 || res.status === 204) return;
  const body = await res.text().catch(() => '');
  throw new Error(
    `Harbor DELETE ${url} failed: ${res.status} ${res.statusText}${
      body ? ` — ${body.slice(0, 300)}` : ''
    }`
  );
}

/**
 * Delete a single image tag (one deployment's image). Used by the per-deployment
 * delete endpoint so removing an old deploy also frees its image bytes — without
 * waiting for the project to be deleted entirely.
 *
 * Idempotent: 404 returns without throwing (the tag never existed, or already
 * deleted). Harbor repository must still exist; if the repository is already
 * gone (e.g. project was deleted), 404 is the response and we treat it as success.
 */
export async function deleteImageTag(
  projectId: string,
  deploymentId: string
): Promise<void> {
  const url = `${HARBOR_API_URL}/api/v2.0/projects/${encodeURIComponent(
    HARBOR_PROJECT
  )}/repositories/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(
    deploymentId
  )}`;
  const auth = Buffer.from(`${HARBOR_USER}:${HARBOR_PASS}`).toString('base64');
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: 'application/json',
    },
  });
  if (res.status === 404 || res.status === 200 || res.status === 204) return;
  const body = await res.text().catch(() => '');
  throw new Error(
    `Harbor DELETE ${url} failed: ${res.status} ${res.statusText}${
      body ? ` — ${body.slice(0, 300)}` : ''
    }`
  );
}

/**
 * Total storage consumed by one project's image repository, in bytes.
 *
 * Iterates the `/artifacts` endpoint with pagination (Harbor defaults
 * page_size=10; we bump to 100 to keep the common case to one round-trip).
 * The platform pushes one artifact per deployment (kaniko tag = deploymentId),
 * so this is essentially "sum the size of every image this project ever
 * deployed". Failed/abandoned builds whose kaniko push landed still count —
 * the cleanup path (`deleteImageTag` on deployment delete) is what removes
 * them.
 *
 * Dedupes by digest before summing: rollback reuses an older image (the new
 * deployment record points at the prior `imageTag`), so two artifacts in the
 * repo can share a manifest. Counting the bytes once per digest matches what
 * Harbor's GC would actually reclaim.
 *
 * Treats 404 (no repo for this project — never deployed) as 0 bytes. Any other
 * non-2xx throws so the caller can decide whether to swallow (best-effort
 * usage read) or surface (deploy-time gate).
 */
export async function getProjectRepositorySizeBytes(
  projectId: string
): Promise<number> {
  const auth = Buffer.from(`${HARBOR_USER}:${HARBOR_PASS}`).toString('base64');
  const seenDigests = new Set<string>();
  let total = 0;
  let page = 1;
  // Upper bound on pagination: 100 pages × 100 = 10k artifacts. A project
  // with more deploys than that has bigger problems than disk metering.
  while (page <= 100) {
    const url =
      `${HARBOR_API_URL}/api/v2.0/projects/${encodeURIComponent(
        HARBOR_PROJECT
      )}/repositories/${encodeURIComponent(projectId)}/artifacts` +
      `?page=${page}&page_size=100&with_tag=false&with_label=false&with_scan_overview=false`;
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    });
    if (res.status === 404) return 0; // repo doesn't exist yet — nothing deployed
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(
        `Harbor GET artifacts failed: ${res.status} ${res.statusText}${
          body ? ` — ${body.slice(0, 300)}` : ''
        }`
      );
    }
    const list = (await res.json()) as Array<{
      size?: number;
      digest?: string;
      extra_attrs?: { total_size?: number };
    }>;
    if (!Array.isArray(list) || list.length === 0) break;
    for (const art of list) {
      const digest = art.digest;
      if (digest) {
        if (seenDigests.has(digest)) continue;
        seenDigests.add(digest);
      }
      // Harbor 2.x puts the cumulative size on `size` (manifest + layers in
      // bytes). `extra_attrs.total_size` is the v1 fallback some setups still
      // return; use it only if `size` is missing.
      const bytes =
        typeof art.size === 'number'
          ? art.size
          : typeof art.extra_attrs?.total_size === 'number'
            ? art.extra_attrs.total_size
            : 0;
      total += bytes;
    }
    if (list.length < 100) break; // last page
    page += 1;
  }
  return total;
}

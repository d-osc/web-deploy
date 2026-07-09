import { Database } from '@elitjs/database';
import type { Deployment } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/deployments', language: 'ts' });

export async function listDeployments(): Promise<Deployment[]> {
  try {
    const code = db.read('deployments');
    const match = code?.match(/export const deployments = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as Deployment[];
  } catch {
    return [];
  }
}

export async function listDeploymentsByProject(projectId: string): Promise<Deployment[]> {
  const all = await listDeployments();
  return all
    .filter((d) => d.projectId === projectId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Paginated listing for a project. Items are sorted newest-first by createdAt.
 * Pass `cursor` (an ISO createdAt from the oldest item of the prior page) to
 * fetch the next page. `limit` is clamped to [1, 200] with default 50.
 *
 * Returns the page plus the cursor for the next page (or null at end).
 */
export async function listDeploymentsByProjectPaged(
  projectId: string,
  opts: { limit?: number; cursor?: string } = {}
): Promise<{ deployments: Deployment[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const all = await listDeploymentsByProject(projectId);
  const after = opts.cursor;
  const filtered = after ? all.filter((d) => d.createdAt < after) : all;
  const page = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const nextCursor = hasMore && page.length > 0 ? page[page.length - 1]!.createdAt : null;
  return { deployments: page, nextCursor };
}

/**
 * All deployments for a project in any of the inflight statuses. Used by the
 * cancel-on-new-deploy flow.
 */
export async function listInflightDeploymentsByProject(
  projectId: string
): Promise<Deployment[]> {
  const all = await listDeploymentsByProject(projectId);
  return all.filter(
    (d) => d.status === 'queued' || d.status === 'building' || d.status === 'deploying'
  );
}

/**
 * Ready main-branch deployments for a project, newest first. Used by the
 * auto-rollback detector to find a known-good image to redeploy. Preview
 * deployments are excluded — they use isolated hostnames and never serve main
 * traffic, so rolling back to a preview image would be wrong.
 */
export async function listReadyMainDeploymentsByProject(
  projectId: string
): Promise<Deployment[]> {
  const all = await listDeploymentsByProject(projectId);
  return all.filter(
    (d) => d.status === 'ready' && (d.kind ?? 'main') === 'main' && d.imageTag
  );
}

export async function deleteDeploymentsByProject(projectId: string): Promise<number> {
  const all = await listDeployments();
  const kept = all.filter((d) => d.projectId !== projectId);
  await saveAll(kept);
  return all.length - kept.length;
}

/**
 * Remove a single deployment row by id. Used by the per-deployment delete
 * endpoint (DELETE /api/projects/:id/deployments/:depId) so users can prune
 * old deploys individually without nuking the whole project.
 *
 * Returns true if the row existed and was removed, false if it wasn't found
 * (idempotent — caller can treat either as success).
 */
export async function deleteDeployment(id: string): Promise<boolean> {
  const all = await listDeployments();
  const kept = all.filter((d) => d.id !== id);
  if (kept.length === all.length) return false;
  await saveAll(kept);
  return true;
}

export async function getDeployment(id: string): Promise<Deployment | null> {
  const all = await listDeployments();
  return all.find((d) => d.id === id) ?? null;
}

export async function saveDeployment(deployment: Deployment): Promise<void> {
  const all = await listDeployments();
  const idx = all.findIndex((d) => d.id === deployment.id);
  if (idx === -1) {
    all.push(deployment);
  } else {
    all[idx] = deployment;
  }
  await saveAll(all);
}

export async function patchDeployment(
  id: string,
  patch: Partial<Deployment>
): Promise<Deployment | null> {
  const all = await listDeployments();
  const existing = all.find((d) => d.id === id);
  if (!existing) return null;
  const updated: Deployment = { ...existing, ...patch };
  const next = all.map((d) => (d.id === id ? updated : d));
  await saveAll(next);
  return updated;
}

async function saveAll(deployments: Deployment[]): Promise<void> {
  const code = `export const deployments = ${JSON.stringify(deployments, null, 2)};\n`;
  db.save('deployments', code);
}

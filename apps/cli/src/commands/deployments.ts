import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { DeploymentListResponse } from '@web-deploy/shared-types';

export async function deploymentsCommand(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error('Usage: web-deploy deployments <project-id> [--limit N] [--cursor ISO]');
  }
  let limit: number | undefined;
  let cursor: string | undefined;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--limit') {
      const v = argv[++i];
      if (!v) throw new Error('--limit requires a value');
      limit = Number(v);
      if (!Number.isFinite(limit) || limit <= 0) throw new Error('--limit must be a positive number');
    } else if (a?.startsWith('--limit=')) {
      limit = Number(a.slice('--limit='.length));
      if (!Number.isFinite(limit) || limit <= 0) throw new Error('--limit must be a positive number');
    } else if (a === '--cursor') {
      const v = argv[++i];
      if (!v) throw new Error('--cursor requires a value');
      cursor = v;
    } else if (a?.startsWith('--cursor=')) {
      cursor = a.slice('--cursor='.length);
    } else if (a) {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }
  const params = new URLSearchParams();
  if (limit !== undefined) params.set('limit', String(limit));
  if (cursor !== undefined) params.set('cursor', cursor);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const r = await apiFetch<DeploymentListResponse>(
    `/api/projects/${projectId}/deployments${qs}`
  );
  if (isJsonMode()) {
    printJson({ deployments: r.deployments, nextCursor: r.nextCursor });
    return;
  }
  const rows = r.deployments;
  if (rows.length === 0) {
    console.log('(no deployments)');
    return;
  }
  console.log('ID\tSTATUS\tCREATED\tURL');
  for (const d of rows) {
    const created = new Date(d.createdAt).toISOString().slice(0, 19);
    const url = d.url ?? '';
    console.log(`${d.id}\t${d.status}\t${created}\t${url}`);
  }
  if (r.nextCursor) {
    console.log(`\n(more — pass --cursor ${r.nextCursor})`);
  }
}

import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { ApiError } from '@web-deploy/shared-types';
import { readZip } from '../uploads/storage.ts';

/**
 * Internal-only zip download endpoint, fetched by the kaniko build job's
 * init container (not by browser clients). NO auth — the projectId UUID in
 * the path acts as the secret. The control plane is single-tenant today,
 * so anyone who can reach this URL inside the cluster can already access
 * any project; tightening this would require presigned URLs (follow-up).
 *
 * Path is `/api/zip-uploads/:projectId` (no .zip suffix) so route patterns
 * stay simple and the kaniko YAML can be assembled without extension
 * escaping.
 */
export function registerZipUploadsRoutes(api: ServerRouter): void {
  api.get('/api/zip-uploads/:projectId', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    let bytes: Buffer;
    try {
      bytes = await readZip(projectId);
    } catch {
      // ENOENT → 404. Don't reveal whether the projectId exists vs the
      // file is missing — same response either way.
      const body: ApiError = { error: 'not_found', message: 'zip not found' };
      ctx.res.json(body, 404);
      return;
    }
    // application/zip is the registered MIME type; browsers will download
    // rather than try to render. Content-Length is set by the response
    // helper automatically from the Buffer length.
    ctx.res.setHeader('Content-Type', 'application/zip');
    ctx.res.setHeader('Cache-Control', 'no-store');
    ctx.res.end(bytes);
  });
}

import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { HealthResponse } from '@web-deploy/shared-types';

export function registerHealthRoutes(api: ServerRouter): void {
  api.get('/api/health', async (ctx: ServerRouteContext) => {
    const response: HealthResponse = {
      status: 'ok',
      components: {
        api: 'ok',
        dashboard: 'ok',
      },
    };
    ctx.res.json(response);
  });
}

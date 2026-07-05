import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import type { PublicConfigResponse } from '@web-deploy/shared-types';
import { config, enabledOauthProviders } from '../config.ts';

export function registerConfigRoutes(api: ServerRouter): void {
  // Public operational config — readable without auth (just metadata, no
  // secrets). Used by the dashboard login page to know which OAuth sign-in
  // buttons to render.
  api.get('/api/config', async (ctx: ServerRouteContext) => {
    const response: PublicConfigResponse = {
      oauthProviders: enabledOauthProviders(),
      dashboardUrl: config.dashboardUrl,
    };
    ctx.res.json(response);
  });
}

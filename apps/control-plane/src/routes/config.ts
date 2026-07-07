import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import { ENGINE_VERSIONS, type PublicConfigResponse } from '@web-deploy/shared-types';
import { config, enabledOauthProviders } from '../config.ts';
import { SUPPORTED_ENGINES } from '../uploads/detect-engine.ts';
import { SUPPORTED_FRAMEWORKS } from '../uploads/detect-framework.ts';

export function registerConfigRoutes(api: ServerRouter): void {
  // Public operational config — readable without auth (just metadata, no
  // secrets). Used by the dashboard login page to know which OAuth sign-in
  // buttons to render. Also drives the dashboard's language + framework +
  // version pickers — the build orchestrator can deploy anything in
  // SUPPORTED_ENGINES × SUPPORTED_FRAMEWORKS × ENGINE_VERSIONS[engine].
  api.get('/api/config', async (ctx: ServerRouteContext) => {
    const response: PublicConfigResponse = {
      oauthProviders: enabledOauthProviders(),
      dashboardUrl: config.dashboardUrl,
      supportedEngines: [...SUPPORTED_ENGINES],
      supportedFrameworks: [...SUPPORTED_FRAMEWORKS],
      // Spread into a fresh Record<string, string[]> so the response type
      // matches PublicConfigResponse's `Record<Engine, readonly string[]>`
      // shape. ENGINE_VERSIONS is Readonly so direct assignment would type-
      // check, but the spread makes a shallow copy so callers can't mutate
      // the shared constant.
      supportedEngineVersions: { ...ENGINE_VERSIONS },
    };
    ctx.res.json(response);
  });
}

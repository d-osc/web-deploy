import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import { ENGINE_VERSIONS, type PublicConfigResponse } from '@web-deploy/shared-types';
import { config, enabledOauthProviders } from '../config.ts';
import { isPlatformDefaultConfigured } from '../cloudflare/platform-default.ts';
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
      // M7.6: signal whether the operator has configured the platform-default
      // CF account via .env so the dashboard Settings page knows whether to
      // render the "Platform default: configured by operator" info card
      // without an extra fetch to /api/me/cloudflare/platform-default.
      platformDefaultCloudflare: isPlatformDefaultConfigured(),
      // tunnelCnameTarget was removed in M7.5 — per-user CF Tunnels replaced
      // the shared operator tunnel, so there's no single global CNAME target
      // anymore. The dashboard now reads `cloudflare.selected.cnameTarget`
      // from the project detail response.
    };
    ctx.res.json(response);
  });
}

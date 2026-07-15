import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  CloudflareAccountSummary,
  PlatformCloudflareStatus,
} from '@web-deploy/shared-types';
import { requireAuth, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  addCloudflareAccount,
  listUserCloudflareAccounts,
  removeCloudflareAccount,
  rotateTunnelSecret,
  updateCloudflareAccount,
} from '../cloudflare/user-cf.ts';
import { getPlatformDefaultStatus } from '../cloudflare/platform-default.ts';
import { resolveAccountIdFromToken } from '../cloudflare/tunnel.ts';

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

export function registerUserCloudflareRoutes(api: ServerRouter): void {
  // ─── GET /api/me/cloudflare/accounts ──────────────────────────────────────
  // Returns the current user's CF accounts as public summaries (no secrets).
  // Always 200 with an array — empty when the user hasn't added any.
  api.get('/api/me/cloudflare/accounts', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    const accounts: CloudflareAccountSummary[] = await listUserCloudflareAccounts(user.id);
    ctx.res.json(accounts);
  });

  // ─── POST /api/me/cloudflare/accounts ─────────────────────────────────────
  // Body: {
  //   apiToken: string,
  //   domain: string,            // required — base domain for wildcard ingress
  //   label?: string,
  //   tunnelId?: string,         // optional — adopt an existing tunnel
  //   tunnelSecret?: string      // optional — required alongside tunnelId
  // }
  // Validates token, resolves account ID, then either creates a new tunnel
  // OR adopts the user-supplied tunnel (when both tunnelId + tunnelSecret
  // are provided). Adds a wildcard ingress rule `*.<domain>` on the tunnel
  // pointing at ingress-nginx. Spawns Deployment, persists encrypted creds.
  // Returns the new account's summary (with id).
  //
  // Validation: domain is REQUIRED (non-empty string). tunnelId and
  // tunnelSecret must BOTH be present or BOTH absent — half a pair is
  // rejected with 400. Tunnel secret must be 64 hex chars (CF's tunnel-
  // secret format).
  //
  // Dedup: rejects with 400 if the user already has an account for the same
  // CF account ID.
  //
  // PAT-gated to 'write' — credential mutations are interactive-only from
  // the dashboard (or PATs explicitly scoped to write). Matches VCS-token
  // endpoints.
  api.post('/api/me/cloudflare/accounts', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const body = ctx.body as {
      apiToken?: unknown;
      domain?: unknown;
      label?: unknown;
      tunnelId?: unknown;
      tunnelSecret?: unknown;
    } | undefined;
    const apiToken = body?.apiToken;
    const domain = body?.domain;
    const label = body?.label;
    const tunnelId = body?.tunnelId;
    const tunnelSecret = body?.tunnelSecret;
    if (typeof apiToken !== 'string' || !apiToken.trim()) {
      badRequest(ctx, 'apiToken is required (paste your scoped Cloudflare API token).');
      return;
    }
    if (typeof domain !== 'string' || !domain.trim()) {
      badRequest(ctx, 'domain is required (a wildcard ingress rule *.<domain> will be created on the tunnel).');
      return;
    }
    if (label !== undefined && typeof label !== 'string') {
      badRequest(ctx, 'label must be a string if provided.');
      return;
    }
    // Either both tunnel fields are present, or neither. Half-supply is
    // almost always a UI bug or a user who started filling the form and
    // changed their mind — fail loud rather than silently picking a path.
    const hasTunnelId = tunnelId !== undefined && tunnelId !== null && tunnelId !== '';
    const hasTunnelSecret = tunnelSecret !== undefined && tunnelSecret !== null && tunnelSecret !== '';
    if (hasTunnelId !== hasTunnelSecret) {
      badRequest(ctx, 'tunnelId and tunnelSecret must both be provided (or both omitted). To create a new tunnel, leave both empty.');
      return;
    }
    if (tunnelId !== undefined && tunnelId !== null && typeof tunnelId !== 'string') {
      badRequest(ctx, 'tunnelId must be a string if provided.');
      return;
    }
    if (tunnelSecret !== undefined && tunnelSecret !== null && typeof tunnelSecret !== 'string') {
      badRequest(ctx, 'tunnelSecret must be a string if provided.');
      return;
    }

    try {
      const existingTunnel =
        hasTunnelId && hasTunnelSecret
          ? { tunnelId: tunnelId as string, tunnelSecret: tunnelSecret as string }
          : undefined;
      const summary = await addCloudflareAccount(
        user.id,
        apiToken,
        typeof label === 'string' ? label : '',
        domain,
        existingTunnel
      );

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'user.cloudflare.account.add',
        targetResourceId: summary.tunnelId,
        metadata: {
          accountId: summary.accountId,
          tunnelId: summary.tunnelId,
          label: summary.label,
          domain,
          adopted: Boolean(existingTunnel),
        },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] user.cloudflare.account.add:', err));

      ctx.res.json(summary, 201);
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      console.error('[user-cloudflare] add account failed:', msg);
      badRequest(ctx, msg);
    }
  });

  // ─── PATCH /api/me/cloudflare/accounts/:id ────────────────────────────────
  // Body: { label?, apiToken?, tunnelId?, tunnelSecret?, domain? }
  // All fields optional — only those present are applied. Absent fields
  // keep their current value. Sensitive fields (apiToken, tunnelSecret)
  // are sent as plaintext over TLS; server re-encrypts before persist.
  //
  // Validations (delegated to updateCloudflareAccount):
  //   - apiToken: ≥16 chars, active per CF, resolves to SAME accountId as
  //     existing record (cross-account swap rejected with clear message).
  //   - tunnelId: if changed, must exist under the account (CF lookup).
  //   - tunnelSecret: 64 hex chars (32 bytes — CF's format).
  //   - domain: lowercase FQDN with at least one dot. Empty/whitespace =
  //     "leave unchanged"; non-empty + different from stored swaps the
  //     tunnel's wildcard ingress rule.
  //
  // k8s side-effect: when tunnelId or tunnelSecret changes, the cloudflared
  // pod's Secret is replaced and the Deployment is restarted so the new
  // TUNNEL_TOKEN is picked up. CF side-effect: when domain changes, the
  // old `*.<oldDomain>` rule is removed and `*.<newDomain>` is added.
  //
  // PAT-gated to 'write'.
  api.patch('/api/me/cloudflare/accounts/:id', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const accountId = ctx.params.id as string;
    const body = ctx.body as {
      label?: unknown;
      apiToken?: unknown;
      tunnelId?: unknown;
      tunnelSecret?: unknown;
      domain?: unknown;
    } | undefined;
    const patch: {
      label?: string;
      apiToken?: string;
      tunnelId?: string;
      tunnelSecret?: string;
      domain?: string;
    } = {};

    if (body?.label !== undefined) {
      if (typeof body.label !== 'string') {
        badRequest(ctx, 'label must be a string.');
        return;
      }
      patch.label = body.label;
    }
    if (body?.apiToken !== undefined) {
      if (typeof body.apiToken !== 'string') {
        badRequest(ctx, 'apiToken must be a string.');
        return;
      }
      patch.apiToken = body.apiToken;
    }
    if (body?.tunnelId !== undefined) {
      if (typeof body.tunnelId !== 'string') {
        badRequest(ctx, 'tunnelId must be a string.');
        return;
      }
      patch.tunnelId = body.tunnelId;
    }
    if (body?.tunnelSecret !== undefined) {
      if (typeof body.tunnelSecret !== 'string') {
        badRequest(ctx, 'tunnelSecret must be a string.');
        return;
      }
      patch.tunnelSecret = body.tunnelSecret;
    }
    if (body?.domain !== undefined) {
      if (typeof body.domain !== 'string') {
        badRequest(ctx, 'domain must be a string if provided.');
        return;
      }
      patch.domain = body.domain;
    }

    if (
      patch.label === undefined &&
      patch.apiToken === undefined &&
      patch.tunnelId === undefined &&
      patch.tunnelSecret === undefined &&
      patch.domain === undefined
    ) {
      badRequest(ctx, 'Nothing to update — send at least one of { label, apiToken, tunnelId, tunnelSecret, domain }.');
      return;
    }

    try {
      const summary = await updateCloudflareAccount(user.id, accountId, patch);

      // Audit which fields were touched (without leaking values — just booleans).
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'user.cloudflare.account.update',
        targetResourceId: summary.tunnelId,
        metadata: {
          accountId: summary.accountId,
          label: summary.label,
          domain: summary.domain,
          touched: {
            label: patch.label !== undefined,
            apiToken: patch.apiToken !== undefined,
            tunnelId: patch.tunnelId !== undefined,
            tunnelSecret: patch.tunnelSecret !== undefined,
            domain: patch.domain !== undefined,
          },
        },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] user.cloudflare.account.update:', err));

      ctx.res.json(summary);
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      console.error('[user-cloudflare] update account failed:', msg);
      badRequest(ctx, msg);
    }
  });

  // ─── DELETE /api/me/cloudflare/accounts/:id ───────────────────────────────
  // Cascades: bound projects flip to undefined (platform-default fallback)
  // + their custom domains to pending; CF tunnel + cloudflared Deployment +
  // Secret deleted; account removed from user's list.
  //
  // PAT-gated to 'write'. No body. 204 on success.
  api.delete('/api/me/cloudflare/accounts/:id', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const accountId = ctx.params.id as string;
    try {
      await removeCloudflareAccount(user.id, accountId);

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'user.cloudflare.account.remove',
        targetResourceId: accountId,
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] user.cloudflare.account.remove:', err));

      ctx.res.writeHead(204);
      ctx.res.end();
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      console.error('[user-cloudflare] remove account failed:', msg);
      badRequest(ctx, msg);
    }
  });

  // ─── GET /api/me/cloudflare/platform-default ──────────────────────────────
  // Public projection of the operator-provided platform-default CF account.
  // Returns null when not configured (env vars missing). Used by the
  // dashboard's /settings page to show the "Platform default configured by
  // operator" info row.
  api.get('/api/me/cloudflare/platform-default', async (ctx: ServerRouteContext) => {
    requireAuth(ctx);
    const status: PlatformCloudflareStatus | null = getPlatformDefaultStatus();
    ctx.res.json(status);
  });

  // ─── POST /api/me/cloudflare/tunnels/rotate-secret ────────────────────────
  // Body: { apiToken: string, tunnelId: string }
  // "I lost my tunnel secret" helper for the adopt-tunnel flow. Validates
  // the pasted API token, resolves the CF account ID, confirms the tunnel
  // exists under that account, then rotates the secret via PATCH on CF's
  // /cfd_tunnel/:id. Returns { tunnelSecret } — the caller pastes this
  // into the Tunnel Secret field of the adopt form.
  //
  // WARNING surfaced to the user by the UI: rotating invalidates the prior
  // secret; any cloudflared connector currently using this tunnel will
  // disconnect within ~30s and must be re-provisioned with the new token.
  //
  // Requires "Cloudflare Tunnel: Write" on the API token; a Read-only
  // token gets a 403 from CF (handled in user-cf.ts with an actionable
  // message).
  //
  // PAT-gated to 'write' — this is a destructive CF mutation.
  //
  // Why this isn't scoped under /accounts/:id: rotation takes the raw API
  // token (not our stored encrypted one) because we don't yet store which
  // CF account a tunnel lives under when the user is mid-adoption (they
  // haven't clicked Add yet). The token they paste is the source of truth
  // for both auth and account resolution at this point. Once the account
  // is added, future rotations can go through the stored encrypted token
  // via an /accounts/:id/tunnel-secret endpoint — not built yet because
  // it requires a k8s Deployment restart + Secret re-encryption.
  api.post('/api/me/cloudflare/tunnels/rotate-secret', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const body = ctx.body as { apiToken?: unknown; tunnelId?: unknown } | undefined;
    const apiToken = body?.apiToken;
    const tunnelId = body?.tunnelId;
    if (typeof apiToken !== 'string' || !apiToken.trim()) {
      badRequest(ctx, 'apiToken is required (paste the CF API token tied to this tunnel).');
      return;
    }
    if (typeof tunnelId !== 'string' || !tunnelId.trim()) {
      badRequest(ctx, 'tunnelId is required.');
      return;
    }

    try {
      const accountId = await resolveAccountIdFromToken(apiToken);
      const { tunnelSecret, tunnelName } = await rotateTunnelSecret(apiToken, accountId, tunnelId);

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'user.cloudflare.tunnel.rotate',
        targetResourceId: tunnelId,
        metadata: { accountId, tunnelId, tunnelName },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] user.cloudflare.tunnel.rotate:', err));

      // CNAME target is derived from the tunnel ID — same formula as
      // accountToSummary uses for stored accounts. Surfaced here so the UI
      // can identify which tunnel was rotated without recomputing.
      ctx.res.json({
        tunnelSecret,
        tunnelName,
        cnameTarget: `${tunnelId}.cfargotunnel.com`,
      });
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      console.error('[user-cloudflare] rotate-secret failed:', msg);
      badRequest(ctx, msg);
    }
  });
}

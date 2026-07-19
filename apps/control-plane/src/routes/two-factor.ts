import { createHash } from 'node:crypto';
import QRCode from 'qrcode';
import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { ApiError, AuditAction, TwoFactorSetupResponse, TwoFactorStatusResponse } from '@web-deploy/shared-types';
import { requireAuth } from '../auth/authorize.ts';
import type { AuthedRequest } from '../auth/auth-context.ts';
import { createTokenForUser, verifyTwoFactorChallengeToken } from '../auth/jwt.ts';
import { generateTotpSecret, totpUri, verifyTotp } from '../auth/totp.ts';
import { config } from '../config.ts';
import { decrypt, encrypt } from '../crypto/aes.ts';
import { getUser, patchUser } from '../db/users.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

const attempts = new Map<string, { count: number; expiresAt: number }>();

export function registerTwoFactorRoutes(api: ServerRouter): void {
  api.get('/api/me/two-factor', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    const response: TwoFactorStatusResponse = {
      enabled: Boolean(user.twoFactorSecret && user.twoFactorEnabledAt),
      enabledAt: user.twoFactorEnabledAt,
      pending: Boolean(user.twoFactorPendingSecret),
    };
    ctx.res.json(response);
  });

  api.post('/api/me/two-factor/setup', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!jwtOnly(ctx)) return;
    if (user.twoFactorSecret) return bad(ctx, 'Two-factor authentication is already enabled', 409);
    const secret = generateTotpSecret();
    await patchUser(user.id, { twoFactorPendingSecret: encrypt(secret) });
    const uri = totpUri(secret, user.username);
    const response: TwoFactorSetupResponse = {
      secret,
      otpauthUri: uri,
      qrCodeDataUrl: await QRCode.toDataURL(uri, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 240,
        color: { dark: '#111827ff', light: '#ffffffff' },
      }),
    };
    ctx.res.json(response);
  });

  api.post('/api/me/two-factor/enable', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!jwtOnly(ctx)) return;
    const code = readCode(ctx);
    if (!user.twoFactorPendingSecret) return bad(ctx, 'Start two-factor setup first', 409);
    const secret = decrypt(user.twoFactorPendingSecret);
    if (!verifyTotp(secret, code)) return bad(ctx, 'Invalid authentication code');
    const enabledAt = new Date().toISOString();
    await patchUser(user.id, {
      twoFactorSecret: encrypt(secret),
      twoFactorPendingSecret: undefined,
      twoFactorEnabledAt: enabledAt,
    });
    void audit(ctx, user.id, user.username, 'auth.two_factor_enable');
    ctx.res.json({ enabled: true, enabledAt, pending: false } satisfies TwoFactorStatusResponse);
  });

  api.post('/api/me/two-factor/disable', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!jwtOnly(ctx)) return;
    if (!user.twoFactorSecret) return bad(ctx, 'Two-factor authentication is not enabled', 409);
    if (!verifyTotp(decrypt(user.twoFactorSecret), readCode(ctx))) return bad(ctx, 'Invalid authentication code');
    await patchUser(user.id, {
      twoFactorSecret: undefined,
      twoFactorPendingSecret: undefined,
      twoFactorEnabledAt: undefined,
    });
    void audit(ctx, user.id, user.username, 'auth.two_factor_disable');
    ctx.res.json({ enabled: false, pending: false } satisfies TwoFactorStatusResponse);
  });

  api.post('/api/auth/two-factor/verify', async (ctx: ServerRouteContext) => {
    const body = (ctx.body ?? {}) as { challenge?: unknown; code?: unknown };
    const challenge = typeof body.challenge === 'string' ? body.challenge : '';
    const code = typeof body.code === 'string' ? body.code : '';
    const payload = verifyTwoFactorChallengeToken(challenge, config.jwtSecret);
    if (!payload) return bad(ctx, 'Two-factor challenge is invalid or expired', 401);

    const key = createHash('sha256').update(challenge).digest('hex');
    const prior = attempts.get(key);
    if (prior && prior.expiresAt > Date.now() && prior.count >= 5) {
      return bad(ctx, 'Too many attempts; sign in again', 429);
    }
    const user = await getUser(payload.sub);
    if (!user?.active || !user.twoFactorSecret) return bad(ctx, 'Two-factor challenge is no longer valid', 401);
    if (!verifyTotp(decrypt(user.twoFactorSecret), code)) {
      attempts.set(key, { count: (prior?.count ?? 0) + 1, expiresAt: payload.exp * 1000 });
      return bad(ctx, 'Invalid authentication code', 401);
    }
    attempts.delete(key);
    await patchUser(user.id, { lastLoginAt: new Date().toISOString() });
    const token = createTokenForUser(user, config.jwtSecret, config.jwtExpiresInSec);
    void audit(ctx, user.id, user.username, 'auth.login', { provider: user.oauthProvider, twoFactor: true });
    ctx.res.json({ token });
  });
}

function readCode(ctx: ServerRouteContext): string {
  const body = (ctx.body ?? {}) as { code?: unknown };
  return typeof body.code === 'string' ? body.code : '';
}

function jwtOnly(ctx: ServerRouteContext): boolean {
  if (!(ctx.req as AuthedRequest).pat) return true;
  bad(ctx, 'Use an interactive dashboard session to change two-factor authentication', 403);
  return false;
}

function bad(ctx: ServerRouteContext, message: string, status = 400): void {
  const error: ApiError = { error: status === 401 ? 'unauthorized' : 'bad_request', message };
  ctx.res.json(error, status);
}

function audit(
  ctx: ServerRouteContext,
  userId: string,
  username: string,
  action: AuditAction,
  metadata?: Record<string, unknown>,
): Promise<void> {
  return appendEvent({ actorUserId: userId, actorUsername: username, action, metadata, ipAddress: clientIp(ctx.req) })
    .catch((err) => console.error(`[audit] ${action}:`, err));
}

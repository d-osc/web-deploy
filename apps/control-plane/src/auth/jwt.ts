import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OAuthProvider, User } from '@web-deploy/shared-types';

export interface JwtPayload {
  sub: string;
  iat: number;
  exp: number;
  /** OAuth provider used for this login. Absent on legacy `sub='admin'` tokens. */
  provider?: OAuthProvider;
  /** Absent for normal sessions; challenge tokens can only finish 2FA. */
  purpose?: 'two_factor';
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(payload: JwtPayload, secret: string): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const headerB64 = b64url(JSON.stringify(header));
  const payloadB64 = b64url(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

/**
 * Issue a JWT for an authenticated user. `sub` is the user's UUID. The OAuth
 * provider is embedded as a claim so we can tell how a session originated
 * (useful for the audit log and for OAuth account-linking later).
 */
export function createTokenForUser(
  user: Pick<User, 'id' | 'oauthProvider'>,
  secret: string,
  expiresInSec: number
): string {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    { sub: user.id, iat: now, exp: now + expiresInSec, provider: user.oauthProvider },
    secret
  );
}

export function verifyToken(token: string, secret: string): JwtPayload | null {
  const payload = verifySignedToken(token, secret);
  return payload && !payload.purpose ? payload : null;
}

export function createTwoFactorChallengeToken(
  user: Pick<User, 'id' | 'oauthProvider'>,
  secret: string,
): string {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: user.id, iat: now, exp: now + 300, provider: user.oauthProvider, purpose: 'two_factor' }, secret);
}

export function verifyTwoFactorChallengeToken(token: string, secret: string): JwtPayload | null {
  const payload = verifySignedToken(token, secret);
  return payload?.purpose === 'two_factor' ? payload : null;
}

function verifySignedToken(token: string, secret: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sig] = parts as [string, string, string];
  const data = `${headerB64}.${payloadB64}`;
  const expectedSig = createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString()) as JwtPayload;
    if (typeof payload.exp !== 'number' || Math.floor(Date.now() / 1000) >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

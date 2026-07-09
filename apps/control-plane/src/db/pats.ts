import { randomUUID, createHash, randomBytes } from 'node:crypto';
import { Database } from '@elitjs/database';
import type { PatScope, PersonalAccessToken } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/pats', language: 'ts' });

/** Prefix that distinguishes PATs from JWTs at a glance. */
export const PAT_PREFIX = 'wdp_';

/**
 * All four PAT scopes, in display order. Used both to validate on create and
 * to backfill legacy PATs (those that predate scopes) on read — they get full
 * access to preserve current behavior.
 */
export const ALL_PAT_SCOPES: readonly PatScope[] = [
  'read',
  'deploy',
  'write',
  'admin',
];

const SCOPE_SET = new Set<PatScope>(ALL_PAT_SCOPES);

/**
 * Validate + normalize a scope array. Drops duplicates, unknown values, and
 * always includes `read` (a PAT that can do anything but read is nonsensical —
 * even `deploy` needs to read status). Returns a fresh array in display order.
 */
export function normalizeScopes(scopes: unknown): PatScope[] {
  const arr = Array.isArray(scopes) ? scopes : [];
  const seen = new Set<PatScope>();
  for (const s of arr) {
    if (typeof s === 'string' && SCOPE_SET.has(s as PatScope)) {
      seen.add(s as PatScope);
    }
  }
  seen.add('read');
  return ALL_PAT_SCOPES.filter((s) => seen.has(s));
}

/**
 * Hash a raw PAT for storage. sha256 is sufficient — raw tokens are 32 bytes
 * of CSPRNG entropy, so brute-force is infeasible. We don't need a salt
 * because the input space is huge (no rainbow tables help).
 */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Generate a raw PAT. 32 bytes of CSPRNG → ~43 chars of base64url. */
export function generateRawToken(): string {
  return PAT_PREFIX + randomBytes(32).toString('base64url');
}

/** Quick check used by the auth middleware to choose the PAT vs JWT branch. */
export function looksLikePat(token: string): boolean {
  return token.startsWith(PAT_PREFIX);
}

export interface CreatePatInput {
  userId: string;
  name: string;
  expiresAt?: string;
  /** Scopes to grant. Will be normalized (unknown dropped, `read` ensured). */
  scopes: PatScope[];
}

/**
 * Create a PAT. Returns the stored record (with display-only prefix) AND the
 * raw token value. The caller must hand the raw value back to the user — it
 * is never persisted server-side and cannot be recovered.
 */
export async function createPat(
  input: CreatePatInput
): Promise<{ stored: PersonalAccessToken; rawToken: string }> {
  const all = await readAll();
  const rawToken = generateRawToken();
  const scopes = normalizeScopes(input.scopes);
  const stored: PersonalAccessToken = {
    id: randomUUID(),
    name: input.name,
    prefix: rawToken.slice(PAT_PREFIX.length, PAT_PREFIX.length + 8),
    scopes,
    createdAt: new Date().toISOString(),
    expiresAt: input.expiresAt,
  };
  await writeAll([
    ...all,
    {
      id: stored.id,
      userId: input.userId,
      name: stored.name,
      tokenHash: hashToken(rawToken),
      prefix: stored.prefix,
      scopes,
      createdAt: stored.createdAt,
      expiresAt: stored.expiresAt,
    },
  ]);
  return { stored, rawToken };
}

export async function listPatsByUser(
  userId: string
): Promise<PersonalAccessToken[]> {
  const all = await readAll();
  return all
    .filter((p) => p.userId === userId)
    .map(toPublic)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Look up a PAT by its raw value. Used by the auth middleware on every
 * PAT-authenticated request. Returns null on miss, expired, or revoked.
 * Side effect: touches `lastUsedAt` on hit.
 */
export async function getPatByRawToken(
  rawToken: string
): Promise<{ pat: PersonalAccessToken; userId: string } | null> {
  if (!looksLikePat(rawToken)) return null;
  const all = await readAll();
  const hash = hashToken(rawToken);
  const found = all.find((p) => p.tokenHash === hash);
  if (!found) return null;
  if (found.expiresAt) {
    const expiresAt = Date.parse(found.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return null;
  }
  // Best-effort lastUsedAt touch — don't block response on a write failure.
  void touchLastUsed(found.id).catch(() => {});
  return {
    pat: toPublic(found),
    userId: found.userId,
  };
}

export async function getPat(id: string): Promise<PersonalAccessToken | null> {
  const all = await readAll();
  const found = all.find((p) => p.id === id);
  return found ? toPublic(found) : null;
}

export async function revokePat(
  id: string,
  userId: string
): Promise<boolean> {
  const all = await readAll();
  const next = all.filter((p) => !(p.id === id && p.userId === userId));
  if (next.length === all.length) return false;
  await writeAll(next);
  return true;
}

/**
 * Update a PAT's metadata (name + scopes). Only touches the fields supplied
 * in the patch; absent fields keep their current value. The raw token value
 * and its hash are NOT changed — callers wanting a fresh raw value use
 * `regeneratePat` instead. Returns the updated public projection, or null
 * when no row matched (wrong id or not owned by the caller).
 */
export async function updatePat(
  id: string,
  userId: string,
  patch: { name?: string; scopes?: PatScope[] }
): Promise<PersonalAccessToken | null> {
  const all = await readAll();
  const idx = all.findIndex((p) => p.id === id && p.userId === userId);
  if (idx === -1) return null;
  const existing = all[idx]!;
  const next: StoredPat = { ...existing };
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (trimmed) next.name = trimmed;
  }
  if (patch.scopes !== undefined) {
    next.scopes = normalizeScopes(patch.scopes);
  }
  all[idx] = next;
  await writeAll(all);
  return toPublic(next);
}

/**
 * Rotate the raw token value for an existing PAT. Generates a fresh 32-byte
 * raw token, updates both `tokenHash` and `prefix`, and returns the new raw
 * value alongside the updated public projection. The previous raw token is
 * invalidated immediately — any CLI or script still using it will fail auth
 * on the next request. Id/name/scopes/expiry are preserved.
 *
 * Returns null when no row matched (wrong id or not owned by caller).
 */
export async function regeneratePat(
  id: string,
  userId: string
): Promise<{ stored: PersonalAccessToken; rawToken: string } | null> {
  const all = await readAll();
  const idx = all.findIndex((p) => p.id === id && p.userId === userId);
  if (idx === -1) return null;
  const existing = all[idx]!;
  const rawToken = generateRawToken();
  const next: StoredPat = {
    ...existing,
    tokenHash: hashToken(rawToken),
    prefix: rawToken.slice(PAT_PREFIX.length, PAT_PREFIX.length + 8),
  };
  all[idx] = next;
  await writeAll(all);
  return { stored: toPublic(next), rawToken };
}

async function touchLastUsed(id: string): Promise<void> {
  const all = await readAll();
  const idx = all.findIndex((p) => p.id === id);
  if (idx === -1) return;
  const existing = all[idx];
  if (!existing) return;
  all[idx] = { ...existing, lastUsedAt: new Date().toISOString() };
  await writeAll(all);
}

interface StoredPat {
  id: string;
  userId: string;
  name: string;
  tokenHash: string;
  prefix: string;
  /**
   * Scopes granted. Optional on stored rows that predate this field; on read
   * we treat missing/null as ALL_PAT_SCOPES so legacy tokens preserve their
   * original full-access behavior without needing a migration.
   */
  scopes?: PatScope[];
  lastUsedAt?: string;
  createdAt: string;
  expiresAt?: string;
}

function toPublic(p: StoredPat): PersonalAccessToken {
  return {
    id: p.id,
    name: p.name,
    prefix: p.prefix,
    // Legacy PATs without a scopes field keep full access — the field was
    // optional until this slice shipped, so a stored null means "predates
    // scopes" rather than "intentionally empty".
    scopes: p.scopes && p.scopes.length > 0 ? p.scopes : [...ALL_PAT_SCOPES],
    lastUsedAt: p.lastUsedAt,
    createdAt: p.createdAt,
    expiresAt: p.expiresAt,
  };
}

async function readAll(): Promise<StoredPat[]> {
  try {
    const code = db.read('pats');
    const match = code?.match(/export const pats = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as StoredPat[];
  } catch {
    return [];
  }
}

async function writeAll(pats: StoredPat[]): Promise<void> {
  const code = `export const pats = ${JSON.stringify(pats, null, 2)};\n`;
  db.save('pats', code);
}

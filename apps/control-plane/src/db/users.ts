import { randomUUID } from 'node:crypto';
import { Database } from 'elit/database';
import type { OAuthProvider, User } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/users', language: 'ts' });

/**
 * Profile fields returned by an OAuth provider after a successful login.
 * `username` is required; everything else is best-effort and may be missing
 * (especially for Google, which often omits `displayName`/`avatarUrl` for
 * workspace-restricted accounts).
 */
export interface OAuthProfile {
  subject: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
}

export async function listUsers(): Promise<User[]> {
  return readAll();
}

export async function getUser(id: string): Promise<User | null> {
  const all = await readAll();
  return all.find((u) => u.id === id) ?? null;
}

export async function findByUsername(username: string): Promise<User | null> {
  const all = await readAll();
  const lower = username.toLowerCase();
  return all.find((u) => u.username.toLowerCase() === lower) ?? null;
}

export async function findByOauth(
  provider: OAuthProvider,
  subject: string
): Promise<User | null> {
  const all = await readAll();
  return (
    all.find(
      (u) => u.oauthProvider === provider && u.oauthSubject === subject
    ) ?? null
  );
}

export async function hasAnyAdmin(): Promise<boolean> {
  const all = await readAll();
  return all.some((u) => u.isAdmin && u.active);
}

export async function hasAnyUser(): Promise<boolean> {
  const all = await readAll();
  return all.length > 0;
}

/**
 * Find an existing user by OAuth identity, or create a new one. Username
 * collisions (across separate identities) are resolved by appending `-2`,
 * `-3`, etc. New users are never admins — claim-admin is the only path to
 * gain `isAdmin`.
 */
export async function findOrCreateByOauth(
  provider: OAuthProvider,
  profile: OAuthProfile
): Promise<User> {
  const existing = await findByOauth(provider, profile.subject);
  if (existing) {
    // Refresh denormalized profile fields + lastLoginAt on each login.
    const patch: Partial<User> = { lastLoginAt: new Date().toISOString() };
    if (profile.displayName && profile.displayName !== existing.displayName) {
      patch.displayName = profile.displayName;
    }
    if (profile.email && profile.email !== existing.email) {
      patch.email = profile.email;
    }
    if (profile.avatarUrl && profile.avatarUrl !== existing.avatarUrl) {
      patch.avatarUrl = profile.avatarUrl;
    }
    return patchUser(existing.id, patch);
  }
  return createUser(provider, profile);
}

async function createUser(
  provider: OAuthProvider,
  profile: OAuthProfile
): Promise<User> {
  const all = await readAll();
  const username = await pickUniqueUsername(profile.username, all);
  const now = new Date().toISOString();
  const user: User = {
    id: randomUUID(),
    oauthProvider: provider,
    oauthSubject: profile.subject,
    username,
    displayName: profile.displayName,
    email: profile.email,
    avatarUrl: profile.avatarUrl,
    isAdmin: false,
    active: true,
    createdAt: now,
    lastLoginAt: now,
  };
  await writeAll([...all, user]);
  return user;
}

async function pickUniqueUsername(
  base: string,
  existing: User[]
): Promise<string> {
  const lower = (s: string): string => s.toLowerCase();
  const taken = new Set(existing.map((u) => lower(u.username)));
  if (!taken.has(lower(base))) return base;
  // GitHub logins can contain hyphens; keep them. Restrict suffix to digits.
  const sanitizedBase = base.replace(/[^A-Za-z0-9_-]/g, '-');
  for (let i = 2; i < 1000; i++) {
    const candidate = `${sanitizedBase}-${i}`;
    if (!taken.has(lower(candidate))) return candidate;
  }
  // Fallback: append a short random suffix.
  return `${sanitizedBase}-${randomUUID().slice(0, 8)}`;
}

export async function patchUser(
  id: string,
  patch: Partial<User>
): Promise<User> {
  const all = await readAll();
  const idx = all.findIndex((u) => u.id === id);
  if (idx === -1) {
    throw new Error(`user ${id} not found`);
  }
  const existing = all[idx];
  if (!existing) throw new Error(`user ${id} not found`);
  const next: User = { ...existing, ...patch, id: existing.id };
  all[idx] = next;
  await writeAll(all);
  return next;
}

export async function setAdmin(id: string, isAdmin: boolean): Promise<User> {
  return patchUser(id, { isAdmin });
}

export async function setActive(id: string, active: boolean): Promise<User> {
  return patchUser(id, { active });
}

async function readAll(): Promise<User[]> {
  try {
    const code = db.read('users');
    const match = code?.match(/export const users = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as User[];
  } catch {
    return [];
  }
}

async function writeAll(users: User[]): Promise<void> {
  const code = `export const users = ${JSON.stringify(users, null, 2)};\n`;
  db.save('users', code);
}

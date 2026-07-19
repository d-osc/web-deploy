import { randomUUID } from 'node:crypto';
import { Database } from '@elitjs/database';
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
    // Refresh denormalized profile fields. lastLoginAt is written only after
    // the complete login flow (including 2FA) succeeds.
    const patch: Partial<User> = {};
    if (profile.displayName && profile.displayName !== existing.displayName) {
      patch.displayName = profile.displayName;
    }
    if (profile.email && profile.email !== existing.email) {
      patch.email = profile.email;
    }
    if (profile.avatarUrl && profile.avatarUrl !== existing.avatarUrl) {
      patch.avatarUrl = profile.avatarUrl;
    }
    return Object.keys(patch).length > 0 ? patchUser(existing.id, patch) : existing;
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

/**
 * M7.6 one-shot migration: convert each user's pre-refactor single-account
 * CF fields (`cloudflareApiToken`, `cloudflareAccountId`, `cloudflareTunnelId`,
 * `cloudflareTunnelSecret`, `cloudflareConnectedAt`) into the new
 * `cloudflareAccounts: CloudflareAccount[]` array shape.
 *
 * Idempotent via data shape (matches the `backfillProjectSlugs` pattern):
 * users who already have `cloudflareAccounts` set are skipped, so subsequent
 * boots are no-ops. Saves once at the end if any user was migrated.
 *
 * The migrated entry carries a fresh UUID (`id`), label `'Migrated'`,
 * and copies the encrypted apiToken + tunnelSecret verbatim (no
 * re-encryption — the AES key is the same). The five old fields are
 * cleared (`undefined`) on the migrated user.
 *
 * Runs BEFORE `backfillCustomDomainsToPending` in the boot chain so the
 * latter can stamp `project.cloudflareAccountId = '<migrated-uuid>'` for
 * pre-refactor projects — keeping existing custom domains on the same
 * tunnel they were using.
 */
export async function migrateUserCloudflareToAccounts(): Promise<void> {
  const users = await readAll();
  let migrated = 0;
  let changed = false;
  const next = users.map((u) => {
    // Read legacy fields through a typed projection — the User interface no
    // longer declares them, but on-disk records created before M7.6 still do.
    const legacy = u as User & LegacyCloudflareUser;
    // Skip users with no old fields OR already-migrated users.
    if (!legacy.cloudflareApiToken || u.cloudflareAccounts) return u;
    migrated += 1;
    changed = true;
    const {
      cloudflareApiToken,
      cloudflareAccountId,
      cloudflareTunnelId,
      cloudflareTunnelSecret,
      cloudflareConnectedAt,
      ...rest
    } = legacy;
    const migratedUser: User = {
      ...rest,
      cloudflareAccounts: [
        {
          id: randomUUID(),
          label: 'Migrated',
          apiToken: cloudflareApiToken,
          accountId: cloudflareAccountId!,
          tunnelId: cloudflareTunnelId!,
          tunnelSecret: cloudflareTunnelSecret!,
          connectedAt: cloudflareConnectedAt ?? new Date().toISOString(),
        },
      ],
    };
    return migratedUser;
  });
  if (changed) {
    await writeAll(next);
    console.log(
      `[users] M7.6 migration: converted ${migrated} user(s) from single-account fields to cloudflareAccounts[]`
    );
  }
}

/**
 * Pre-M7.6 shape: a user with single-account CF fields. Used only by
 * `migrateUserCloudflareToAccounts` to read on-disk legacy records that
 * predate the cloudflareAccounts[] array shape. Not exported — internal
 * migration detail.
 */
interface LegacyCloudflareUser {
  cloudflareApiToken?: string;
  cloudflareAccountId?: string;
  cloudflareTunnelId?: string;
  cloudflareTunnelSecret?: string;
  cloudflareConnectedAt?: string;
}

/**
 * Idempotent boot migration: seed `resourceUsage` for every user who lacks
 * it. Memory/CPU/disk usage is computed on demand, so the only field that
 * needs persisting here is the network counter — a fresh zero with the
 * current month as the anchor. New users created via OAuth don't go through
 * this function (they get `resourceUsage` seeded inline at createUser time
 * in a future iteration); for now this boot migration is what stamps every
 * existing user.
 *
 * Idempotent via data shape (matches `migrateUserCloudflareToAccounts`
 * pattern): users with `resourceUsage` already set are skipped, so subsequent
 * boots are no-ops. Saves once at the end if any user was stamped.
 *
 * Runs AFTER `migrateUserCloudflareToAccounts` in the boot chain — order
 * doesn't actually matter for correctness (the fields don't overlap), but
 * keeping user-shape migrations grouped makes the boot log easier to scan.
 */
export async function seedUserResourceUsage(): Promise<void> {
  const users = await readAll();
  let stamped = 0;
  let changed = false;
  const now = new Date().toISOString();
  const next = users.map((u) => {
    if (u.resourceUsage) return u;
    stamped += 1;
    changed = true;
    return {
      ...u,
      resourceUsage: {
        networkBytesThisMonth: 0,
        networkMonthAnchor: now,
      },
    };
  });
  if (changed) {
    await writeAll(next);
    console.log(
      `[users] seeded resourceUsage for ${stamped} user(s) — network counter at 0, month anchor set to ${now}`
    );
  }
}

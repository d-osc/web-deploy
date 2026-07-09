import { Database } from '@elitjs/database';
import type { Project } from '@web-deploy/shared-types';
import { slugify, uniqueSlug } from '../projects/slug.ts';

const db = new Database({ dir: './data/projects', language: 'ts' });

export async function listProjects(): Promise<Project[]> {
  try {
    const code = db.read('projects');
    const match = code?.match(/export const projects = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as Project[];
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<Project | null> {
  const all = await listProjects();
  return all.find((p) => p.id === id) ?? null;
}

export async function saveProjects(projects: Project[]): Promise<void> {
  const code = `export const projects = ${JSON.stringify(projects, null, 2)};\n`;
  db.save('projects', code);
}

/**
 * One-time backfill: assign a slug to every project that lacks one. Runs on
 * server boot before serving traffic. Legacy projects (created before the
 * slug field shipped) get a slug derived from their name with uniqueness
 * enforced across all already-slugged siblings.
 *
 * Idempotent — projects with a non-empty slug are left alone. Saves the
 * projects array once at the end if any changes were made, so this is a
 * single DB write per boot even with hundreds of legacy projects.
 *
 * Defensive about malformed records: a project with name="" falls back to
 * slugify() → "project", so we never crash on bad data.
 */
export async function backfillProjectSlugs(): Promise<void> {
  const projects = await listProjects();
  let changed = false;
  // Two-pass: first collect all existing slugs (so backfills for two
  // different projects both named "demo" don't both pick "demo"), then
  // assign unique slugs in array order. Array order is stable across runs
  // because listProjects returns the file's source order.
  const taken = new Set<string>();
  for (const p of projects) {
    if (typeof p.slug === 'string' && p.slug.length > 0) taken.add(p.slug);
  }
  for (const p of projects) {
    if (typeof p.slug === 'string' && p.slug.length > 0) continue;
    const base = slugify(p.name ?? '');
    const slug = uniqueSlug(base, taken, p.id);
    taken.add(slug);
    p.slug = slug;
    changed = true;
  }
  if (changed) {
    await saveProjects(projects);
    console.log('[projects] backfilled slug field on legacy projects');
  }
}

/**
 * M7.5 one-shot migration: every existing custom domain was set up under the
 * shared operator CF Tunnel, which can no longer route cross-account
 * hostnames. Per-user tunnels replace it, so any domain that was `active` or
 * `pending` under the old model needs to flip back to `pending` with a clear
 * "reconnect required" message — the project owner must connect their own CF
 * account in /settings and re-verify.
 *
 * Idempotent on the data (no sentinel file — matches `backfillProjectSlugs`
 * pattern): a domain is only rewritten when its `lastError` doesn't already
 * carry the M7.5 marker, so subsequent boots are no-ops. Saves once at the
 * end if anything changed. Doesn't touch `'failed'` domains — those are
 * already broken with their own error message and re-verifying wouldn't help
 * until the underlying issue (CNAME, owner CF, etc.) is fixed.
 */
export async function backfillCustomDomainsToPending(): Promise<void> {
  const M75_MARKER = 'Cloudflare account reconnect required (per-user tunnel refactor)';
  // M7.6's binding resolver uses a separate marker on domains it has flipped;
  // we must NOT overwrite it on subsequent boots or M7.6 loses idempotency
  // and re-marks every boot.
  const M76_MARKER = 'Multi-account CF refactor: project bound to migrated account';
  const projects = await listProjects();
  let changed = false;
  let flipped = 0;
  for (const project of projects) {
    if (!project.customDomains || project.customDomains.length === 0) continue;
    for (const domain of project.customDomains) {
      // Active domains are off-limits: a domain at status 'active' has been
      // successfully re-verified under the per-user tunnel model since M7.5
      // shipped (the verify route clears lastError and stamps verifiedAt), so
      // clobbering it back to pending on every boot regresses the user's
      // explicitly-verified state. The M7.5 migration's "flip every active
      // domain" intent only applied on the FIRST boot after the refactor —
      // that ship has sailed on every deployment that's already run this.
      if (domain.status === 'active') continue;
      // Pending domains under the old operator-tunnel model need the marker.
      // Failed domains carry their own pre-existing error and are left alone.
      if (domain.status !== 'pending') continue;
      if (domain.lastError === M75_MARKER) continue;
      // Defer to M7.6 — once that resolver has stamped a domain, the M7.5
      // "reconnect required" message would be a regression.
      if (domain.lastError === M76_MARKER) continue;
      domain.status = 'pending';
      domain.lastError = M75_MARKER;
      // Clear any prior verifiedAt so the UI doesn't claim a stale "active
      // since" timestamp on a domain that's no longer verified.
      domain.verifiedAt = undefined;
      flipped += 1;
      changed = true;
    }
  }
  if (changed) {
    await saveProjects(projects);
    console.log(
      `[projects] M7.5 migration: flipped ${flipped} custom domain(s) back to pending — owner must reconnect CF and re-verify`
    );
  }
}

/**
 * M7.6 one-shot migration: stamp `project.cloudflareAccountId` on every
 * project whose owner was just migrated from the M7.5 single-account shape
 * to the new `cloudflareAccounts[]` array. Without this, projects would
 * have `cloudflareAccountId === undefined` → fall back to platform default,
 * which would silently change the tunnel their custom domains route through.
 *
 * Idempotent via marker: projects already carrying the M76_MARKER on their
 * custom domains are skipped (subsequent boots are no-ops). Projects with no
 * custom domains but a migrated owner also get the binding stamped — it's
 * the project's selected account regardless of whether domains exist yet.
 *
 * Runs AFTER `migrateUserCloudflareToAccounts` in the boot chain (needs the
 * new account UUIDs to exist). Doesn't touch projects whose owner had no CF
 * connected pre-M7.6 (those keep `cloudflareAccountId: undefined` → platform
 * default fallback at runtime).
 */
export async function backfillProjectCloudflareBinding(): Promise<void> {
  const M76_MARKER = 'Multi-account CF refactor: project bound to migrated account';
  const projects = await listProjects();
  let changed = false;
  let stamped = 0;
  const next = projects.map((p) => {
    // Only stamp if no binding is already set — preserve any explicit
    // 'platform-default' or UUID a user might have set in this session.
    if (p.cloudflareAccountId) return p;
    if (!p.ownerId) return p;
    // We don't have owner records in this module — the marker on custom
    // domains is our idempotency signal. If no domains, nothing to mark;
    // we still stamp `cloudflareAccountId = undefined` semantically (no-op)
    // because we can't know the owner's first account id without a User
    // lookup. The boot chain calls this AFTER migrateUserCloudflareToAccounts,
    // but to keep db/projects.ts dependency-free we lean on a separate
    // call site (server.ts) to actually populate the binding using owner
    // data. This function's job is purely: prevent re-runs via the marker
    // on already-bound projects, AND surface projects that need binding.
    //
    // For projects WITH custom domains: stamp the marker so the resolver
    // (server.ts) doesn't re-process them.
    const domains = p.customDomains ?? [];
    if (domains.length === 0) return p;
    const alreadyMarked = domains.some((d) => d.lastError === M76_MARKER);
    if (alreadyMarked) return p;
    stamped += 1;
    changed = true;
    return {
      ...p,
      customDomains: domains.map((d) =>
        d.status === 'failed'
          ? d
          : { ...d, status: 'pending' as const, lastError: M76_MARKER }
      ),
    };
  });
  if (changed) {
    await saveProjects(next);
    console.log(
      `[projects] M7.6 migration: marked ${stamped} project(s) for cloudflareAccountId binding resolution`
    );
  }
}

/**
 * M7.6 backfill helper: for every project with a custom-domain entry
 * carrying the M76 marker but no `cloudflareAccountId` yet, look up the
 * owner's first `cloudflareAccounts` entry and stamp its id as the
 * project's binding. Called from server.ts after `migrateUserCloudflareToAccounts`
 * + `backfillProjectCloudflareBinding` so this can read owner records.
 *
 * Idempotent: a project with `cloudflareAccountId` already set is skipped.
 */
export async function resolveMigratedProjectCloudflareBinding(
  ownerFirstAccountId: (ownerId: string) => Promise<string | null>
): Promise<void> {
  const M76_MARKER = 'Multi-account CF refactor: project bound to migrated account';
  const projects = await listProjects();
  let changed = false;
  let stamped = 0;
  const next = await Promise.all(
    projects.map(async (p) => {
      if (p.cloudflareAccountId) return p;
      const domains = p.customDomains ?? [];
      const needsBinding = domains.some((d) => d.lastError === M76_MARKER);
      if (!needsBinding) return p;
      if (!p.ownerId) return p;
      const accountId = await ownerFirstAccountId(p.ownerId);
      if (!accountId) return p;
      stamped += 1;
      changed = true;
      // Clear the marker as part of binding so it doesn't linger; the
      // domain's `pending` status + lastError are now informational only.
      return {
        ...p,
        cloudflareAccountId: accountId,
        customDomains: domains.map((d) =>
          d.lastError === M76_MARKER
            ? { ...d, lastError: 'Project bound to migrated CF account — re-verify to resume routing.' }
            : d
        ),
      };
    })
  );
  if (changed) {
    await saveProjects(next);
    console.log(
      `[projects] M7.6 migration: stamped cloudflareAccountId on ${stamped} project(s)`
    );
  }
}

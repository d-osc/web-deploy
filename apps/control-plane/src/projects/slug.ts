/**
 * Slug helpers for project stable URLs.
 *
 * Slugs are DNS-safe labels derived from the project name. They form the host
 * segment of the project's stable URL (`https://<slug>.<APPS_BASE_DOMAIN>/`),
 * so they must obey DNS label rules: lowercase ASCII letters, digits, and
 * hyphens only; max 63 chars; can't start or end with a hyphen.
 *
 * Slugs are generated ONCE at project creation and never change — renaming a
 * project keeps the original slug so existing URLs / README links don't break.
 *
 * Collision policy: the FIRST project to claim a slugified name gets the clean
 * form (`dev-os`). Any subsequent project that slugifies to the same value
 * gets the unique project id prepended (`<id>-dev-os`). Because project ids
 * are UUIDs, id-prefixed slugs are guaranteed unique without any extra
 * coordination. Spaces in the name collapse to hyphens during slugify, so
 * "dev os" → "dev-os".
 */

/**
 * DNS label limit. A subdomain like `my-app.apps.example.com` is split on
 * dots; each label (`my-app`, `apps`, `example`, `com`) is independently
 * capped at 63 chars. Our slug is one label, so 63 is the ceiling.
 */
const MAX_SLUG_LEN = 63;

/**
 * Short sha length for deployment URLs. 8 chars matches git's default short
 * SHA (`git rev-parse --short`) and gives 4 billion distinct values — more
 * than enough to disambiguate concurrent deploys within one project.
 */
const SHORT_SHA_LEN = 8;

/**
 * Convert a free-form project name into a DNS-safe slug.
 *
 * Rules:
 *   - lowercase
 *   - replace any run of non-[a-z0-9] chars (spaces, punctuation, unicode)
 *     with a single hyphen
 *   - trim leading/trailing hyphens
 *   - truncate to MAX_SLUG_LEN chars
 *   - empty result → "project" (never returns "")
 *
 * Examples:
 *   "dev os"        → "dev-os"
 *   "My Cool App!"  → "my-cool-app"
 *   "café"          → "cafe"      (NFKD normalization strips the accent)
 *   "   "           → "project"   (no usable chars)
 *
 * Pure function — does NOT enforce uniqueness. Callers pair this with
 * `uniqueSlug()` against the existing slug set.
 */
export function slugify(name: string): string {
  const cleaned = name
    .toLowerCase()
    // Normalize Unicode (e.g. "é" → "e", "ñ" → "n") before stripping non-ASCII.
    // Saves reasonable names from turning into empty strings.
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LEN)
    // Re-trim hyphens that may have been exposed by the slice (e.g. the slice
    // landed mid-run and left a trailing hyphen).
    .replace(/-+$/g, '');

  return cleaned.length > 0 ? cleaned : 'project';
}

/**
 * Make `base` unique within `existingSlugs`.
 *
 * Strategy:
 *   1. If `base` itself isn't taken, use it. This is the common case.
 *   2. On collision, prepend the project's unique id (`<id>-<base>`). The id
 *      makes the slug unique without coordination. `base` is truncated if
 *      needed to keep the result ≤ MAX_SLUG_LEN.
 *   3. Astronomically rare fallback: if even the id-prefixed form happens to
 *      collide (only possible if some other project already owns a slug that
 *      string-matches `<id>-<base>`), append a 5-char random suffix.
 *
 * `uniqueId` should be the project's id (UUID). It's the caller's
 * responsibility to pass a stable, globally-unique string.
 *
 * `existingSlugs` should include ALL slugs in scope (every project's slug in
 * the cluster) — uniqueness is cluster-global because slugs share one DNS
 * namespace.
 */
export function uniqueSlug(
  base: string,
  existingSlugs: Iterable<string>,
  uniqueId: string
): string {
  const taken = new Set(existingSlugs);

  // First try the slug as-is. This is the common case (vast majority of names
  // are unique enough that no prefix is needed).
  if (!taken.has(base)) return base;

  // Collision: prepend the unique id. Truncate `base` if needed so the
  // combined form fits within the DNS label limit.
  const prefix = `${uniqueId}-`;
  if (prefix.length >= MAX_SLUG_LEN) {
    // Pathological: the id alone is at or past the DNS limit. Truncate it to
    // a legal length. Shouldn't happen with UUIDs (36 chars); this branch
    // exists for defensive correctness with arbitrary caller-supplied ids.
    return prefix.slice(0, MAX_SLUG_LEN).replace(/-+$/g, '');
  }
  const maxBaseLen = MAX_SLUG_LEN - prefix.length;
  const candidate = `${prefix}${base.slice(0, maxBaseLen)}`;

  // Astronomically rare: the id-prefixed slug itself collides with an
  // existing slug (e.g. another project's slug happened to string-match this
  // exact `<id>-<base>`). Append a random suffix so creation never fails.
  if (taken.has(candidate)) {
    const rand = Math.random().toString(36).slice(2, 7); // 5 lowercase alnum
    const maxRandLen = MAX_SLUG_LEN - candidate.length;
    if (maxRandLen <= 0) {
      // No room for a random suffix; truncate the candidate.
      return candidate.slice(0, MAX_SLUG_LEN - 6) + `-${Math.random().toString(36).slice(2, 7)}`;
    }
    return `${candidate}-${rand}`.slice(0, MAX_SLUG_LEN);
  }

  return candidate;
}

// ─── Per-deployment host segment ──────────────────────────────────────────
//
// Deployment URLs use `<host-segment>.<APPS_BASE_DOMAIN>` where the host
// segment is `<short-sha>-<project-slug>-<username>`. Each per-deploy URL is
// ephemeral (dies with the deployment); the project's STABLE url
// (`<slug>.<base>`) is separate and routes to whichever deploy is current.
//
// All three components squeeze into one DNS label (≤63 chars), so we budget:
//   sha:       8 chars (fixed — git-style short sha)
//   username:  ≤16 chars (capped; long usernames truncated)
//   slug:      gets the remainder (at least 1 char)
// The sha is the unique identifier, so it never gets truncated. Slug + user
// are decorative — trimmed as needed to fit.

const USER_SEGMENT_MAX = 16;

/**
 * Derive a short, DNS-safe identifier from a deployment's source sha.
 *
 * - Real git sha (40-char hex or shorter): first 8 chars, lowercased.
 * - Synthetic zip sha (`zip-<timestamp>`): hashed to 8 chars (the raw form
 *   contains colons/mixed case which DNS rejects).
 * - Anything else: hashed to 8 chars. Stable for the same input.
 */
export function shortSha(sha: string): string {
  // Real git SHA — first 8 hex chars. Matches `git rev-parse --short`.
  if (/^[0-9a-f]+$/i.test(sha) && sha.length >= SHORT_SHA_LEN) {
    return sha.slice(0, SHORT_SHA_LEN).toLowerCase();
  }
  // Unknown / synthetic — hash to 8 chars via a small deterministic hash.
  // The result is prefixed with a non-numeric char to keep it DNS-label-safe
  // (DNS labels can start with a digit, but `0`-prefixed hashes look ugly
  // next to real git SHAs which never start with a digit unless they do).
  let h = 0;
  for (let i = 0; i < sha.length; i++) {
    h = ((h << 5) - h + sha.charCodeAt(i)) | 0;
  }
  const hash = Math.abs(h).toString(36).padStart(6, '0');
  return hash.slice(0, SHORT_SHA_LEN).padEnd(SHORT_SHA_LEN, '0');
}

/**
 * Build the per-deployment host segment `<short-sha>-<slug>-<username>`.
 *
 * Truncates slug + username to keep the result within the 63-char DNS label
 * limit. The sha is always 8 chars (it's the unique key — never trim it).
 *
 * Falls back to `'deploy'` when username is missing (e.g. legacy deploys
 * created before this field shipped, or webhook-triggered PR previews
 * where we don't know the PR author's username).
 *
 * Returns the bare label (no domain). Caller appends `.${APPS_BASE_DOMAIN}`.
 */
export function deploymentHostSegment(input: {
  sha: string;
  slug: string;
  username?: string;
}): string {
  const shaSeg = shortSha(input.sha);
  const userRaw = input.username && input.username.length > 0
    ? input.username
    : 'deploy';
  const userSeg = slugify(userRaw).slice(0, USER_SEGMENT_MAX) || 'deploy';
  // Reserve sha (8) + hyphen (1) + user (≤16) + hyphen (1) = ≤26 chars.
  // Slug gets the rest, with a minimum of 1 char so we always emit three
  // segments. The arithmetic can't go negative (8+1+16+1+1 = 27 ≤ 63).
  const fixed = SHORT_SHA_LEN + 1 + userSeg.length + 1;
  const slugBudget = Math.max(1, MAX_SLUG_LEN - fixed);
  const slugSeg = slugify(input.slug).slice(0, slugBudget) || 'project';
  return `${shaSeg}-${slugSeg}-${userSeg}`;
}

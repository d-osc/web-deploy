/**
 * Engine VERSION detection from project metadata. Companion to detect-engine
 * — that module picks the engine FAMILY (node vs python vs go), this one
 * picks a VERSION given the family.
 *
 * Used by:
 *   • zip-uploads route — after extracting package.json, suggest a version
 *     so the dashboard's version dropdown pre-fills correctly.
 *   • git-scan (inspectGitRepo) — same role, different source (shallow clone
 *     walk returns the parsed package.json).
 *   • dashboard's client-side zip-inspect.ts — mirrors this logic for
 *     instant pre-fill before the upload request fires.
 *
 * Coverage in v1: node only. Reads `engines.node` from package.json (a
 * semver constraint like `">=22"` or `"^22.x"`) and pulls the leading digit.
 * Non-JS engines return null — their version-detection signals
 * (`requires-python` in pyproject.toml, `go` directive in go.mod, etc.)
 * are out of scope for v1 and users override via the version dropdown.
 *
 * Returns null when:
 *   • engine is anything other than 'node'
 *   • packageJson is null/missing
 *   • `engines.node` is absent or unparseable
 *   • parsed major isn't in ENGINE_VERSIONS.node (e.g. constraint says
 *     ">=18" but we only ship 20/22/24 — caller falls back to default)
 */
import { ENGINE_VERSIONS, type Engine } from '@web-deploy/shared-types';

export function detectEngineVersion(
  engine: Engine,
  packageJson: Record<string, unknown> | null
): string | null {
  // v1: only node detection is implemented. Other engines fall through to
  // the default version (DEFAULT_ENGINE_VERSION[engine]) in the caller.
  if (engine !== 'node' || !packageJson) return null;

  const engines = packageJson['engines'];
  if (!engines || typeof engines !== 'object') return null;

  const nodeConstraint = (engines as Record<string, unknown>)['node'];
  if (typeof nodeConstraint !== 'string') return null;

  // Pull the first digit run from constraints like ">=22.0.0", "^22",
  // "22.x", ">=20 <24", ">=18.0.0 <20". The npm ecosystem uses semver
  // ranges; the leading integer is the user's intent for the major.
  // We don't fully parse semver because the curated list is small — first
  // integer match + membership check is sufficient and avoids a semver dep.
  const match = nodeConstraint.match(/\d+/);
  if (!match) return null;

  const major = match[0];
  // Validate against the curated allowlist. A constraint like ">=18" parses
  // to '18' which isn't in our list (we ship 20/22/24) — return null so
  // the caller falls back to the default rather than deploying on an
  // unsupported version.
  return ENGINE_VERSIONS.node.includes(major) ? major : null;
}

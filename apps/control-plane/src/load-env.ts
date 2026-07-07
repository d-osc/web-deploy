import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Minimal .env loader. Imported as the FIRST import in server.ts so that
 * config.ts (which reads process.env at module-load time) sees the values.
 *
 * We don't use the `dotenv` npm package — ~30 lines for zero new deps is
 * a good trade. Elit ships its own `loadEnv` but that only feeds the build
 * pipeline; it never mutates process.env, so the running server doesn't see
 * .env values without this shim.
 *
 * LIMITATION: this runs INSIDE the Node process, so any var that Node reads
 * only at startup is ALREADY too late by the time we mutate process.env.
 * Concretely: NODE_EXTRA_CA_CERTS and NODE_OPTIONS cannot be set via .env —
 * they must exist in the parent shell's env before `node` is spawned. That
 * is why `npm run dev` runs scripts/dev.mjs, which loads .env into the
 * spawn env before spawning `elit dev`. Don't try to fix this by adding
 * NODE_* handling here — it cannot work. Use scripts/dev.mjs for any
 * startup-time var.
 *
 * Precedence (highest first):
 *   1. Existing process.env values (shell exports always win)
 *   2. .env.local (per-developer overrides, gitignored)
 *   3. .env (committed defaults for local dev)
 *
 * Format:
 *   KEY=VALUE              # bare value
 *   KEY="value with space" # double-quoted
 *   KEY='value'            # single-quoted
 *   # comment              # ignored
 *   (blank line)           # ignored
 *
 * Lines that don't match `^[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.*)$` are skipped
 * silently — same as dotenv's behavior. We never overwrite vars that are
 * already in process.env (shell-set values take precedence).
 */
function loadEnvFile(filePath: string): void {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf-8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || !match[1]) continue;
    const key = match[1];
    const rawValue = match[2] ?? '';
    if (key in process.env) continue; // shell-exported value wins
    process.env[key] = stripQuotes(rawValue.trim());
  }
}

function stripQuotes(s: string): string {
  if (
    s.length >= 2 &&
    ((s[0] === '"' && s[s.length - 1] === '"') ||
      (s[0] === "'" && s[s.length - 1] === "'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

// Load lowest-precedence first; .env.local overrides .env.
loadEnvFile(resolve(process.cwd(), '.env'));
loadEnvFile(resolve(process.cwd(), '.env.local'));

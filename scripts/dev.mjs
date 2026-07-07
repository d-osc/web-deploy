#!/usr/bin/env node
/**
 * Dev server launcher — wraps `elit dev` with two conveniences that MUST
 * happen before / alongside the server:
 *
 *   1. Loads `.env` + `.env.local` into the spawn env, so values like
 *      HARBOR_API_URL / OAUTH_* reach the server even if the developer's
 *      shell doesn't have them exported. (Mirrors what load-env.ts does
 *      inside the running server — but here it's in the parent shell, so
 *      Node-level vars like NODE_OPTIONS also work.)
 *
 *   2. Spawns `kubectl port-forward -n harbor svc/harbor-core 8090:80` so
 *      host dev can reach Harbor over plain HTTP at http://localhost:8090.
 *      No TLS = no mkcert/system-trust/CF-tunnel setup needed for image
 *      delete calls. Killed automatically when elit dev exits.
 *
 *      Skip with SKIP_HARBOR_PORT_FORWARD=1 (e.g. when HARBOR_API_URL
 *      points at the CF tunnel URL or in-cluster pod). Override the port
 *      with HARBOR_HTTP_PORT=<n>.
 *
 * Usage (matches `npm run dev`):
 *   node scripts/dev.mjs           # forwards all args to elit dev
 *   node scripts/dev.mjs --port 5000
 *
 * Existing process.env values always win — both for shell exports and for
 * values set here. This matches load-env.ts precedence.
 */
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Parse a .env file into process.env. Existing process.env wins (shell-set
 * values override file-set). Same shape as load-env.ts — duplicated here
 * because load-env.ts runs inside the server, which is too late for vars
 * Node reads at startup (NODE_OPTIONS, NODE_EXTRA_CA_CERTS, etc.).
 */
function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf-8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || !match[1]) continue;
    const key = match[1];
    if (key in process.env) continue; // shell-exported value wins
    let value = (match[2] ?? '').trim();
    if (
      value.length >= 2 &&
      ((value[0] === '"' && value[value.length - 1] === '"') ||
        (value[0] === "'" && value[value.length - 1] === "'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

// Load lowest-precedence first; .env.local overrides .env.
loadEnvFile(resolve(process.cwd(), '.env'));
loadEnvFile(resolve(process.cwd(), '.env.local'));

// Spawn elit dev inheriting our env. shell:true on Windows because npm puts
// elit.bat / elit.cmd on PATH (no shebang support); on Unix, shell:false is
// fine and avoids the extra layer.
const isWindows = process.platform === 'win32';
const child = spawn('elit', ['dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
  shell: isWindows,
});

child.on('error', (err) => {
  console.error('[scripts/dev.mjs] failed to spawn elit dev:', err.message);
  console.error('  Is `elit` installed? Run `npm install` if not.');
  process.exit(1);
});

// ─── Optional: kubectl port-forward for Harbor HTTP ───────────────────────
// Reach Harbor at http://localhost:<port> from host dev. No TLS = no mkcert
// trust / CF tunnel needed for image-delete calls.
//
// Skip when:
//   - SKIP_HARBOR_PORT_FORWARD=1 (operator opt-out)
//   - HARBOR_API_URL doesn't reference localhost (already going via CF tunnel
//     or in-cluster URL — port-forward would just sit idle. We detect by
//     checking the .env-loaded value; if you set HARBOR_API_URL in your
//     shell, that wins and is checked instead.)
const harborUrl = process.env.HARBOR_API_URL ?? '';
const wantsPortForward =
  process.env.SKIP_HARBOR_PORT_FORWARD !== '1' &&
  /localhost|127\.0\.0\.1/.test(harborUrl);

let pf = null;
if (wantsPortForward) {
  const pfPort = Number(process.env.HARBOR_HTTP_PORT ?? 8090);
  // kubectl on Windows lives in PATH; on Unix too. shell:false is safe.
  pf = spawn(
    'kubectl',
    ['port-forward', '-n', 'harbor', 'svc/harbor-core', `${pfPort}:80`],
    { stdio: ['ignore', 'pipe', 'pipe'], shell: isWindows }
  );
  pf.stdout?.on('data', (d) => process.stdout.write(`[port-forward] ${d}`));
  pf.stderr?.on('data', (d) => process.stderr.write(`[port-forward] ${d}`));
  pf.on('error', (err) => {
    console.error(`[scripts/dev.mjs] kubectl port-forward failed to spawn:`, err.message);
    console.error('  Is kubectl installed and on PATH? Or set SKIP_HARBOR_PORT_FORWARD=1.');
  });
  pf.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[scripts/dev.mjs] kubectl port-forward exited with code ${code}`);
      console.error('  Harbor HTTP at http://localhost:' + pfPort + ' may not be reachable.');
    }
  });
  console.log(
    `[scripts/dev.mjs] kubectl port-forward: harbor-core → http://localhost:${pfPort}`
  );

  // Make sure port-forward dies when elit dev exits (any exit path).
  const killPf = () => {
    if (pf && !pf.killed) {
      try { pf.kill(); } catch { /* already gone */ }
    }
  };
  child.on('exit', killPf);
  process.on('exit', killPf);
  process.on('SIGINT', () => { killPf(); process.exit(130); });
  process.on('SIGTERM', () => { killPf(); process.exit(143); });
} else {
  console.log(
    `[scripts/dev.mjs] HARBOR_API_URL=${harborUrl || '(unset)'} — skipping port-forward`
  );
}

child.on('exit', (code, signal) => {
  if (pf && !pf.killed) {
    try { pf.kill(); } catch { /* already gone */ }
  }
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});

console.log('[scripts/dev.mjs] loaded .env, spawning elit dev');

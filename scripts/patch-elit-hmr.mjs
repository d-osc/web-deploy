// Gate elit's HMR client-script injection behind an env var.
//
// Problem: elit's dev server injects an inline HMR `<script>` that hard-codes the
// WebSocket URL as `wss://<hostname>:<dev-port>/__elit_ws` (see @elitjs/server
// `createHMRScript`). The control-plane container runs `elit dev` on port 4000
// (the only way to serve API + dashboard from one process today), but publicly
// it sits behind Cloudflare on 443. So browsers load the dashboard over HTTPS
// and the HMR client then dials `wss://web-deploy.ndkit.com:4000/__elit_ws`,
// which Cloudflare never proxies → a failed WS + console error storm on every
// page load. HMR is meaningless in the deployed container anyway (source files
// don't change at runtime).
//
// Fix: wrap `createHMRScript` so it returns "" when WEB_DEPLOY_DISABLE_HMR is
// set. Set that var only in the control-plane env (container), so local
// `npm run dev` keeps HMR.
//
// Files patched (@elitjs/server ships ESM + CJS bundles, both loaded depending
// on import path):
//   node_modules/@elitjs/server/dist/index.mjs
//   node_modules/@elitjs/server/dist/index.cjs
//
// Idempotent — safe to run multiple times. Run via `npm install` (postinstall)
// so patches survive reinstalls.
//
// TODO: remove once elit either ships a no-HMR flag, derives the WS URL from
// location.host, or offers a real production server-bundle command.
import { readFileSync, writeFileSync } from 'node:fs';

const ANCHOR = 'var createHMRScript = (port) => ';
const REPLACEMENT =
  'var createHMRScript = (port) => process.env.WEB_DEPLOY_DISABLE_HMR ? "" : _hmrRaw(port); var _hmrRaw = (port) => ';

const files = [
  'node_modules/@elitjs/server/dist/index.mjs',
  'node_modules/@elitjs/server/dist/index.cjs',
];

let patched = 0;
let skipped = 0;
let missing = 0;

for (const f of files) {
  let src;
  try {
    src = readFileSync(f, 'utf8');
  } catch {
    missing++;
    continue;
  }
  // Already patched on a previous run.
  if (src.includes('_hmrRaw')) {
    skipped++;
    continue;
  }
  if (!src.includes(ANCHOR)) {
    skipped++;
    continue;
  }
  writeFileSync(f, src.replace(ANCHOR, REPLACEMENT));
  patched++;
  console.log(`patched (hmr-gate): ${f}`);
}

console.log(
  `done (hmr-gate) — patched: ${patched}, skipped (already patched or no match): ${skipped}, missing: ${missing}`
);

// Patches the broken onLoad filter regex in elit's CLI bundle.
//
// Upstream elit has `filter: /server|config|cli/` which matches "client.ts"
// (the substring "cli") and replaces the file with an empty export — breaks
// the dashboard build. Fix: scope the regex to basename-only matches.
//
// Files patched (the buggy onLoad lives wherever elit ships its build plugin):
//   elit <4.0.3  → node_modules/elit/dist/{cli,build}.{cjs,mjs,js}  (6 files)
//   elit >=4.0.3 → node_modules/@elitjs/build/dist/index.{cjs,mjs}  (2 files;
//                  the CLI folded into @elitjs/cli, the build plugin into
//                  @elitjs/build). Both layouts are listed so the patch works
//                  across the version bump either way.
//
// Idempotent — safe to run multiple times. Run via `npm install` (postinstall)
// so patches survive reinstalls.
//
// TODO: remove this script once upstream elit fixes the regex.
import { readFileSync, writeFileSync } from 'node:fs';

const OLD = 'filter: /server|config|cli/';
const NEW = 'filter: /(?:^|\\/)(?:server|config|cli)\\.[mc]?[tj]s$/';

const files = [
  // elit <4.0.3 layout:
  'node_modules/elit/dist/cli.cjs',
  'node_modules/elit/dist/cli.mjs',
  'node_modules/elit/dist/cli.js',
  'node_modules/elit/dist/build.cjs',
  'node_modules/elit/dist/build.mjs',
  'node_modules/elit/dist/build.js',
  // elit >=4.0.3 layout:
  'node_modules/@elitjs/build/dist/index.cjs',
  'node_modules/@elitjs/build/dist/index.mjs',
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
  if (src.includes(NEW)) {
    skipped++;
    continue;
  }
  if (!src.includes(OLD)) {
    skipped++;
    continue;
  }
  writeFileSync(f, src.replace(OLD, NEW));
  patched++;
  console.log(`patched: ${f}`);
}

console.log(
  `done — patched: ${patched}, skipped (already patched or no match): ${skipped}, missing: ${missing}`
);

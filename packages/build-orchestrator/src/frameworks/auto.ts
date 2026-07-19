import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeWrapperLines } from './start-wrapper.ts';

/**
 * Universal engine-based Dockerfile. Used when no specific framework is set
 * on the project — every project is treated as a runtime app whose build +
 * start commands are auto-detected from package.json (node/bun) or
 * deno.json (deno) by the package manager at build/run time.
 *
 * Why this exists: the framework registry (static/vite/elit/next) was too
 * prescriptive — users want to deploy any JS/TS framework, not just the four
 * we hand-coded Dockerfiles for. With engine as the primary axis, the
 * Dockerfile only needs to know which package manager to invoke:
 *
 *   node — npm ci (with npm install fallback), `npm run build --if-present`
 *          (so projects without a build step don't fail), `npm start`.
 *   bun  — oven/bun:1-alpine. Lockfile is optional: --frozen-lockfile when
 *          bun.lockb/lock exists, otherwise plain `bun install` (which would
 *          create one). Build runs only if package.json declares scripts.build
 *          (grep check; bun has no --if-present equivalent). Start via
 *          `bun run start` (resolves scripts.start from package.json).
 *   deno — denoland/deno. No install step (Deno resolves npm: specifiers on
 *          demand at task run). Skips a separate build task; `deno task start`
 *          is the only entrypoint — projects that need a build step should
 *          chain it inside their start task (or add a deno.json `preinstall`
 *          equivalent).
 *
 * All three expose port 4000 and install a port-forwarding wrapper script at
 * /usr/local/bin/start-wrapper.sh so the deploy orchestrator's containerPort
 * lookup stays uniform across engines. The wrapper starts the user's start
 * command, watches /proc/net/tcp for whichever port the app actually binds
 * to (apps don't consistently honor PORT env — e.g. `elit preview` defaults
 * to 4173 unless passed `--port`, Vite preview to 4173, React-scripts to
 * 3000, etc.), and socat-forwards 4000 → detected port. Apps that DO
 * respect PORT=4000 (Express, Fastify, Next prod) cost one extra trivial
 * TCP relay; apps that don't (elit/vite/anything hard-coded) just work.
 */

export function autoDockerfile(
  engine: Engine = 'node',
  /**
   * Engine version (e.g. '22' for node, '1' for bun, 'latest' for deno).
   * Defaults to `DEFAULT_ENGINE_VERSION[engine]`. Substituted into the
   * FROM line's image tag — caller is responsible for validating against
   * `ENGINE_VERSIONS[engine]` (server does this in routes/projects.ts).
   */
  version?: string,
  opts: {
    customScripts?: Record<string, string>;
    buildScript?: string;
    /**
     * Script name run AFTER the default install (npm ci / bun install).
     * Undefined/empty = no extra step. deno ignores this — deno tasks live
     * in deno.json and there's no native install step to chain after.
     */
    installScript?: string;
    startScript?: string;
  } = {}
): string {
  // We base64-encode the override JSON so script values containing quotes
  // or shell metacharacters survive the Dockerfile → shell → echo pipeline
  // untouched. Decoded inside the RUN step. Empty when no override was set
  // (in which case scriptPatchLines emits nothing — keeps projects that
  // pre-date this feature byte-identical to before).
  const scriptsOverrideB64 =
    opts.customScripts !== undefined
      ? Buffer.from(JSON.stringify(opts.customScripts)).toString('base64')
      : '';

  // Build step: ARG controls which script runs. Default 'build' (matches
  // old behavior with `npm run build --if-present`). Empty string short-
  // circuits the grep so the RUN is a no-op (lets users skip build).
  const buildScriptArg = opts.buildScript !== undefined ? opts.buildScript : 'build';

  // Install step: empty = no extra setup beyond engine default (npm ci /
  // bun install). When set, `npm run <installScript>` runs AFTER the
  // default install. Same grep-and-skip pattern as buildRunLine.
  const installScriptArg = opts.installScript ?? '';

  // Start step: ferried via ENV so CMD's sh -c can expand it at runtime.
  // Default 'start' (matches old behavior).
  const startScriptArg = opts.startScript ?? 'start';

  /**
   * Lines that patch package.json's `scripts` field when an override is set.
   * Emitted only when scriptsOverrideB64 is non-empty (caller passed a
   * customScripts map). Skipped for deno because deno tasks live in
   * deno.json, not package.json.
   */
  function scriptPatchLines(): string {
    if (!scriptsOverrideB64) return '';
    // Use node (available in node/bun base images) to JSON-merge. printf
    // writes the JS source to /tmp/patch-scripts.js single-quoted, no shell
    // interpolation. The script replaces p.scripts wholesale (customScripts
    // is the full final object per the API contract).
    return [
      `ARG SCRIPTS_OVERRIDE_B64='${scriptsOverrideB64}'`,
      `RUN if [ -n "$SCRIPTS_OVERRIDE_B64" ]; then \\`,
      `      echo "$SCRIPTS_OVERRIDE_B64" | base64 -d > /tmp/scripts-override.json && \\`,
      `      printf '%s' 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8"));const o=JSON.parse(fs.readFileSync("/tmp/scripts-override.json","utf8"));p.scripts=o;fs.writeFileSync("package.json",JSON.stringify(p,null,2));' > /tmp/patch-scripts.js && \\`,
      `      node /tmp/patch-scripts.js && \\`,
      `      rm /tmp/patch-scripts.js /tmp/scripts-override.json; \\`,
      `    fi`,
    ].join('\n');
  }

  /**
   * Build RUN line. Uses BUILD_SCRIPT ARG (default 'build'). When empty,
   * the whole step is skipped. When set to a name not in package.json's
   * scripts (after override), the grep fails and the run is skipped — same
   * semantics as the old `--if-present` flag.
   */
  function buildRunLine(scriptRunner: 'npm' | 'bun'): string {
    return [
      `ARG BUILD_SCRIPT='${buildScriptArg}'`,
      `RUN if [ -n "$BUILD_SCRIPT" ] && grep -q "\\"$BUILD_SCRIPT\\"" package.json 2>/dev/null; then ${scriptRunner} run "$BUILD_SCRIPT"; fi`,
    ].join('\n');
  }

  /**
   * Install RUN line. Runs `npm run <INSTALL_SCRIPT>` if INSTALL_SCRIPT is
   * non-empty AND present in package.json. Empty default = no extra step
   * (the engine's native install runs unconditionally earlier in the
   * Dockerfile). Position: AFTER scriptPatchLines (so the script exists
   * in package.json) and BEFORE buildRunLine (so build can rely on
   * whatever the install script set up — generated code, fetched
   * binaries, etc).
   *
   * For deno we don't emit this — deno has no native install step and
   * users who need pre-build setup should chain it in their deno task.
   */
  function installRunLine(scriptRunner: 'npm' | 'bun'): string {
    return [
      `ARG INSTALL_SCRIPT='${installScriptArg}'`,
      `RUN if [ -n "$INSTALL_SCRIPT" ] && grep -q "\\"$INSTALL_SCRIPT\\"" package.json 2>/dev/null; then ${scriptRunner} run "$INSTALL_SCRIPT"; fi`,
    ].join('\n');
  }

  /**
   * CMD + ENV lines for the start step. The START_SCRIPT ARG is ferried
   * into runtime env via ENV so the wrapper's `sh -c '${scriptRunner} run ${START_SCRIPT}'`
   * can expand it when the container starts. Default 'start' for back-compat.
   */
  function startCmdLines(scriptRunner: 'npm' | 'bun'): string {
    return [
      `ARG START_SCRIPT='${startScriptArg}'`,
      `ENV START_SCRIPT=\${START_SCRIPT}`,
      `EXPOSE 4000`,
      `CMD ["/usr/local/bin/start-wrapper.sh", "sh", "-c", "${scriptRunner} run \${START_SCRIPT:-start}"]`,
    ].join('\n');
  }

  if (engine === 'bun') {
    const v = version ?? DEFAULT_ENGINE_VERSION.bun;
    return `FROM ${engineImage('bun', v)}
WORKDIR /app
COPY package*.json bun.lock* ./
RUN if [ -f bun.lockb ] || [ -f bun.lock ]; then \\
      bun install --frozen-lockfile; \\
    else \\
      bun install; \\
    fi
COPY . .
${scriptPatchLines()}
${installRunLine('bun')}
${buildRunLine('bun')}
${writeWrapperLines()}
ENV NODE_ENV=production
ENV PORT=4000
${startCmdLines('bun')}
`;
  }
  if (engine === 'deno') {
    // 'latest' is a valid curated entry — passes through verbatim.
    const v = version ?? DEFAULT_ENGINE_VERSION.deno;
    // Deno tasks live in deno.json (not package.json), so script overrides
    // don't apply — v1 of this feature is package.json-only. The wrapper
    // still works; the user's `deno task start` is what runs.
    return `FROM ${engineImage('deno', v)}
WORKDIR /app
COPY . .
${writeWrapperLines()}
ENV PORT=4000
EXPOSE 4000
CMD ["/usr/local/bin/start-wrapper.sh", "deno", "task", "start"]
`;
  }
  // Default: node.
  const v = version ?? DEFAULT_ENGINE_VERSION.node;
  return `FROM ${engineImage('node', v)}
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
${scriptPatchLines()}
${installRunLine('npm')}
${buildRunLine('npm')}
${writeWrapperLines()}
ENV NODE_ENV=production
ENV PORT=4000
${startCmdLines('npm')}
`;
}

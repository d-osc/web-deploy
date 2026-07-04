import type { Engine } from '@web-deploy/shared-types';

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

/**
 * Port-forwarding wrapper script. POSIX-sh compatible so it runs unchanged
 * on alpine (busybox ash) and debian (dash). Logic:
 *
 *   1. Start the user's app in the background (argv passed through).
 *   2. Poll /proc/net/tcp every 1s up to 60s for a LISTEN socket on a port
 *      other than 4000. The first such port is assumed to be the app's
 *      (single-container pod has no other listeners).
 *   3. If no port appears in 60s, exit non-zero — kubelet will restart the
 *      pod and the user will see CrashLoopBackOff in `kubectl get pods`,
 *      pointing at the actual problem (their app didn't bind a port).
 *   4. If the detected port IS 4000, just wait for the app — no forwarding
 *      needed.
 *   5. Otherwise, socat TCP-LISTEN:4000,fork,reuseaddr TCP:127.0.0.1:<port>
 *      and wait for either process to exit. When the app dies, kill socat
 *      and propagate the exit code so kubelet sees the real failure.
 *
 * /proc/net/tcp hex parsing: each listening row's local_address is
 * "HexIP:HexPort" (little-endian IP, big-endian port). We only need the
 * port, which is a 4-hex-digit number in practice (ports > 65535 don't
 * exist). printf '%d' 0x$hex converts to decimal; busybox ash supports
 * this via the `printf` builtin.
 */
const START_WRAPPER_SCRIPT = `#!/bin/sh
set -e

# Pass through CMD args as the command to run (e.g. "npm start").
"$@" &
APP_PID=$!

# Scan /proc/net/tcp (IPv4) AND /proc/net/tcp6 (IPv6) for LISTEN sockets.
# Both are required because Node's "localhost" default resolves to ::1 first,
# so the listener often lands in tcp6 only — scanning just tcp misses it.
# Sets PORT (decimal) and DEST (127.0.0.1 or [::1]) on hit. Returns 0 on hit,
# 1 on miss. The destination address matches the address family so socat can
# reach the listener (TCP:127.0.0.1 cannot connect to ::1 and vice versa).
scan_listeners() {
  while read sl local_addr rem st rest; do
    [ "$st" = "0A" ] || continue
    hex_port="\${local_addr##*:}"
    dec=\$(printf '%d' "0x\$hex_port" 2>/dev/null) || continue
    [ "\$dec" = "4000" ] && continue
    PORT="\$dec"
    DEST="\$2"
    return 0
  done < "\$1" 2>/dev/null
  return 1
}

PORT=""
DEST=""
i=0
while [ "\$i" -lt 60 ]; do
  if scan_listeners /proc/net/tcp 127.0.0.1 || scan_listeners /proc/net/tcp6 '[::1]'; then
    break
  fi
  i=\$((i + 1))
  sleep 1
done

if [ -z "\$PORT" ]; then
  echo "[start-wrapper] no listening port detected after 60s — exiting"
  exit 1
fi

if [ "\$PORT" = "4000" ]; then
  echo "[start-wrapper] app already on 4000, no forwarding needed"
  wait \$APP_PID
  exit \$?
fi

# socat TCP-LISTEN listens on all IPv4 interfaces by default — k8s probes
# hit the pod's IPv4 address, so we keep the listener IPv4 regardless of
# where the app lives. The DEST handles the address-family hop to the app.
echo "[start-wrapper] forwarding 4000 -> \$DEST:\$PORT"
socat TCP4-LISTEN:4000,fork,reuseaddr TCP:\$DEST:\$PORT &
SOCAT_PID=\$!

wait \$APP_PID 2>/dev/null
EXIT=\$?
kill \$SOCAT_PID 2>/dev/null || true
exit \$EXIT
`;

/**
 * Base64-encoded wrapper script. We embed it in the Dockerfile as a single
 * `echo <b64> | base64 -d >` RUN line so we don't have to escape $, \\n, "
 * across three different Dockerfile string contexts (TS template, Docker
 * shell, ash runtime). base64 is installed on every base image we use
 * (alpine busybox, debian coreutils).
 */
const START_WRAPPER_B64 = Buffer.from(START_WRAPPER_SCRIPT).toString('base64');

/** Dockerfile lines that install socat + drop the wrapper script in place. */
function installWrapperLines(engine: Engine): string {
  const install =
    engine === 'deno'
      ? `apt-get update && apt-get install -y --no-install-recommends socat && rm -rf /var/lib/apt/lists/*`
      : `apk add --no-cache socat`;
  return [
    `RUN ${install}`,
    `RUN echo '${START_WRAPPER_B64}' | base64 -d > /usr/local/bin/start-wrapper.sh && chmod +x /usr/local/bin/start-wrapper.sh`,
  ].join('\n');
}

export function autoDockerfile(
  engine: Engine = 'node',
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
    return `FROM oven/bun:1-alpine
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
${installWrapperLines('bun')}
ENV NODE_ENV=production
ENV PORT=4000
${startCmdLines('bun')}
`;
  }
  if (engine === 'deno') {
    // Deno tasks live in deno.json (not package.json), so script overrides
    // don't apply — v1 of this feature is package.json-only. The wrapper
    // still works; the user's `deno task start` is what runs.
    return `FROM denoland/deno:latest
WORKDIR /app
COPY . .
${installWrapperLines('deno')}
ENV PORT=4000
EXPOSE 4000
CMD ["/usr/local/bin/start-wrapper.sh", "deno", "task", "start"]
`;
  }
  // Default: node.
  return `FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
${scriptPatchLines()}
${installRunLine('npm')}
${buildRunLine('npm')}
${installWrapperLines('node')}
ENV NODE_ENV=production
ENV PORT=4000
${startCmdLines('npm')}
`;
}

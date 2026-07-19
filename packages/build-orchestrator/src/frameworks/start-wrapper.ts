/**
 * Shared helpers for the `auto` (JS) + per-language Dockerfile factories.
 *
 * Two scripts are emitted (base64-encoded into a single RUN line each so we
 * avoid $/\n/" escaping across TS template, Docker shell, and ash runtime):
 *
 *   1. start-wrapper.sh — port-detection + socat-forwarding wrapper.
 *      Inherited from the original `auto` framework Dockerfile. Runs the
 *      user's command in the background, scans /proc/net/tcp{,6} for the
 *      first LISTEN port ≠ 4000, and socat-forwards 4000 → detected port.
 *      Required because every language's apps bind their own preferred port
 *      (Python 8000, Go 8080, Rails 3000, Phoenix 4000, Spring 8080, …)
 *      but the deploy orchestrator probes container port 4000 uniformly.
 *
 *   2. entrypoint.sh — Procfile-aware command resolver. If /app/Procfile
 *      contains a `web:` line, runs that command via start-wrapper.sh;
 *      otherwise falls through to the language's default argv. Lets users
 *      override the start command without editing the dashboard (Heroku-
 *      compatible Procfile format).
 *
 * Together the composition is:
 *
 *   CMD ["/usr/local/bin/entrypoint.sh", "<language default argv...>"]
 *      → entrypoint.sh resolves Procfile.web or uses argv
 *      → exec start-wrapper.sh <resolved command>
 *      → start-wrapper.sh backgrounds command, detects port, forwards 4000
 *
 * JS apps install only start-wrapper.sh (package.json scripts are the
 * Procfile equivalent — no need for an extra resolver layer). Non-JS apps
 * install both.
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
export const START_WRAPPER_SCRIPT = `#!/bin/sh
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

/** Base64 of the wrapper script — embedded in Dockerfile as `echo <b64> | base64 -d`. */
export const START_WRAPPER_B64 = Buffer.from(START_WRAPPER_SCRIPT).toString('base64');

/**
 * Drop the wrapper script into an image that already contains socat. Tier-1
 * engine images install socat once, so every tier-2 source image only needs
 * this cheap script layer.
 */
export function writeWrapperLines(): string {
  return `RUN echo '${START_WRAPPER_B64}' | base64 -d > /usr/local/bin/start-wrapper.sh && chmod +x /usr/local/bin/start-wrapper.sh`;
}

/**
 * Procfile-aware command resolver. Looks for /app/Procfile's `web:` line
 * (Heroku-compatible format). If present, runs that command via the port-
 * detection wrapper. Otherwise exec's argv via the wrapper directly.
 *
 * Why this is a separate script instead of inlined in CMD: a Dockerfile CMD
 * is a single shell invocation. Encoding "if Procfile then … else …" inside
 * `sh -c` works but is unreadable and easy to break with quoting. A
 * dedicated script is debuggable (`docker run --rm <img> cat /usr/local/bin/entrypoint.sh`)
 * and survives Dockerfile edits intact.
 */
export const ENTRYPOINT_SCRIPT = `#!/bin/sh
set -e

if [ -f /app/Procfile ]; then
  WEB_CMD=\$(grep '^web:' /app/Procfile | head -n1 | sed 's/^web:[[:space:]]*//')
fi

if [ -n "\$WEB_CMD" ]; then
  echo "[entrypoint] Procfile web: \$WEB_CMD"
  exec /usr/local/bin/start-wrapper.sh sh -c "\$WEB_CMD"
fi

exec /usr/local/bin/start-wrapper.sh "\$@"
`;

export const ENTRYPOINT_B64 = Buffer.from(ENTRYPOINT_SCRIPT).toString('base64');

/** Write both runtime scripts into an engine image that already has socat. */
export function writeEntrypointLines(): string {
  return [
    writeWrapperLines(),
    `RUN echo '${ENTRYPOINT_B64}' | base64 -d > /usr/local/bin/entrypoint.sh && chmod +x /usr/local/bin/entrypoint.sh`,
  ].join('\n');
}

/**
 * Dockerfile lines that install socat + drop start-wrapper.sh in place.
 * Used by every Dockerfile (JS + non-JS).
 *
 * apkOrApt: 'apk' for alpine-based images (busybox), 'apt' for debian-derived.
 * The right choice is whatever the base image's package manager is — alpine
 * has `apk add socat`, debian-slim needs `apt-get install socat`. Passing
 * this in keeps the helper agnostic about which base image the caller chose.
 */
export function installWrapperLines(apkOrApt: 'apk' | 'apt'): string {
  const install =
    apkOrApt === 'apt'
      ? `apt-get update && apt-get install -y --no-install-recommends socat && rm -rf /var/lib/apt/lists/*`
      : `apk add --no-cache socat`;
  return [
    `RUN ${install}`,
    writeWrapperLines(),
  ].join('\n');
}

/**
 * Dockerfile lines that also install entrypoint.sh (Procfile resolver) on
 * top of the start-wrapper. Used by non-JS Dockerfiles; JS Dockerfiles
 * don't need it (package.json scripts serve the same purpose).
 */
export function installEntrypointLines(apkOrApt: 'apk' | 'apt'): string {
  return [
    apkOrApt === 'apt'
      ? `RUN apt-get update && apt-get install -y --no-install-recommends socat && rm -rf /var/lib/apt/lists/*`
      : `RUN apk add --no-cache socat`,
    writeEntrypointLines(),
  ].join('\n');
}

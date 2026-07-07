import type { V1Job } from '@kubernetes/client-node';
import type { ProjectSourceKind } from '@web-deploy/shared-types';

export interface BuildJobInput {
  jobName: string;
  namespace: string;
  /**
   * Source kind — git (clone) or zip (HTTP download + unzip). The init
   * container's image + script branch on this; everything downstream
   * (kaniko args, volumes) stays uniform.
   */
  sourceKind: ProjectSourceKind;
  // ─── git-specific (used when sourceKind='git') ────────────────────────
  gitRepo?: string;
  gitBranch?: string;
  /** When set, checkout this exact sha instead of the branch tip. Used for PR previews. */
  gitSha?: string;
  // ─── zip-specific (used when sourceKind='zip') ────────────────────────
  /** HTTP URL the init container fetches + unzips into /workspace. */
  zipUrl?: string;
  /**
   * Path prefix the init script strips after unzip. Empty string = files
   * are at zip root (no stripping). Non-empty = the zip wraps a single
   * top-level directory; init script moves /workspace/<prefix>/* up to
   * /workspace so kaniko's `COPY package*.json ./` resolves.
   */
  zipStripPrefix?: string;
  // ─── common ───────────────────────────────────────────────────────────
  dockerfile: string;
  imageTag: string;
  harborHost: string;
  /** Build-scoped env vars, already injected into the Dockerfile as ARG+ENV.
   * Also passed here as `--build-arg=KEY=VALUE` so the values reach the build. */
  buildEnvVars?: Record<string, string>;
}

export function createBuildJobManifest(input: BuildJobInput): V1Job {
  const dockerfileB64 = Buffer.from(input.dockerfile).toString('base64');
  // The init container script is source-kind-specific. Both branches end
  // by writing the base64-decoded Dockerfile into /workspace so the kaniko
  // container can pick it up uniformly.
  let initImage: string;
  let initScript: string;
  if (input.sourceKind === 'zip') {
    if (!input.zipUrl) throw new Error('zipUrl required when sourceKind=zip');
    // Use alpine + apk-install curl + unzip (tiny image, ~5MB + ~10s for the
    // apk install). alpine:3.20 ships with neither curl nor unzip by default,
    // so the apk add is mandatory — without it the script dies at `curl:
    // command not found` (exit 127) before fetching anything. --retry 3 on
    // curl handles transient control-plane restarts mid-build.
    initImage = 'alpine:3.20';
    // The script branches on ZIP_STRIP_PREFIX: when empty, files are at
    // the zip root and no lifting is needed. When non-empty, the zip
    // wraps a single top-level dir (most common for Finder "Compress
    // <folder>" + GitHub "Download ZIP") and we lift its contents up.
    // The prefix is computed server-side by findStripPrefix() at upload
    // time and stored on the Project, so we don't recompute it per build.
    const stripPrefix = (input.zipStripPrefix ?? '').trim();
    const liftCommands =
      stripPrefix.length > 0
        ? [
            // macOS Finder junk — strip if present at the (possibly-nested)
            // root. Use find so we don't have to know the exact path.
            'find /workspace -name __MACOSX -type d -prune -exec rm -rf {} + 2>/dev/null || true',
            // Lift the contents of /workspace/<prefix> (including dotfiles)
            // up to /workspace. cp -a with the trailing /. is the canonical
            // "copy directory contents including hidden" idiom. Quotes
            // around the path handle folder names with spaces.
            `cp -a "/workspace/${stripPrefix}." /workspace/`,
            `rm -rf "/workspace/${stripPrefix}"`,
          ]
        : [
            // Even when files are at the root, macOS users may have a
            // __MACOSX junk dir from Finder right-click compression.
            'rm -rf /workspace/__MACOSX 2>/dev/null || true',
          ];
    initScript = [
      'set -e',
      'apk add --no-cache curl unzip',
      `curl --retry 3 --fail -sSL -o /tmp/src.zip ${input.zipUrl}`,
      `unzip -q /tmp/src.zip -d /workspace`,
      'rm /tmp/src.zip',
      ...liftCommands,
      `echo '${dockerfileB64}' | base64 -d > /workspace/Dockerfile`,
      'ls -la /workspace',
    ].join('\n');
  } else {
    if (!input.gitRepo || !input.gitBranch) {
      throw new Error('gitRepo + gitBranch required when sourceKind=git');
    }
    initImage = 'alpine/git:2.45.2';
    // git-over-HTTPS from inside the k3d cluster is flaky — roughly 1 in 5
    // attempts to a public Git host (GitHub/GitLab) hit a 21s TCP connect
    // timeout (SYN packets dropped somewhere on the Docker Desktop / WSL2
    // path). Wrap every git network call in a retry loop so a single dropped
    // SYN doesn't kill the build. 5 attempts × (3s, 6s, 9s, 12s) backoff
    // adds ≤30s on top of the per-attempt 21s timeout — well under the
    // Job's overall deadline.
    //
    // `set -e` stays on: the `if git ...; then break; fi` form swallows the
    // failed exit code inside the condition, so the loop body runs the
    // cleanup + sleep. If every attempt fails, the trailing `test` exits 1.
    const gitRetry = (cmd: string, label: string) => [
      `n=0`,
      `while [ $n -lt 5 ]; do`,
      `  n=$((n + 1))`,
      `  echo "[${label}] attempt $n/5"`,
      `  if ${cmd}; then break; fi`,
      `  echo "[${label}] attempt $n/5 failed — cleaning and retrying"`,
      `  rm -rf /workspace/.git /workspace/* 2>/dev/null || true`,
      `  [ $n -lt 5 ] && sleep $((n * 3))`,
      `done`,
      `test -d /workspace/.git || { echo "[${label}] all 5 attempts failed"; exit 1; }`,
    ].join('\n');
    // When gitSha is provided (PR previews), use init+fetch+checkout so we
    // get the exact commit even if it's not on the default branch.
    // Otherwise a shallow branch clone is faster.
    initScript = input.gitSha
      ? [
          'set -e',
          `git init /workspace`,
          'cd /workspace',
          `git remote add origin ${input.gitRepo}`,
          // fetch with retry — same flakiness as clone, same loop.
          `n=0`,
          `while [ $n -lt 5 ]; do`,
          `  n=$((n + 1))`,
          `  echo "[fetch] attempt $n/5"`,
          `  if git fetch --depth=1 origin ${input.gitSha}; then break; fi`,
          `  echo "[fetch] attempt $n/5 failed — retrying"`,
          `  [ $n -lt 5 ] && sleep $((n * 3))`,
          `done`,
          `git rev-parse --verify "FETCH_HEAD^{commit}" >/dev/null || { echo "[fetch] all 5 attempts failed"; exit 1; }`,
          'git checkout FETCH_HEAD',
          `echo '${dockerfileB64}' | base64 -d > /workspace/Dockerfile`,
          'ls -la /workspace',
        ].join('\n')
      : [
          'set -e',
          gitRetry(
            `git clone --depth=1 --branch=${input.gitBranch} ${input.gitRepo} /workspace`,
            'clone'
          ),
          `echo '${dockerfileB64}' | base64 -d > /workspace/Dockerfile`,
          'ls -la /workspace',
        ].join('\n');
  }

  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: {
      name: input.jobName,
      namespace: input.namespace,
      labels: {
        'app.kubernetes.io/name': 'web-deploy-build',
        'web-deploy/job-name': input.jobName,
      },
    },
    spec: {
      // Pod-level retry as a safety net on top of the in-container git retry
      // loop. The git retry handles transient TCP drops (~20% of clones from
      // inside k3d); backoffLimit handles rarer persistent failures (e.g.
      // kaniko OOMs, registry hiccups). 2 retries = up to 3 attempts total,
      // with K8s's exponential backoff (10s, then ~1m40s) between them.
      backoffLimit: 2,
      ttlSecondsAfterFinished: 3600,
      template: {
        spec: {
          serviceAccountName: 'builder',
          restartPolicy: 'Never',
          initContainers: [
            {
              name: 'clone',
              image: initImage,
              command: ['sh', '-c'],
              args: [initScript],
              volumeMounts: [{ name: 'workspace', mountPath: '/workspace' }],
            },
          ],
          containers: [
            {
              name: 'kaniko',
              image: 'gcr.io/kaniko-project/executor:v1.23.2',
              args: [
                '--dockerfile=Dockerfile',
                `--destination=${input.imageTag}`,
                '--context=dir:///workspace',
                `--insecure-registry=${input.harborHost}`,
                '--snapshot-mode=redo',
                '--use-new-run',
                // Pass build-scoped vars so their injected ARG declarations
                // resolve. Values are emitted verbatim — the key regex
                // ([A-Z_][A-Z0-9_]*) keeps them shell-safe, and kaniko parses
                // --build-arg as KEY=VALUE without shell expansion.
                ...Object.entries(input.buildEnvVars ?? {}).map(
                  ([k, v]) => `--build-arg=${k}=${v}`
                ),
              ],
              volumeMounts: [
                { name: 'workspace', mountPath: '/workspace', readOnly: true },
                { name: 'docker-config', mountPath: '/kaniko/.docker/' },
              ],
            },
          ],
          volumes: [
            { name: 'workspace', emptyDir: {} },
            {
              name: 'docker-config',
              secret: {
                secretName: 'harbor-push',
                items: [{ key: '.dockerconfigjson', path: 'config.json' }],
              },
            },
          ],
        },
      },
    },
  } as V1Job;
}

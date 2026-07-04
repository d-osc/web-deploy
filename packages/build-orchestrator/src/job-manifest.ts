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
    initScript = [
      'set -e',
      'apk add --no-cache curl unzip',
      `curl --retry 3 --fail -sSL -o /tmp/src.zip ${input.zipUrl}`,
      // `-d /workspace` extracts the zip there. Some zips ship with a
      // top-level folder; users are responsible for zipping at the right
      // level (their package.json must be at /workspace/package.json).
      `unzip -q /tmp/src.zip -d /workspace`,
      `echo '${dockerfileB64}' | base64 -d > /workspace/Dockerfile`,
      'rm /tmp/src.zip',
      'ls -la /workspace',
    ].join('\n');
  } else {
    if (!input.gitRepo || !input.gitBranch) {
      throw new Error('gitRepo + gitBranch required when sourceKind=git');
    }
    initImage = 'alpine/git:2.45.2';
    // When gitSha is provided (PR previews), use init+fetch+checkout so we
    // get the exact commit even if it's not on the default branch.
    // Otherwise a shallow branch clone is faster.
    initScript = input.gitSha
      ? [
          'set -e',
          `git init /workspace`,
          'cd /workspace',
          `git remote add origin ${input.gitRepo}`,
          `git fetch --depth=1 origin ${input.gitSha}`,
          'git checkout FETCH_HEAD',
          `echo '${dockerfileB64}' | base64 -d > /workspace/Dockerfile`,
          'ls -la /workspace',
        ].join('\n')
      : [
          'set -e',
          `git clone --depth=1 --branch=${input.gitBranch} ${input.gitRepo} /workspace`,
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
      backoffLimit: 0,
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

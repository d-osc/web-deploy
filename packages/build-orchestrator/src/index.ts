import { createJob } from '@web-deploy/k8s-client';
import { getDockerfile, supportedFrameworks } from './frameworks/index.ts';
import { createBuildJobManifest } from './job-manifest.ts';
import {
  deleteProjectRepository,
  deleteImageTag,
  getProjectRepositorySizeBytes,
} from './harbor.ts';
import type { Engine, GitProvider, ProjectSourceKind } from '@web-deploy/shared-types';

const HARBOR_HOST = process.env.HARBOR_HOST ?? 'harbor-core.harbor.svc.cluster.local:80';
const HARBOR_PROJECT = process.env.HARBOR_PROJECT ?? 'web-deploy';
const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';

export interface StartBuildInput {
  deploymentId: string;
  projectId: string;
  /**
   * Framework name. Empty string / 'auto' (the server's default for new
   * projects) routes through the universal engine-based Dockerfile. Legacy
   * names (static, vite, elit, next) still resolve to their hand-written
   * Dockerfiles for back-compat with projects created before the
   * engine-as-primary-axis change.
   */
  framework: string;
  /**
   * Where the source comes from. 'git' (default) clones via the
   * `gitSource` field; 'zip' HTTP-GETs the file at `zipUrl` and unzips
   * into the workspace. The kaniko job's init container branches on this.
   */
  sourceKind?: ProjectSourceKind;
  /** Required when sourceKind='git'. Ignored when sourceKind='zip'. */
  gitSource?: { provider: GitProvider; repo: string; branch: string };
  /** Required when sourceKind='zip'. HTTP URL the init container downloads. */
  zipUrl?: string;
  /**
   * Path prefix the init script strips from the unzipped tree (zip source
   * only). Empty/undefined = files are at the zip root. Non-empty
   * ('myproject/') lifts the contents of /workspace/<prefix> up to
   * /workspace so kaniko's build context has package.json at the root.
   * Computed by findStripPrefix() in the control plane.
   */
  zipStripPrefix?: string;
  /**
   * JS/TS runtime engine. The PRIMARY axis for new projects — every
   * framework='auto' build picks base image + install/build/start commands
   * from this. Legacy named frameworks (static/vite/elit) ignore it; next
   * still uses it to pick node/bun/deno variants. Defaults to 'node'.
   */
  engine?: Engine;
  /**
   * Engine version (e.g. '22' for node, '1' for bun, '3.12' for python).
   * Substitutes into every FROM line's image tag. Defaults to
   * `DEFAULT_ENGINE_VERSION[engine]` inside each factory when undefined —
   * legacy callers (and legacy projects without an `engineVersion` field)
   * still build, just on the per-engine default version.
   */
  engineVersion?: string;
  /** Optional commit sha to pin the checkout (git source only). Used for PR previews. */
  gitSha?: string;
  /**
   * Build-scoped env vars (already decrypted by the control plane). These are
   * injected as kaniko --build-arg flags AND have ARG declarations appended
   * after each FROM in the framework Dockerfile, so they're available to any
   * RUN command (npm install, npm run build, etc). ARG-only (no ENV) keeps
   * them out of the final image's environment — runtime pods never see them.
   */
  buildEnvVars?: Record<string, string>;
  /**
   * Optional override for package.json's `scripts` field. When set, the
   * Dockerfile patches package.json before running npm ci/build. Only the
   * 'auto' framework consumes this; legacy frameworks (static/vite/elit/next)
   * ignore it because their hand-written Dockerfiles don't run user scripts.
   */
  customScripts?: Record<string, string>;
  /**
   * Script name for the build step (default 'build'). Empty string = skip.
   * Only used by the 'auto' framework Dockerfile.
   */
  buildScript?: string;
  /**
   * Script name run AFTER the default install (npm ci / bun install).
   * Empty/undefined = no extra install step. Only used by the 'auto'
   * framework Dockerfile.
   */
  installScript?: string;
  /**
   * Script name for the runtime entrypoint (default 'start'). Used by the
   * 'auto' framework Dockerfile's CMD via the start-wrapper.
   */
  startScript?: string;
}

export interface StartBuildResult {
  jobName: string;
  imageTag: string;
}

export function listSupportedFrameworks(): string[] {
  return supportedFrameworks();
}

function gitRepoUrl(provider: GitProvider, repo: string): string {
  // 'custom' provider: repo is already a full git URL (https://... or git@...).
  // Returned as-is so kaniko can clone directly. github/gitlab/bitbucket use
  // the "owner/name" or "workspace/slug" shorthand and need URL construction.
  if (provider === 'custom') return repo;
  if (provider === 'gitlab') return `https://gitlab.com/${repo}.git`;
  if (provider === 'bitbucket') return `https://bitbucket.org/${repo}.git`;
  return `https://github.com/${repo}.git`;
}

/**
 * Inject ARG declarations for build-scoped vars after each `FROM` line in the
 * framework Dockerfile. ARG (not ENV) is the right primitive: the value
 * reaches RUN commands during build but is NOT persisted into the final
 * image's environment. Using ENV here would leak the secret to the runtime
 * pod via /proc/1/environ, defeating the entire point of "build-only".
 *
 * Stage-scoped ARG (declared after FROM) is the standard pattern and works
 * for multi-stage builds — each stage that needs the value re-declares it.
 */
function injectBuildArgs(dockerfile: string, vars: Record<string, string>): string {
  const keys = Object.keys(vars);
  if (keys.length === 0) return dockerfile;
  const declarations =
    '\n' + keys.map((k) => `ARG ${k}`).join('\n') + '\n';
  return dockerfile.replace(/^(FROM[^\n]*)/gm, `$1${declarations}`);
}

export async function startBuild(input: StartBuildInput): Promise<StartBuildResult> {
  const engine = input.engine ?? 'node';
  const sourceKind: ProjectSourceKind = input.sourceKind ?? 'git';
  const baseDockerfile = getDockerfile(input.framework, engine, input.engineVersion, {
    customScripts: input.customScripts,
    buildScript: input.buildScript,
    installScript: input.installScript,
    startScript: input.startScript,
  });
  if (!baseDockerfile) {
    throw new Error(`Unsupported framework: ${input.framework}`);
  }
  const buildEnvVars = input.buildEnvVars ?? {};
  const dockerfile = injectBuildArgs(baseDockerfile, buildEnvVars);

  const imageTag = `${HARBOR_HOST}/${HARBOR_PROJECT}/${input.projectId}:${input.deploymentId}`;
  const jobName = `build-${input.deploymentId}`;

  // git source needs the resolved repo URL; zip source uses input.zipUrl
  // verbatim (it's already a fully-formed HTTP URL the kaniko init
  // container can fetch directly).
  const gitRepo = input.gitSource
    ? gitRepoUrl(input.gitSource.provider, input.gitSource.repo)
    : undefined;

  const job = createBuildJobManifest({
    jobName,
    namespace: BUILD_NAMESPACE,
    sourceKind,
    gitRepo,
    gitBranch: input.gitSource?.branch,
    gitSha: input.gitSha,
    zipUrl: input.zipUrl,
    zipStripPrefix: input.zipStripPrefix,
    dockerfile,
    imageTag,
    harborHost: HARBOR_HOST,
    buildEnvVars,
    // customScripts/buildScript/startScript are already baked into `dockerfile`
    // above via getDockerfile() — no need to thread them through here.
  });

  await createJob(BUILD_NAMESPACE, job);

  return { jobName, imageTag };
}

// Re-export Harbor API helpers so callers (control-plane cascade delete, and
// the disk-usage meter) can reach them via '@web-deploy/build-orchestrator'
// without poking into ./harbor.ts.
export { deleteProjectRepository, deleteImageTag, getProjectRepositorySizeBytes };

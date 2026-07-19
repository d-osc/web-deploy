import type {
  Project,
  ProjectListResponse,
  ProjectUpdateRequest,
  GitProvider,
  Deployment,
  DeploymentListResponse,
  CreateDeploymentResponse,
  EnvVarListItem,
  EnvVarListResponse,
  WebhookConfig,
  RotateWebhookSecretResponse,
  ProvisionWebhookResponse,
  VcsTokenStatus,
  NotificationStatus,
  PublicConfigResponse,
  CurrentUserResponse,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
  User,
  CloudflareAccountSummary,
  PlatformCloudflareStatus,
  UserListResponse,
  PersonalAccessToken,
  PatListResponse,
  PatCreateResponse,
  PatCreateRequest,
  PatUpdateRequest,
  PatUpdateResponse,
  PatRegenerateResponse,
  ProjectMember,
  ProjectMemberListResponse,
  ProjectMemberInviteRequest,
  ProjectMemberRole,
  Invitation,
  InvitationListResponse,
  AuditEvent,
  AuditLogListResponse,
  AuditLogQuery,
  GitHubRepoListResponse,
  GitLabRepoListResponse,
  BitbucketRepoListResponse,
  GitInspectionResult,
  Engine,
  CustomDomainDiagnosis,
  CustomDomainProbe,
  CustomDomainReprobeResult,
  ResourceLimits,
  MyUsageResponse,
  ProjectUsageResponse,
} from '@web-deploy/shared-types';
import { clearToken, getToken } from '../state/auth.ts';

export class ApiError extends Error {
  /** Stable machine code from the server's `{ error: ... }` field, if present. */
  code: string | null;
  constructor(public status: number, message: string, code: string | null = null) {
    super(message);
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) {
    clearToken();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
    throw new ApiError(401, 'unauthorized', 'unauthorized');
  }
  if (!res.ok) {
    let message = `request failed (${res.status})`;
    let code: string | null = null;
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
      if (typeof body?.error === 'string') code = body.error;
    } catch {
      // ignore JSON parse errors
    }
    throw new ApiError(res.status, message, code);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Variant of apiFetch for raw-binary POST bodies (zip uploads). The default
 * apiFetch helper forces Content-Type: application/json on any body — we
 * need to send bytes as application/zip or octet-stream, so this helper
 * skips the auto-Content-Type and passes the body through untouched.
 *
 * Auth + error handling are identical to apiFetch so callers can drop-in.
 * `extraHeaders` is for custom metadata that doesn't fit cleanly in query
 * params (large JSON payloads, base64 blobs, etc) — e.g. customScripts on
 * /upload-zip.
 */
async function apiUpload<T>(
  path: string,
  body: ArrayBuffer,
  init?: {
    method?: string;
    contentType?: string;
    extraHeaders?: Record<string, string>;
  }
): Promise<T> {
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  headers.set('Content-Type', init?.contentType ?? 'application/zip');
  if (init?.extraHeaders) {
    for (const [k, v] of Object.entries(init.extraHeaders)) headers.set(k, v);
  }
  const res = await fetch(path, {
    method: init?.method ?? 'POST',
    headers,
    body,
  });
  if (res.status === 401) {
    clearToken();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
    throw new ApiError(401, 'unauthorized', 'unauthorized');
  }
  if (!res.ok) {
    let message = `request failed (${res.status})`;
    let code: string | null = null;
    try {
      const respBody = await res.json();
      if (respBody?.message) message = respBody.message;
      if (typeof respBody?.error === 'string') code = respBody.error;
    } catch {
      // ignore JSON parse errors
    }
    throw new ApiError(res.status, message, code);
  }
  return (await res.json()) as T;
}

export const api = {
  getPublicConfig: () => apiFetch<PublicConfigResponse>('/api/config'),
  // ─── Current user / self ────────────────────────────────────────────────
  getMe: () => apiFetch<CurrentUserResponse>('/api/me'),
  /**
   * Effective resource limits + on-demand-computed usage for the current user.
   * Powers the /settings/usage page. Memory/CPU/disk are summed from live
   * records; network carries a persisted monthly-anchored counter.
   */
  getMyUsage: () => apiFetch<MyUsageResponse>('/api/me/usage'),
  logout: () => apiFetch<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  getTwoFactorStatus: () => apiFetch<TwoFactorStatusResponse>('/api/me/two-factor'),
  setupTwoFactor: () => apiFetch<TwoFactorSetupResponse>('/api/me/two-factor/setup', { method: 'POST' }),
  enableTwoFactor: (code: string) =>
    apiFetch<TwoFactorStatusResponse>('/api/me/two-factor/enable', {
      method: 'POST', body: JSON.stringify({ code }),
    }),
  disableTwoFactor: (code: string) =>
    apiFetch<TwoFactorStatusResponse>('/api/me/two-factor/disable', {
      method: 'POST', body: JSON.stringify({ code }),
    }),
  verifyTwoFactorLogin: (challenge: string, code: string) =>
    apiFetch<{ token: string }>('/api/auth/two-factor/verify', {
      method: 'POST', body: JSON.stringify({ challenge, code }),
    }),
  claimAdmin: (claimToken: string) =>
    apiFetch<{ token: string; user: CurrentUserResponse; reassignedProjects: number }>(
      '/api/auth/claim-admin',
      { method: 'POST', body: JSON.stringify({ claimToken }) }
    ),
  // ─── PATs ───────────────────────────────────────────────────────────────
  listPats: async (): Promise<PersonalAccessToken[]> => {
    const r = await apiFetch<PatListResponse>('/api/me/tokens');
    return r.tokens;
  },
  createPat: (req: PatCreateRequest) =>
    apiFetch<PatCreateResponse>('/api/me/tokens', {
      method: 'POST',
      body: JSON.stringify(req),
    }),
  revokePat: (id: string) =>
    apiFetch<{ ok: true }>(`/api/me/tokens/${id}`, { method: 'DELETE' }),
  // PATCH metadata (name and/or scopes). Raw token value is preserved.
  updatePat: (id: string, req: PatUpdateRequest) =>
    apiFetch<PatUpdateResponse>(`/api/me/tokens/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(req),
    }),
  // Rotate the raw token. Previous raw value is invalidated immediately;
  // response.tokenValue is the new raw token shown once via the created
  // banner UI (same component as the create flow).
  regeneratePat: (id: string) =>
    apiFetch<PatRegenerateResponse>(`/api/me/tokens/${id}/regenerate`, {
      method: 'POST',
    }),
  // ─── Invitations ─────────────────────────────────────────────────────────
  listInvitations: async (): Promise<Invitation[]> => {
    const r = await apiFetch<InvitationListResponse>('/api/me/invitations');
    return r.invitations;
  },
  acceptInvitation: (id: string) =>
    apiFetch<{ member: ProjectMember }>(`/api/invitations/${id}/accept`, {
      method: 'POST',
    }),
  declineInvitation: (id: string) =>
    apiFetch<{ ok: true }>(`/api/invitations/${id}/decline`, { method: 'POST' }),
  // ─── Users (admin) ───────────────────────────────────────────────────────
  listUsers: async (): Promise<User[]> => {
    const r = await apiFetch<UserListResponse>('/api/users');
    return r.users;
  },
  setUserAdmin: (id: string, isAdmin: boolean) =>
    apiFetch<User>(`/api/users/${id}/admin`, {
      method: 'POST',
      body: JSON.stringify({ isAdmin }),
    }),
  activateUser: (id: string) =>
    apiFetch<User>(`/api/users/${id}/activate`, { method: 'POST' }),
  deactivateUser: (id: string) =>
    apiFetch<User>(`/api/users/${id}/deactivate`, { method: 'POST' }),
  /**
   * Admin override of a user's per-deploy + aggregate resource ceilings.
   * Patch is partial — absent fields inherit the current effective value
   * (admin override if set, otherwise platform default). Returns the updated
   * user record (resourceLimits may be `undefined` if the patch matched the
   * platform default and so the override was cleared).
   */
  setUserResourceLimits: (id: string, patch: Partial<ResourceLimits>) =>
    apiFetch<User>(`/api/users/${id}/resource-limits`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  // ─── Project members ─────────────────────────────────────────────────────
  listMembers: async (projectId: string): Promise<ProjectMember[]> => {
    const r = await apiFetch<ProjectMemberListResponse>(
      `/api/projects/${projectId}/members`
    );
    return r.members;
  },
  inviteMember: (projectId: string, req: ProjectMemberInviteRequest) =>
    apiFetch<{ member: ProjectMember; invitation?: Invitation }>(
      `/api/projects/${projectId}/members`,
      { method: 'POST', body: JSON.stringify(req) }
    ),
  updateMemberRole: (
    projectId: string,
    userId: string,
    role: ProjectMemberRole
  ) =>
    apiFetch<ProjectMember>(`/api/projects/${projectId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeMember: (projectId: string, userId: string) =>
    apiFetch<{ ok: true }>(`/api/projects/${projectId}/members/${userId}`, {
      method: 'DELETE',
    }),
  // ─── Projects ────────────────────────────────────────────────────────────
  listProjects: async (): Promise<Project[]> => {
    const r = await apiFetch<ProjectListResponse>('/api/projects');
    return r.projects;
  },
  getProject: (id: string) => apiFetch<Project>(`/api/projects/${id}`),
  getProjectUsage: (id: string) =>
    apiFetch<ProjectUsageResponse>(`/api/projects/${id}/usage`),
  updateProject: (id: string, patch: ProjectUpdateRequest) =>
    apiFetch<Project>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  /**
   * Replace package.json's scripts field + pick which scripts run at install,
   * build, and start. Zip-sourced projects only (git projects don't extract
   * scripts at create time — separate slice). Server validates that
   * startScript is a key in customScripts, buildScript is either '' or a key,
   * and installScript is either '' (default install only) or a key.
   */
  updateProjectScripts: (
    id: string,
    body: {
      customScripts: Record<string, string>;
      buildScript: string;
      startScript: string;
      installScript: string;
    }
  ) =>
    apiFetch<Project>(`/api/projects/${id}/scripts`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteProject: (id: string) =>
    apiFetch<{ ok: true }>(`/api/projects/${id}`, { method: 'DELETE' }),
  // ─── Custom domains ─────────────────────────────────────────────────────
  // Three methods backed by /api/projects/:id/domains. Each returns the
  // updated Project so the caller can refresh local state without an extra
  // GET. hostname is URL-encoded for the verify + delete paths so domains
  // with weird-but-valid chars (none in practice, but defensive) survive
  // the trip.
  addCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<Project>(`/api/projects/${projectId}/domains`, {
      method: 'POST',
      body: JSON.stringify({ hostname }),
    }),
  verifyCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<Project>(
      `/api/projects/${projectId}/domains/${encodeURIComponent(hostname)}/verify`,
      { method: 'POST' }
    ),
  removeCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<{ ok: true }>(
      `/api/projects/${projectId}/domains/${encodeURIComponent(hostname)}`,
      { method: 'DELETE' }
    ),
  /**
   * Diagnose why a custom domain is stuck. Returns a snapshot of the three
   * things that could be wrong — DNS, CF Tunnel rule, cloudflared connector
   * Deployment. Read-only; no side effects.
   */
  diagnoseCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<CustomDomainDiagnosis>(
      `/api/projects/${projectId}/domains/${encodeURIComponent(hostname)}/diagnose`
    ),
  /**
   * Force-fix for CF Error 1033. Re-runs tunnel rule provisioning +
   * restarts the cloudflared Deployment so the connector re-pulls its
   * config. Returns what was done + what failed.
   */
  reprobeCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<CustomDomainReprobeResult>(
      `/api/projects/${projectId}/domains/${encodeURIComponent(hostname)}/reprobe`,
      { method: 'POST' }
    ),
  /**
   * Active HTTP probe — the diagnostic to reach for when /diagnose says
   * "everything looks right" but the user still sees HTTP 503. Performs two
   * real HTTP requests (internal bypass-CF + external full-CF-path) and
   * returns status codes + CF headers so the dashboard can pinpoint the
   * failing layer (app vs CF cache vs tunnel misroute).
   *
   * Read-only at the platform layer; safe to call repeatedly. Causes real
   * CF edge requests on the external probe (counts against zone rate limits).
   */
  probeCustomDomain: (projectId: string, hostname: string) =>
    apiFetch<CustomDomainProbe>(
      `/api/projects/${projectId}/domains/${encodeURIComponent(hostname)}/probe`,
      { method: 'POST' }
    ),
  // ─── Per-user Cloudflare accounts (multi-account, M7.6) ─────────────────
  // Backs the Settings → "Cloudflare accounts" card. The add + update +
  // remove endpoints all require a `write` PAT scope server-side, so
  // plain-JWT-only users can't mutate CF credentials (by design — credential
  // mutations need a PAT). list + platform-default GET are read-only.
  listCloudflareAccounts: () =>
    apiFetch<CloudflareAccountSummary[]>('/api/me/cloudflare/accounts'),
  addCloudflareAccount: (
    apiToken: string,
    label: string = '',
    domain: string = '',
    existingTunnel?: { tunnelId: string; tunnelSecret: string }
  ) =>
    apiFetch<CloudflareAccountSummary>('/api/me/cloudflare/accounts', {
      method: 'POST',
      body: JSON.stringify(
        existingTunnel
          ? { apiToken, label, domain, ...existingTunnel }
          : { apiToken, label, domain }
      ),
    }),
  updateCloudflareAccount: (
    id: string,
    patch: {
      label?: string;
      apiToken?: string;
      tunnelId?: string;
      tunnelSecret?: string;
      domain?: string;
    }
  ) =>
    apiFetch<CloudflareAccountSummary>(`/api/me/cloudflare/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeCloudflareAccount: (id: string) =>
    apiFetch<void>(`/api/me/cloudflare/accounts/${id}`, { method: 'DELETE' }),
  getPlatformDefaultCloudflare: () =>
    apiFetch<PlatformCloudflareStatus | null>('/api/me/cloudflare/platform-default'),
  /**
   * Rotate a CF Tunnel's connector secret via PATCH on CF's API. Used by
   * the "I lost my tunnel secret" flow in the adopt-tunnel form — the user
   * pastes their API token + Tunnel ID, we hit CF to mint a new 32-byte
   * secret server-side, return it to paste into the Secret field.
   *
   * Destructive: any cloudflared connector currently using this tunnel
   * will disconnect within ~30s. The UI must confirm before calling.
   *
   * Requires "Cloudflare Tunnel: Write" on the API token.
   */
  rotateCloudflareTunnelSecret: (apiToken: string, tunnelId: string) =>
    apiFetch<{ tunnelSecret: string; tunnelName: string; cnameTarget: string }>(
      '/api/me/cloudflare/tunnels/rotate-secret',
      {
        method: 'POST',
        body: JSON.stringify({ apiToken, tunnelId }),
      }
    ),
  /**
   * Inspect a public git repo by shallow-cloning server-side. Used by the
   * "Git clone" tab on the New project page so the user can pick
   * install/build/start scripts BEFORE creating the project — same UX as
   * Manual upload's zip inspection.
   *
   * Server does `git ls-remote --symref` (default branch) +
   * `git clone --depth=1 --single-branch` to a temp dir, reads package.json +
   * top-level files, returns the same shape as zip inspection so the client
   * can reuse detectEngine() + scripts extraction verbatim. Temp dir is
   * cleaned up in a finally block.
   *
   * Errors land in ApiError.message — the server maps git stderr to friendly
   * hints ("Couldn't reach that URL…" / "Repo not found or requires
   * authentication…"). ApiError.code may be 'INVALID_URL',
   * 'CREDENTIALS_BLOCKED', 'CLONE_FAILED', or 'TIMEOUT'.
   */
  inspectGitRepo: (url: string): Promise<GitInspectionResult> =>
    apiFetch<GitInspectionResult>('/api/projects/inspect-git', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  createProject: (data: {
    name: string;
    /**
     * Optional framework hint. When omitted, server auto-detects from
     * package.json (zip path) or defaults to 'auto' (git path). Explicit
     * values let the user override detection — e.g. deploying a Next.js
     * project as 'static' for static-export, or pinning a detected-as-next
     * project that the user wants to run via the universal engine Dockerfile.
     */
    framework?: string;
    engine?: Engine;
    /**
     * Optional engine version (e.g. '22' for node, '3.12' for python). When
     * omitted, server falls back to DEFAULT_ENGINE_VERSION[engine]. Must be
     * in ENGINE_VERSIONS[engine] — server validates and returns 400 otherwise.
     * Curated-only to prevent image-tag injection.
     */
    engineVersion?: string;
    gitSource: { provider: GitProvider; repo: string; branch: string };
    /**
     * Optional script picks + override — only sent from the Git clone tab
     * (after a successful Verify). Server validates them via the same
     * helper as PATCH /scripts. Manual upload uses createProjectFromZip
     * instead (different transport — raw-binary POST). Git-clone projects
     * always send customScripts (full edited map) because the server has
     * no detectedScripts to fall back on (Option A3 in the plan).
     */
    customScripts?: Record<string, string>;
    installScript?: string;
    buildScript?: string;
    startScript?: string;
  }) =>
    apiFetch<Project>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  /**
   * Create a new zip-sourced project. The zip bytes are POSTed raw
   * (Content-Type: application/zip); name + engine + optional script picks
   * ride in query params so we don't have to build multipart bodies (elit's
   * parseBody doesn't parse multipart — see raw-body-patch.ts).
   *
   * Server validates PK magic bytes + maxZipBytes before persisting to
   * config.uploadsDir. The first deployment kicks off automatically.
   *
   * The optional installScript/buildScript/startScript are sent when the
   * user picks them on the upload form's inline preview. Each must be either
   * empty (skip / use detection default) or a key in the detected scripts.
   *
   * customScripts (the full edited map, when the user added/edited/removed
   * scripts on the upload form) is base64-JSON'd into the
   * X-Custom-Scripts-B64 header — query params cap at ~8KB and a 5-script
   * map with 1KB values would blow past that. Headers handle 16KB+ comfortably.
   */
  createProjectFromZip: (
    data: {
      name: string;
      engine: Engine;
      /**
       * Optional engine version (e.g. '22' for node). When omitted, server
       * runs detectEngineVersion from the zip's package.json (engines.node)
       * and falls back to DEFAULT_ENGINE_VERSION[engine] if absent. Curated
       * only — must be in ENGINE_VERSIONS[engine] or the server returns 400.
       */
      engineVersion?: string;
      /**
       * Optional framework hint. When omitted, the server auto-detects via
       * detectFrameworkFromZip(bytes, stripPrefix). Pass an explicit value
       * to override detection — same semantic as createProject.framework.
       */
      framework?: string;
      installScript?: string;
      buildScript?: string;
      startScript?: string;
      customScripts?: Record<string, string>;
    },
    bytes: ArrayBuffer
  ) => {
    const params = new URLSearchParams({
      name: data.name,
      engine: data.engine,
    });
    if (data.engineVersion !== undefined) params.set('engineVersion', data.engineVersion);
    if (data.framework !== undefined) params.set('framework', data.framework);
    if (data.installScript !== undefined) params.set('installScript', data.installScript);
    if (data.buildScript !== undefined) params.set('buildScript', data.buildScript);
    if (data.startScript !== undefined) params.set('startScript', data.startScript);
    const extraHeaders: Record<string, string> = {};
    if (data.customScripts !== undefined) {
      // UTF-8-safe base64 — script values may contain non-ASCII chars.
      const json = JSON.stringify(data.customScripts);
      extraHeaders['X-Custom-Scripts-B64'] = btoa(unescape(encodeURIComponent(json)));
    }
    return apiUpload<Project>(
      `/api/projects/upload-zip?${params.toString()}`,
      bytes,
      { extraHeaders }
    );
  },
  /**
   * Replace the zip for an existing zip-sourced project and kick off a fresh
   * deployment. Same raw-binary POST shape as createProjectFromZip.
   */
  reuploadProjectZip: (projectId: string, bytes: ArrayBuffer) =>
    apiUpload<{ project: Project; deployment: Deployment }>(
      `/api/projects/${projectId}/reupload-zip`,
      bytes
    ),
  // ─── GitHub integration (Import from GitHub) ───────────────────────────
  /**
   * List the authed user's GitHub repos. Server caches 60s per page. May
   * throw ApiError with code `github_not_connected` (no token stored) or
   * `github_token_invalid` (revoked/stale) — both should prompt the user
   * to run startGitHubReposConnect(). `page` is 1-indexed (default 1).
   */
  listGitHubRepos: (page?: number) => {
    const params = new URLSearchParams();
    if (typeof page === 'number' && page >= 1) params.set('page', String(page));
    const qs = params.toString();
    return apiFetch<GitHubRepoListResponse>(
      `/api/github/repos${qs ? `?${qs}` : ''}`
    );
  },
  /**
   * Kick off the elevated-scope OAuth round-trip. Returns the GitHub
   * authorize URL for the dashboard to navigate to as a top-level GET —
   * cookies set in this response (state, intent, return_to, session) ride
   * along to the callback. The dashboard MUST NOT hardcode the URL because
   * the CSRF state is server-generated.
   */
  startGitHubReposConnect: (returnTo = '/projects/new') =>
    apiFetch<{ redirectUrl: string }>('/api/auth/github/repos/start', {
      method: 'POST',
      body: JSON.stringify({ returnTo }),
    }),
  /**
   * Revoke and forget the user's stored GitHub repo token. Server revokes
   * at GitHub's app-token endpoint (best-effort) and clears the field on
   * the User record. Safe to call when not connected (returns ok).
   */
  disconnectGitHubRepos: () =>
    apiFetch<{ ok: true; revoked: boolean }>(
      '/api/auth/github/repos/disconnect',
      { method: 'DELETE' }
    ),

  // ─── GitLab import flow ──────────────────────────────────────────────
  // Mirror of the GitHub methods above. Server endpoints: GET /api/gitlab/repos,
  // POST /api/auth/gitlab/repos/start, DELETE /api/auth/gitlab/repos/disconnect.
  /**
   * List the authed user's GitLab projects. Server caches 60s per page.
   */
  listGitLabRepos: (page?: number) => {
    const params = new URLSearchParams();
    if (typeof page === 'number' && page >= 1) params.set('page', String(page));
    const qs = params.toString();
    return apiFetch<GitLabRepoListResponse>(
      `/api/gitlab/repos${qs ? `?${qs}` : ''}`
    );
  },

  /**
   * Kick off the GitLab OAuth round-trip. Returns the GitLab authorize URL
   * for the dashboard to navigate to as a top-level GET.
   */
  startGitLabReposConnect: (returnTo = '/projects/new') =>
    apiFetch<{ redirectUrl: string }>('/api/auth/gitlab/repos/start', {
      method: 'POST',
      body: JSON.stringify({ returnTo }),
    }),

  /**
   * Revoke and forget the user's stored GitLab token.
   */
  disconnectGitLabRepos: () =>
    apiFetch<{ ok: true; revoked: boolean }>(
      '/api/auth/gitlab/repos/disconnect',
      { method: 'DELETE' }
    ),

  /**
   * List the authed user's Bitbucket repositories. Server caches 60s per page.
   */
  listBitbucketRepos: (page?: number) => {
    const params = new URLSearchParams();
    if (typeof page === 'number' && page >= 1) params.set('page', String(page));
    const qs = params.toString();
    return apiFetch<BitbucketRepoListResponse>(
      `/api/bitbucket/repos${qs ? `?${qs}` : ''}`
    );
  },

  /**
   * Kick off the Bitbucket OAuth round-trip. Returns the Bitbucket authorize
   * URL for the dashboard to navigate to as a top-level GET.
   */
  startBitbucketReposConnect: (returnTo = '/projects/new') =>
    apiFetch<{ redirectUrl: string }>('/api/auth/bitbucket/repos/start', {
      method: 'POST',
      body: JSON.stringify({ returnTo }),
    }),

  /**
   * Revoke and forget the user's stored Bitbucket token.
   */
  disconnectBitbucketRepos: () =>
    apiFetch<{ ok: true; revoked: boolean }>(
      '/api/auth/bitbucket/repos/disconnect',
      { method: 'DELETE' }
    ),
  listDeployments: async (projectId: string): Promise<Deployment[]> => {
    const r = await apiFetch<DeploymentListResponse>(
      `/api/projects/${projectId}/deployments`
    );
    return r.deployments;
  },
  createDeployment: async (projectId: string): Promise<Deployment> => {
    const r = await apiFetch<CreateDeploymentResponse>(
      `/api/projects/${projectId}/deployments`,
      { method: 'POST' }
    );
    return r.deployment;
  },
  rollbackDeployment: async (
    projectId: string,
    sourceDeploymentId: string
  ): Promise<Deployment> => {
    const r = await apiFetch<CreateDeploymentResponse>(
      `/api/projects/${projectId}/deployments/${sourceDeploymentId}/rollback`,
      { method: 'POST' }
    );
    return r.deployment;
  },
  cancelDeployment: (id: string) =>
    apiFetch<Deployment>(`/api/deployments/${id}/cancel`, { method: 'POST' }),
  retryDeployment: async (
    projectId: string,
    sourceDeploymentId: string
  ): Promise<Deployment> => {
    const r = await apiFetch<CreateDeploymentResponse>(
      `/api/projects/${projectId}/deployments/${sourceDeploymentId}/retry`,
      { method: 'POST' }
    );
    return r.deployment;
  },
  deleteDeployment: (projectId: string, deploymentId: string) =>
    apiFetch<void>(
      `/api/projects/${projectId}/deployments/${deploymentId}`,
      { method: 'DELETE' }
    ),
  getDeployment: (id: string) => apiFetch<Deployment>(`/api/deployments/${id}`),
  listEnvVars: async (projectId: string): Promise<EnvVarListItem[]> => {
    const r = await apiFetch<EnvVarListResponse>(
      `/api/projects/${projectId}/env-vars`
    );
    return r.vars;
  },
  setEnvVars: async (
    projectId: string,
    vars: Record<string, { value: string; scope: 'runtime' | 'build' }>
  ): Promise<EnvVarListItem[]> => {
    const r = await apiFetch<EnvVarListResponse>(
      `/api/projects/${projectId}/env-vars`,
      { method: 'PUT', body: JSON.stringify({ vars }) }
    );
    return r.vars;
  },
  getWebhookConfig: (projectId: string) =>
    apiFetch<WebhookConfig>(`/api/projects/${projectId}/webhook`),
  rotateWebhookSecret: async (
    projectId: string
  ): Promise<string> => {
    const r = await apiFetch<RotateWebhookSecretResponse>(
      `/api/projects/${projectId}/webhook/rotate-secret`,
      { method: 'POST' }
    );
    return r.secret;
  },
  /**
   * Use the calling user's stored GitHub OAuth token (from the "Import from
   * GitHub" flow) to register a push webhook on their GitHub repo via the
   * GitHub REST API. Idempotent: if a webhook with the same payload URL
   * already exists, returns `deduped: true` and leaves it alone.
   *
   * `publicUrl` MUST be reachable from GitHub's webhook delivery service —
   * in dev, that means a tunnel URL (cloudflared/ngrok), NOT localhost.
   * The server appends `/api/projects/:id/webhook` to the provided origin.
   *
   * Server-side errors map to ApiError.code:
   *   - 'github_not_connected' → no stored token; user must do Import flow once
   *   - 'token_decrypt_failed' → stored token corrupted; reconnect
   *   - 'invalid_public_url' → body.publicUrl missing or malformed
   *   - 'repo_not_github'    → project's gitSource.provider != 'github'
   *   - 'github_api_failed'  → GitHub rejected (auth, repo not found, 422...)
   */
  provisionGitHubWebhook: (
    projectId: string,
    publicUrl: string
  ): Promise<ProvisionWebhookResponse> =>
    apiFetch<ProvisionWebhookResponse>(
      `/api/projects/${projectId}/webhook/provision`,
      { method: 'POST', body: JSON.stringify({ publicUrl }) }
    ),
  getVcsTokenStatus: (projectId: string) =>
    apiFetch<VcsTokenStatus>(`/api/projects/${projectId}/vcs-token`),
  setVcsToken: (projectId: string, token: string) =>
    apiFetch<VcsTokenStatus>(`/api/projects/${projectId}/vcs-token`, {
      method: 'PUT',
      body: JSON.stringify({ token }),
    }),
  clearVcsToken: (projectId: string) =>
    apiFetch<{ ok: true }>(`/api/projects/${projectId}/vcs-token`, {
      method: 'DELETE',
    }),
  getNotificationStatus: (projectId: string) =>
    apiFetch<NotificationStatus>(`/api/projects/${projectId}/notifications`),
  setNotificationConfig: (
    projectId: string,
    cfg: { slackUrl?: string; discordUrl?: string }
  ) =>
    apiFetch<NotificationStatus>(`/api/projects/${projectId}/notifications`, {
      method: 'PUT',
      body: JSON.stringify(cfg),
    }),
  clearNotificationConfig: (projectId: string) =>
    apiFetch<{ ok: true }>(`/api/projects/${projectId}/notifications`, {
      method: 'DELETE',
    }),
  // ─── Audit log ──────────────────────────────────────────────────────────
  // Returns events + nextCursor so the page can fetch the next page using
  // the previous page's oldest timestamp as the cursor. Filters are applied
  // server-side; the server also enforces visibility (non-admins see only
  // their own events + events on projects they can access).
  listAuditEvents: async (
    query: AuditLogQuery = {}
  ): Promise<{ events: AuditEvent[]; nextCursor: string | null }> => {
    const params = new URLSearchParams();
    if (query.projectId) params.set('projectId', query.projectId);
    if (query.actorUserId) params.set('actorUserId', query.actorUserId);
    if (query.action) params.set('action', query.action);
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    const qs = params.toString();
    const r = await apiFetch<AuditLogListResponse>(
      `/api/audit-log${qs ? `?${qs}` : ''}`
    );
    return { events: r.events, nextCursor: r.nextCursor };
  },
};

import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  GitLabRepo,
  GitLabRepoListResponse,
} from '@web-deploy/shared-types';
import { getUser } from '../db/users.ts';
import { decrypt } from '../crypto/aes.ts';
import { requireAuth } from '../auth/authorize.ts';

/**
 * Per-user, per-page, 60-second cache of the GitLab /api/v4/projects
 * response. Mirrors github-repos.ts: same shape, same TTL, same lazy
 * overwrite strategy. Separate cache instance from github's so the two
 * providers' results don't collide on parallel browsing.
 */
interface CachedRepoPage {
  at: number;
  payload: GitLabRepo[];
  hasNextPage: boolean;
}
const repoCache = new Map<string, CachedRepoPage>();
const CACHE_TTL_MS = 60_000;

function forbidden(ctx: ServerRouteContext, error: string, message: string): void {
  const body: ApiError = { error, message };
  ctx.res.json(body, 403);
}

/**
 * Fetch one page of the user's projects from GitLab and project to our
 * trimmed shape. Throws on any non-OK response so the caller can map to
 * the right client error (401 → gitlab_token_invalid, etc.).
 *
 * Uses `membership=true` (projects the user is a member of) rather than
 * `owned=true` — membership is broader (covers group projects, collaborator
 * access) and matches the GitHub `affiliation=owner,collaborator` pattern.
 * `order_by=last_activity_at&sort=desc` mirrors GitHub's `sort=updated`.
 *
 * `page` is 1-indexed. GitLab returns at most `per_page` items per call;
 * pagination is signaled via the same `Link: rel="next"` header as GitHub.
 */
async function fetchUserReposFromGitlab(
  accessToken: string,
  page: number
): Promise<{ repos: GitLabRepo[]; hasNextPage: boolean }> {
  const url = new URL('https://gitlab.com/api/v4/projects');
  url.searchParams.set('membership', 'true');
  url.searchParams.set('per_page', '100');
  url.searchParams.set('order_by', 'last_activity_at');
  url.searchParams.set('sort', 'desc');
  url.searchParams.set('page', String(page));
  // GitLab API accepts a private-token header OR a Bearer token. We use
  // Bearer because the OAuth round-trip yields an access_token (not a
  // personal access token). No User-Agent requirement like GitHub has.
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new GitlabApiError(res.status, `gitlab /api/v4/projects HTTP ${res.status}`);
  }
  const data = (await res.json()) as Array<{
    id?: number;
    path_with_namespace?: string;
    default_branch?: string;
    visibility?: string;
    last_activity_at?: string;
    description?: string | null;
    web_url?: string;
  }>;
  const repos = data
    .filter(
      (r) => typeof r.id === 'number' && typeof r.path_with_namespace === 'string'
    )
    .map((r) => ({
      id: r.id as number,
      fullName: r.path_with_namespace as string,
      defaultBranch:
        typeof r.default_branch === 'string' ? r.default_branch : 'main',
      // visibility can be 'public', 'private', or 'internal'. We treat both
      // private + internal as "private" for our purposes — internal is
      // behind the GitLab login so the unauthenticated clone used by the
      // inspect-git endpoint can't reach it either.
      private: (r.visibility ?? 'private') !== 'public',
      updatedAt:
        typeof r.last_activity_at === 'string' ? r.last_activity_at : '',
      description: r.description ?? null,
      htmlUrl: typeof r.web_url === 'string' ? r.web_url : '',
    }));
  // GitLab uses the same Link-header convention as GitHub.
  const linkHeader = res.headers.get('link') ?? '';
  const hasNextPage = /rel="next"/i.test(linkHeader);
  return { repos, hasNextPage };
}

class GitlabApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function registerGitlabReposRoutes(api: ServerRouter): void {
  // GET /api/gitlab/repos?q=<optional>&page=<optional>
  //    Lists the authed user's GitLab projects (membership), most recently
  //    active first. Optional `q` filters client-side by substring on
  //    path_with_namespace (applied AFTER pagination — filters the loaded
  //    set only). Optional `page` is 1-indexed (default 1) and surfaces
  //    `hasNextPage` so the dashboard can render a "Load more" affordance.
  //    Returns 403 with `gitlab_not_connected` if no token is stored for
  //    the user, or `gitlab_token_invalid` if GitLab rejects the stored
  //    token.
  api.get('/api/gitlab/repos', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;

    const fresh = await getUser(user.id);
    if (!fresh || !fresh.gitlabRepoAccessToken) {
      forbidden(
        ctx,
        'gitlab_not_connected',
        'Connect your GitLab account to import projects.'
      );
      return;
    }

    let token: string;
    try {
      token = decrypt(fresh.gitlabRepoAccessToken);
    } catch {
      forbidden(
        ctx,
        'gitlab_token_invalid',
        'Stored GitLab token is unreadable. Please reconnect.'
      );
      return;
    }

    const query = ctx.query as Record<string, string>;
    const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
    const rawPage = Number.parseInt(query.page ?? '', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const cacheKey = `${user.id}:${page}`;
    const now = Date.now();
    const cached = repoCache.get(cacheKey);

    let repos: GitLabRepo[];
    let hasNextPage: boolean;
    if (cached && now - cached.at < CACHE_TTL_MS) {
      repos = cached.payload;
      hasNextPage = cached.hasNextPage;
    } else {
      try {
        const result = await fetchUserReposFromGitlab(token, page);
        repos = result.repos;
        hasNextPage = result.hasNextPage;
      } catch (err) {
        if (err instanceof GitlabApiError && (err.status === 401 || err.status === 403)) {
          forbidden(
            ctx,
            'gitlab_token_invalid',
            'GitLab rejected the stored token. Please reconnect.'
          );
          return;
        }
        ctx.res.json(
          { error: 'gitlab_api_failed', message: (err as Error).message },
          502
        );
        return;
      }
      repoCache.set(cacheKey, { at: now, payload: repos, hasNextPage });
    }

    const filtered = q
      ? repos.filter((r) => r.fullName.toLowerCase().includes(q))
      : repos;

    const body: GitLabRepoListResponse = {
      repos: filtered,
      connectedAt: fresh.gitlabRepoTokenUpdatedAt ?? null,
      page,
      hasNextPage,
    };
    ctx.res.json(body);
  });
}

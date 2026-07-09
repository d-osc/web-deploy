import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  GitHubRepo,
  GitHubRepoListResponse,
} from '@web-deploy/shared-types';
import { getUser } from '../db/users.ts';
import { decrypt } from '../crypto/aes.ts';
import { requireAuth } from '../auth/authorize.ts';

/**
 * Per-user, per-page, 60-second cache of the GitHub /user/repos response.
 * Keyed by `${userId}:${page}` so different pages don't collide. No eviction
 * loop — entries are lazy-overwritten on the next fetch.
 *
 * GitHub allows 5000 req/hr per authenticated token, so the rate-limit isn't
 * pressing, but the cache also shields the dashboard's "search as you type"
 * UX from making a network call per keystroke (the search itself is
 * client-side, but switching tabs and coming back shouldn't re-fetch).
 */
interface CachedRepoPage {
  at: number;
  payload: GitHubRepo[];
  hasNextPage: boolean;
}
const repoCache = new Map<string, CachedRepoPage>();
const CACHE_TTL_MS = 60_000;

function forbidden(ctx: ServerRouteContext, error: string, message: string): void {
  const body: ApiError = { error, message };
  ctx.res.json(body, 403);
}

/**
 * Fetch one page of the user's repos from GitHub and project to our trimmed
 * shape. Throws on any non-OK response so the caller can map to the right
 * client error (401 → github_token_invalid, etc.).
 *
 * `page` is 1-indexed. GitHub returns at most `per_page` items per call; we
 * detect "more pages available" via the Link header's rel="next" entry.
 */
async function fetchUserReposFromGithub(
  accessToken: string,
  page: number
): Promise<{ repos: GitHubRepo[]; hasNextPage: boolean }> {
  const url = new URL('https://api.github.com/user/repos');
  url.searchParams.set('per_page', '100');
  url.searchParams.set('sort', 'updated');
  url.searchParams.set('affiliation', 'owner,collaborator');
  url.searchParams.set('page', String(page));
  // The Accept header pins the GitHub API version. User-Agent is required
  // by the GitHub API — without it the request 403s. Same header as the
  // OAuth adapter uses (auth/oauth/github.ts line 65).
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'web-deploy-control-plane',
    },
  });
  if (!res.ok) {
    throw new GithubApiError(res.status, `github /user/repos HTTP ${res.status}`);
  }
  const data = (await res.json()) as Array<{
    id?: number;
    full_name?: string;
    default_branch?: string;
    private?: boolean;
    updated_at?: string;
    description?: string | null;
    html_url?: string;
  }>;
  const repos = data
    .filter((r) => typeof r.id === 'number' && typeof r.full_name === 'string')
    .map((r) => ({
      id: r.id as number,
      fullName: r.full_name as string,
      defaultBranch: typeof r.default_branch === 'string' ? r.default_branch : 'main',
      private: Boolean(r.private),
      updatedAt: typeof r.updated_at === 'string' ? r.updated_at : '',
      description: r.description ?? null,
      htmlUrl: typeof r.html_url === 'string' ? r.html_url : '',
    }));
  // GitHub signals pagination via the Link header. rel="next" present means
  // another page exists. Header format:
  //   Link: <...?page=2>; rel="next", <...?page=5>; rel="last"
  const linkHeader = res.headers.get('link') ?? '';
  const hasNextPage = /rel="next"/i.test(linkHeader);
  return { repos, hasNextPage };
}

class GithubApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function registerGithubReposRoutes(api: ServerRouter): void {
  // GET /api/github/repos?q=<optional>&page=<optional>
  //    Lists the authed user's GitHub repos (owner + collaborator), most
  //    recently updated first. Optional `q` filters client-side by substring
  //    on full_name (applied AFTER pagination — filters the loaded set only).
  //    Optional `page` is 1-indexed (default 1) and surfaces `hasNextPage`
  //    so the dashboard can render a "Load more" affordance. Returns 403 with
  //    `github_not_connected` if no token is stored for the user, or
  //    `github_token_invalid` if GitHub rejects the stored token.
  api.get('/api/github/repos', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;

    // Re-read the user from disk so we always see the freshest token (the
    // auth middleware resolves user once per request, but a parallel
    // connect-repos round-trip could have updated it after this request's
    // snapshot was taken).
    const fresh = await getUser(user.id);
    if (!fresh || !fresh.githubRepoAccessToken) {
      forbidden(
        ctx,
        'github_not_connected',
        'Connect your GitHub account to import repos.'
      );
      return;
    }

    let token: string;
    try {
      token = decrypt(fresh.githubRepoAccessToken);
    } catch {
      // Blob is malformed — treat like a bad token, ask the user to reconnect.
      forbidden(
        ctx,
        'github_token_invalid',
        'Stored GitHub token is unreadable. Please reconnect.'
      );
      return;
    }

    const query = ctx.query as Record<string, string>;
    const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
    // Page is 1-indexed; coerce defensively. Negative / non-numeric / < 1
    // values fall back to page 1.
    const rawPage = Number.parseInt(query.page ?? '', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const cacheKey = `${user.id}:${page}`;
    const now = Date.now();
    const cached = repoCache.get(cacheKey);

    let repos: GitHubRepo[];
    let hasNextPage: boolean;
    if (cached && now - cached.at < CACHE_TTL_MS) {
      repos = cached.payload;
      hasNextPage = cached.hasNextPage;
    } else {
      try {
        const result = await fetchUserReposFromGithub(token, page);
        repos = result.repos;
        hasNextPage = result.hasNextPage;
      } catch (err) {
        if (err instanceof GithubApiError && (err.status === 401 || err.status === 403)) {
          forbidden(
            ctx,
            'github_token_invalid',
            'GitHub rejected the stored token. Please reconnect.'
          );
          return;
        }
        ctx.res.json(
          { error: 'github_api_failed', message: (err as Error).message },
          502
        );
        return;
      }
      repoCache.set(cacheKey, { at: now, payload: repos, hasNextPage });
    }

    const filtered = q
      ? repos.filter((r) => r.fullName.toLowerCase().includes(q))
      : repos;

    const body: GitHubRepoListResponse = {
      repos: filtered,
      connectedAt: fresh.githubRepoTokenUpdatedAt ?? null,
      page,
      hasNextPage,
    };
    ctx.res.json(body);
  });
}

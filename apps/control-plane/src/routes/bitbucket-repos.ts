import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  BitbucketRepo,
  BitbucketRepoListResponse,
} from '@web-deploy/shared-types';
import { getUser } from '../db/users.ts';
import { decrypt } from '../crypto/aes.ts';
import { requireAuth } from '../auth/authorize.ts';

/**
 * Per-user, per-page, 60-second cache of the Bitbucket /2.0/repositories
 * response. Mirrors gitlab-repos.ts: same shape, same TTL, same lazy
 * overwrite strategy. Separate cache instance from the other providers so
 * results don't collide on parallel browsing.
 */
interface CachedRepoPage {
  at: number;
  payload: BitbucketRepo[];
  hasNextPage: boolean;
}
const repoCache = new Map<string, CachedRepoPage>();
const CACHE_TTL_MS = 60_000;

function forbidden(ctx: ServerRouteContext, error: string, message: string): void {
  const body: ApiError = { error, message };
  ctx.res.json(body, 403);
}

/**
 * Fetch one page of the user's repositories from Bitbucket and project to
 * our trimmed shape. Throws on any non-OK response so the caller can map
 * to the right client error (401/403 → bitbucket_token_invalid, etc.).
 *
 * Uses `role=member` (repos the user has access to as a member) which
 * matches the closest analog to GitHub's affiliation=owner,collaborator
 * and GitLab's membership=true. `sort=-updated_on` mirrors the
 * "most-recently-updated first" ordering the other providers use.
 *
 * Pagination: Bitbucket does NOT use the Link header. Instead it embeds a
 * `next` URL in the JSON response body when another page is available.
 * We just check for its presence and discard the URL — our client builds
 * the next page request from the page number anyway.
 *
 * `page` is 1-indexed. Bitbucket returns at most `pagelen` items per call
 * (we request 100; the API caps at 100).
 */
async function fetchUserReposFromBitbucket(
  accessToken: string,
  page: number
): Promise<{ repos: BitbucketRepo[]; hasNextPage: boolean }> {
  const url = new URL('https://api.bitbucket.org/2.0/repositories');
  url.searchParams.set('role', 'member');
  url.searchParams.set('pagelen', '100');
  url.searchParams.set('sort', '-updated_on');
  url.searchParams.set('page', String(page));
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new BitbucketApiError(
      res.status,
      `bitbucket /2.0/repositories HTTP ${res.status}`
    );
  }
  const data = (await res.json()) as {
    values?: Array<{
      uuid?: string;
      full_name?: string;
      mainbranch?: { name?: string };
      is_private?: boolean;
      updated_on?: string;
      description?: string | null;
      links?: { html?: { href?: string } };
    }>;
    // Present when another page exists. URL points at the next page; we
    // don't follow it directly — caller passes page+1 next time.
    next?: string;
  };
  const repos = (data.values ?? [])
    .filter(
      (r) => typeof r.uuid === 'string' && typeof r.full_name === 'string'
    )
    .map((r) => ({
      id: r.uuid as string,
      fullName: r.full_name as string,
      defaultBranch:
        typeof r.mainbranch?.name === 'string' ? r.mainbranch.name : 'main',
      private: r.is_private === true,
      updatedAt: typeof r.updated_on === 'string' ? r.updated_on : '',
      description: r.description ?? null,
      htmlUrl: typeof r.links?.html?.href === 'string' ? r.links.html.href : '',
    }));
  const hasNextPage = typeof data.next === 'string' && data.next.length > 0;
  return { repos, hasNextPage };
}

class BitbucketApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function registerBitbucketReposRoutes(api: ServerRouter): void {
  // GET /api/bitbucket/repos?q=<optional>&page=<optional>
  //    Lists the authed user's Bitbucket repositories (role=member), most
  //    recently updated first. Optional `q` filters client-side by substring
  //    on full_name (applied AFTER pagination — filters the loaded set only).
  //    Optional `page` is 1-indexed (default 1) and surfaces `hasNextPage`
  //    so the dashboard can render a "Load more" affordance. Returns 403
  //    with `bitbucket_not_connected` if no token is stored for the user,
  //    or `bitbucket_token_invalid` if Bitbucket rejects the stored token.
  api.get('/api/bitbucket/repos', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;

    const fresh = await getUser(user.id);
    if (!fresh || !fresh.bitbucketRepoAccessToken) {
      forbidden(
        ctx,
        'bitbucket_not_connected',
        'Connect your Bitbucket account to import repositories.'
      );
      return;
    }

    let token: string;
    try {
      token = decrypt(fresh.bitbucketRepoAccessToken);
    } catch {
      forbidden(
        ctx,
        'bitbucket_token_invalid',
        'Stored Bitbucket token is unreadable. Please reconnect.'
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

    let repos: BitbucketRepo[];
    let hasNextPage: boolean;
    if (cached && now - cached.at < CACHE_TTL_MS) {
      repos = cached.payload;
      hasNextPage = cached.hasNextPage;
    } else {
      try {
        const result = await fetchUserReposFromBitbucket(token, page);
        repos = result.repos;
        hasNextPage = result.hasNextPage;
      } catch (err) {
        if (
          err instanceof BitbucketApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          forbidden(
            ctx,
            'bitbucket_token_invalid',
            'Bitbucket rejected the stored token. Please reconnect.'
          );
          return;
        }
        ctx.res.json(
          { error: 'bitbucket_api_failed', message: (err as Error).message },
          502
        );
        return;
      }
      repoCache.set(cacheKey, { at: now, payload: repos, hasNextPage });
    }

    const filtered = q
      ? repos.filter((r) => r.fullName.toLowerCase().includes(q))
      : repos;

    const body: BitbucketRepoListResponse = {
      repos: filtered,
      connectedAt: fresh.bitbucketRepoTokenUpdatedAt ?? null,
      page,
      hasNextPage,
    };
    ctx.res.json(body);
  });
}

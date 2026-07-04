import type { Engine } from '@web-deploy/shared-types';

/**
 * Static-site Dockerfile. Engine is accepted for API uniformity but ignored:
 * the output is plain files served by nginx — there's no JS runtime at serve
 * time. (Build-time engine selection could be added later for projects that
 * ship a deno/bun-based static-site generator, but that's an edge case.)
 */
export function staticDockerfile(_engine: Engine = 'node'): string {
  return `FROM nginx:1.27-alpine
COPY . /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
`;
}

import type { Engine } from '@web-deploy/shared-types';

/**
 * Elit Dockerfile. Engine accepted for uniformity but ignored: Elit apps
 * always build via `npx elit build` (node) and serve the resulting static
 * bundle via nginx. No runtime JS engine at serve time.
 */
export function elitDockerfile(_engine: Engine = 'node'): string {
  return `FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
RUN npx elit build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
`;
}

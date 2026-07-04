import type { Engine } from '@web-deploy/shared-types';

/**
 * Vite Dockerfile. Engine accepted for uniformity but ignored: the build is
 * always a node-based `npm run build` producing static files in /dist, served
 * by nginx. Runtime has no JS engine.
 */
export function viteDockerfile(_engine: Engine = 'node'): string {
  return `FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
`;
}

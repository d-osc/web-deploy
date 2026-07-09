import { defineConfig } from '@elitjs/config';
import { api } from './apps/control-plane/src/server.ts';
import { logsStreamEndpoints } from './apps/control-plane/src/routes/logs-stream.ts';
import { documentShell } from './apps/dashboard/src/document-shell.ts';

export default defineConfig({
  dev: {
    port: 4000,
    // Bind on all interfaces so k8s pods (k3d / Docker Desktop bridge
    // network) can reach the control plane via host.docker.internal:4000.
    // Default of localhost-only leaves pods with connection refused.
    host: '0.0.0.0',
    root: '.',
    open: false,
    logging: true,
    clients: [
      {
        root: './apps/dashboard',
        basePath: '/',
        ssr: () => documentShell(),
        api,
        // Cast around an internal WebSocket type collision inside elit's dist.
        ws: logsStreamEndpoints as unknown as never,
      },
    ],
  },
  build: [
    {
      entry: './apps/dashboard/src/main.ts',
      outDir: './apps/dashboard/dist',
      outFile: 'main.js',
      format: 'esm',
      sourcemap: true,
      // elit's `copy` doesn't handle directories (uses copyFileSync which
      // EPERMs on a dir). Put static assets at apps/dashboard/src/ and import
      // them, or wire up a separate copy step in scripts/ if we end up with
      // many. Skipping for now — public/ is empty.
    },
  ],
  preview: {
    root: './apps/dashboard/dist',
    port: 4173,
  },
});

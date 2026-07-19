/**
 * Go Dockerfile factory. Multi-stage: build in golang:1.22-alpine, run in
 * alpine:3.19. Final image is ~15-30 MB depending on binary size.
 *
 * Conventions:
 *   • The project root must contain `go.mod`. We run `go mod download` for
 *     deps, then `go build -o /out/app ./...` — the output binary name is
 *     always `app` regardless of the package's main module name. This is
 *     intentional: the runtime stage's CMD can be a fixed path.
 *   • CGO is disabled by default (CGO_ENABLED=0). Most web servers don't
 *     need cgo, and disabling it produces a statically-linked binary that
 *     runs unchanged on alpine (no glibc dependency). Override by adding
 *     `CGO_ENABLED=1` to the build env vars if needed.
 *
 * Procfile override: if /app/Procfile exists with a `web:` line, that runs
 * instead of the binary. Useful when the binary needs flags or a wrapper
 * script. Rarely needed — most Go servers bind a port from an env var.
 *
 * Port handling: Go's `http.ListenAndServe(":0", ...)` lets the OS pick a
 * port, but most apps hard-code `:8080` or read `$PORT`. The wrapper
 * detects whatever port the binary binds and socat-forwards 4000 → it.
 * Apps that read $PORT=4000 (our ENV default) bind 4000 directly with no
 * forwarding needed.
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeEntrypointLines } from './start-wrapper.ts';

export function goDockerfile(version: string = DEFAULT_ENGINE_VERSION.go): string {
  return `# ─── Build stage ──────────────────────────────────────────────────────
FROM ${engineImage('go', version, 'build')} AS builder

WORKDIR /src

# Cache deps separately from source so iteration on code doesn't re-download.
COPY go.mod go.sum* ./
RUN go mod download 2>/dev/null || true

COPY . .

# Build every main package in the module to /out/<dirname>. The CMD uses
# /out/app, so projects should put their main package at the repo root
# (the standard layout). Subdirectory mains (cmd/foo/main.go) build too
# but the entrypoint won't find them automatically — user must override
# via Procfile in that case.
RUN mkdir -p /out
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags='-s -w' -o /out/app . \\
    || CGO_ENABLED=0 GOOS=linux go build -ldflags='-s -w' -o /out/app ./cmd/... \\
    || (echo '[go] could not find main package. Put your main.go at the repo root, or at cmd/<name>/main.go' && exit 1)

# ─── Runtime stage ─────────────────────────────────────────────────────
FROM ${engineImage('go', version, 'runtime')}

# ca-certificates for HTTPS egress (every Go app needs this — the slim
# alpine image ships without CA bundle). socat for the port-forwarding
# wrapper. tzdata so time.Local works correctly across timezones.
WORKDIR /app
COPY --from=builder /out/app /app/app

${writeEntrypointLines()}

ENV PORT=4000
EXPOSE 4000

CMD ["/usr/local/bin/entrypoint.sh", "/app/app"]
`;
}

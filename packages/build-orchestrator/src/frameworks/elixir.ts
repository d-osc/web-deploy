/**
 * Elixir Dockerfile factory. Handles Phoenix, Plug (rack-equivalent), and
 * plain Mix scripts.
 *
 * Conventions:
 *   • `mix.exs` at the project root → `mix deps.get --only prod` then
 *     `mix compile`. Phoenix apps additionally need asset compilation
 *     (`mix assets.deploy`) — invoked when phx detected via mix.exs deps.
 *   • Default entrypoint runs `mix phx.server` if Phoenix is in the deps
 *     (detected via `grep phx mix.exs`); otherwise `mix run --no-halt`
 *     for plain OTP apps + supervisors.
 *
 * Procfile override takes precedence — useful for umbrella apps where
 * the entrypoint is a specific child app, or for running Distillery/
 * Elixir releases instead of `mix phx.server`.
 *
 * Image: `elixir:${version}-slim` (Debian). Slim over alpine because BEAM's
 * HiPE support + many NIFs (rustler-based ones, in particular) link
 * against glibc; alpine + musl produces segfaults in some NIFs.
 *
 * Port: Phoenix defaults to 4000 (`Phoenix.Endpoint`'s http config).
 * Plug apps reading `PORT` env var also land on 4000 thanks to our
 * ENV default. start-wrapper detects the listener either way; if it's
 * already 4000, no socat forwarding is needed.
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function elixirDockerfile(version: string = DEFAULT_ENGINE_VERSION.elixir): string {
  return `FROM elixir:${version}-slim

WORKDIR /app

# System deps: build-essential for native NIFs (rustler, fast_html, etc.),
# inotify-tools for Phoenix dev-mode (harmless in prod but ships in the
# base image too), git for mix deps from git URLs, curl + ca-certificates
# for HTTPS egress, socat for the port-forwarding wrapper.
# Node.js is needed for Phoenix asset compilation (esbuild/tailwind).
# We install the NodeSource repo because the elixir image is Debian-based
# and ships no Node by default.
RUN apt-get update && apt-get install -y --no-install-recommends \\
    build-essential git curl ca-certificates inotify-tools \\
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \\
    && apt-get install -y --no-install-recommends nodejs \\
    && rm -rf /var/lib/apt/lists/*

# Install hex+rebar (mix's package manager + the build tool for Erlang
# deps). The elixir image ships them but we re-fetch in case a slim
# variant dropped them.
RUN mix local.hex --force && mix local.rebar --force

ENV MIX_ENV=prod

# Cache deps separately from source. Copy mix.exs/mix.lock first.
COPY mix.exs mix.lock* ./
RUN if [ -f mix.exs ]; then \\
      mix deps.get --only prod; \\
      mix deps.compile; \\
    fi

COPY . .

# Phoenix asset compilation (only if Phoenix is in the deps). The
# \`mix phx.digest\` task produces minified+gzipped assets. If the project
# isn't a Phoenix app, this no-ops.
RUN if grep -q ':phoenix' mix.exs 2>/dev/null; then \\
      mix phx.digest; \\
    fi
RUN mix compile

# Port-forwarding wrapper + Procfile-aware entrypoint.
${installEntrypointLines('apt')}

# Phoenix reads PORT env var via config/runtime.exs convention. Plain
# Plug apps reading PORT also land on 4000. Anything else (hard-coded
# port in config) gets bridged by the wrapper.
ENV PORT=4000
EXPOSE 4000

# Default start chain:
#   1. mix phx.server  (Phoenix apps — detected by :phoenix dep)
#   2. mix run --no-halt  (OTP supervisors, plain Mix apps)
CMD ["/usr/local/bin/entrypoint.sh", \\
     "sh", "-c", \\
     "if grep -q ':phoenix' mix.exs 2>/dev/null; then " \\
     "  exec mix phx.server; " \\
     "else " \\
     "  exec mix run --no-halt; " \\
     "fi"]
`;
}

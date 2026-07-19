ARG ENGINE_VERSION=1.17
FROM elixir:${ENGINE_VERSION}-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential git curl ca-certificates inotify-tools socat \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/* \
    && mix local.hex --force \
    && mix local.rebar --force
ENV MIX_ENV=prod


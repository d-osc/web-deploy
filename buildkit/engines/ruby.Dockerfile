ARG ENGINE_VERSION=3.3
FROM ruby:${ENGINE_VERSION}-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential git curl ca-certificates libpq-dev socat tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && gem install --no-document puma rack


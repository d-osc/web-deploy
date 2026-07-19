# Tier 1: shared Bun engine image. App source is added only by the generated
# deployment Dockerfile (tier 2).
ARG ENGINE_VERSION=1
FROM oven/bun:${ENGINE_VERSION}-alpine

RUN apk add --no-cache ca-certificates git socat


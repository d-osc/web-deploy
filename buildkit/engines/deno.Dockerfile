# Tier 1: shared Deno engine image. App source is added only by the generated
# deployment Dockerfile (tier 2).
# Docker Hub does not publish a floating `denoland/deno:2` tag. The platform
# keeps the user-facing/internal tag as `2`, while the publisher maps it to a
# concrete upstream 2.x release through UPSTREAM_TAG.
ARG UPSTREAM_TAG=alpine-2.9.3
FROM denoland/deno:${UPSTREAM_TAG}

USER root
RUN apk add --no-cache ca-certificates git socat

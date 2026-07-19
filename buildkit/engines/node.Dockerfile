# Tier 1: shared Node.js engine image. App source is added only by the
# generated deployment Dockerfile (tier 2).
ARG ENGINE_VERSION=22
FROM node:${ENGINE_VERSION}-alpine

RUN apk add --no-cache ca-certificates git socat


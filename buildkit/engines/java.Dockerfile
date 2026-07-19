ARG ENGINE_VERSION=21
FROM maven:3.9-eclipse-temurin-${ENGINE_VERSION} AS build

FROM eclipse-temurin:${ENGINE_VERSION}-jre-jammy AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends socat curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*


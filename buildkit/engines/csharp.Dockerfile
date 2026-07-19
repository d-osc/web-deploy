ARG ENGINE_VERSION=8.0
FROM mcr.microsoft.com/dotnet/sdk:${ENGINE_VERSION} AS build

FROM mcr.microsoft.com/dotnet/aspnet:${ENGINE_VERSION} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends socat curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*


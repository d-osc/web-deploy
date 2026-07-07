/**
 * C# / .NET Dockerfile factory. Multi-stage: build with the .NET 8 SDK, run
 * on the ASP.NET 8 runtime.
 *
 * Conventions:
 *   • Project files (*.csproj) at the repo root → `dotnet publish -c Release
 *     -o /out`. The project's main assembly becomes /out/<name>.dll.
 *   • Solution files (*.sln) at the root → build the solution, find the
 *     entry-point project automatically.
 *   • The runtime stage's CMD runs `dotnet /out/app.dll` — but the project
 *     name rarely matches "app", so the build stage renames the output DLL
 *     to /out/app.dll unconditionally.
 *
 * Procfile override takes precedence for special entry points (e.g. self-
 * contained EXEs, Workers, Blazor).
 *
 * Image: mcr.microsoft.com/dotnet/aspnet:8.0 (~190 MB) for runtime. SDK
 * stage is heavier (~700 MB) but discarded.
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function csharpDockerfile(version: string = DEFAULT_ENGINE_VERSION.csharp): string {
  return `# ─── Build stage ──────────────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/sdk:${version} AS builder

WORKDIR /src

# Restore deps first for layer caching. Resolve the project file(s) — when
# a solution exists, restore that; otherwise find csproj at root.
COPY *.sln *.csproj ./
RUN if ls *.sln >/dev/null 2>&1; then \\
      dotnet restore; \\
    elif ls *.csproj >/dev/null 2>&1; then \\
      dotnet restore; \\
    fi

COPY . .

# Publish Release configuration. Output goes to /out — deterministic path
# regardless of project name. Use --no-restore (deps restored above) and
# -p:UseAppHost=false to skip the native launcher (we use \`dotnet app.dll\`
# to start, no need for the .exe shim).
RUN mkdir -p /out \\
    && if ls *.sln >/dev/null 2>&1; then \\
         dotnet publish -c Release -o /out --no-restore -p:UseAppHost=false; \\
       elif ls *.csproj >/dev/null 2>&1; then \\
         dotnet publish -c Release -o /out --no-restore -p:UseAppHost=false; \\
       else \\
         echo '[csharp] No .sln or .csproj found at repo root.' && exit 1; \\
       fi

# Find the entry-point DLL (the one matching a *.csproj name, not deps)
# and rename to app.dll so the runtime CMD has a fixed target.
RUN RUNTIME_DLL=$(find /out -maxdepth 1 -name '*.dll' ! -name 'System.*' ! -name 'Microsoft.*' | head -n1); \\
    if [ -n "\\$RUNTIME_DLL" ]; then \\
      cp "\\$RUNTIME_DLL" /out/app.dll; \\
    fi

# ─── Runtime stage ─────────────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:${version}

# socat for port-forwarding wrapper. ca-certificates already in the base.
RUN apt-get update && apt-get install -y --no-install-recommends socat curl \\
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /out /app

${installEntrypointLines('apt')}

# .NET respects ASPNETCORE_URLS — we set it to a port the wrapper detects.
# Defaults to 8080 (Temurin default), wrapper bridges to 4000.
ENV ASPNETCORE_URLS=http://0.0.0.0:\${PORT:-8080}
ENV ASPNETCORE_ENVIRONMENT=Production
ENV PORT=4000
EXPOSE 4000

CMD ["/usr/local/bin/entrypoint.sh", \\
     "sh", "-c", \\
     "if [ -f /app/app.dll ]; then " \\
     "  exec dotnet /app/app.dll; " \\
     "else " \\
     "  echo '[csharp] app.dll not found in /app. Did publish produce output?'; exit 1; " \\
     "fi"]
`;
}

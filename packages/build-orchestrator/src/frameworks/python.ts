/**
 * Python Dockerfile factory. Handles the three common Python app shapes:
 *
 *   1. WSGI app (Flask, Django, classic Pyramid): expose `application`
 *      callable in `app.py` / `wsgi.py`. Run via gunicorn.
 *   2. ASGI app (FastAPI, Starlette, modern Django): expose `app` callable
 *      in `app.py` / `asgi.py`. Run via uvicorn.
 *   3. Standalone script (`main.py` / `app.py` with `if __name__ == '__main__'`
 *      server bootstrap). Run directly with python.
 *
 * Procfile override takes precedence — if the project ships a Procfile with
 * a `web:` line, that's what runs. Otherwise the entrypoint tries each
 * pattern in order: gunicorn app:application → uvicorn app:app →
 * python main.py → python app.py.
 *
 * Deps: requirements.txt is the canonical install source (most projects).
 * Pipfile / pyproject.toml are also supported — we use pip-tools-ish
 * detection (Pipfile → pipenv lock --requirements; pyproject.toml →
 * `pip install .`). v1 keeps it simple: install requirements.txt if present,
 * else `pip install .` if pyproject.toml present, else nothing.
 *
 * Image: `python:${version}-slim` (Debian bookworm). Stays under 200 MB with
 * socat + gunicorn + uvicorn layered in. Slim variant over alpine because
 * Python wheels against alpine musl often need rebuilds (no manylinux
 * wheels for musl).
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function pythonDockerfile(version: string = DEFAULT_ENGINE_VERSION.python): string {
  return `FROM python:${version}-slim

# Working dir matches the universal convention — kaniko's build context is
# /workspace, and the build job's init container lifts the strip-prefixed
# files there before invoking kaniko.
WORKDIR /app

# System deps: socat for the port-forwarding wrapper. Git for any pip
# packages that pull source from git URLs (common for private org tools).
# gcc + python3-dev for source-dist installs that need a C compiler (e.g.
# psycopg2 source, numpy on edge cases). Keep --no-install-recommends so
# the image doesn't bloat with optional apt deps.
RUN apt-get update && apt-get install -y --no-install-recommends \\
    socat git gcc g++ python3-dev libpq-dev curl ca-certificates \\
    && rm -rf /var/lib/apt/lists/*

# Python deps. requirements.txt is canonical. Pipfile/pyproject support
# is a thin layer on top — pip-tools / poetry / pipenv handle their own
# resolution; for v1 we only consume requirements.txt directly.
COPY requirements.txt pyproject.toml Pipfile* ./
RUN if [ -f requirements.txt ]; then \\
      pip install --no-cache-dir -r requirements.txt; \\
    elif [ -f pyproject.toml ]; then \\
      pip install --no-cache-dir .; \\
    fi

# Common WSGI/ASGI servers. Install even when not in requirements.txt so
# the default entrypoint (gunicorn/uvicorn) is available without the user
# having to remember to add them. No-op if already satisfied.
RUN pip install --no-cache-dir gunicorn uvicorn[standard] || true

COPY . .

# Port-forwarding wrapper + Procfile-aware entrypoint.
${installEntrypointLines('apt')}

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV PORT=4000
EXPOSE 4000

# Default start chain (overridden by Procfile's web: line if present):
#   1. gunicorn on app:application (Flask/Django WSGI convention)
#   2. uvicorn on app:app        (FastAPI/Starlette ASGI convention)
#   3. python main.py            (standalone script)
#   4. python app.py             (alternative standalone)
# Each branch sets PORT so the wrapper's auto-detection typically finds
# 8000 (gunicorn default) or 8000 (uvicorn) — the wrapper bridges to 4000.
CMD ["/usr/local/bin/entrypoint.sh", \\
     "sh", "-c", \\
     "if command -v gunicorn >/dev/null && [ -f app.py ] && grep -q application app.py; then " \\
     "  exec gunicorn --bind 0.0.0.0:\${PORT:-8000} app:application; " \\
     "elif command -v uvicorn >/dev/null && [ -f app.py ] && grep -q '^app = ' app.py; then " \\
     "  exec uvicorn app:app --host 0.0.0.0 --port \${PORT:-8000}; " \\
     "elif [ -f main.py ]; then " \\
     "  exec python main.py; " \\
     "elif [ -f app.py ]; then " \\
     "  exec python app.py; " \\
     "else " \\
     "  echo '[python] No entrypoint found. Add app.py with application/app callable, or main.py, or a Procfile.'; exit 1; " \\
     "fi"]
`;
}

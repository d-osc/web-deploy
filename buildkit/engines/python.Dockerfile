ARG ENGINE_VERSION=3.12
FROM python:${ENGINE_VERSION}-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    socat git gcc g++ python3-dev libpq-dev curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir gunicorn 'uvicorn[standard]'


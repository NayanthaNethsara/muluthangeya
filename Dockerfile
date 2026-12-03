FROM node:22-slim AS frontend-builder

WORKDIR /src/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
ENV NEXT_PUBLIC_API_BASE_URL=/api
RUN npm run build


FROM python:3.12-slim AS runtime

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/
COPY --from=node:22-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=caddy:2-alpine /usr/bin/caddy /usr/bin/caddy

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev
COPY backend/app ./app

WORKDIR /app/frontend
COPY --from=frontend-builder /src/frontend/.next/standalone ./
COPY --from=frontend-builder /src/frontend/.next/static ./.next/static
COPY --from=frontend-builder /src/frontend/public ./public

WORKDIR /app
COPY deploy/Caddyfile deploy/entrypoint.sh /app/deploy/
RUN chmod +x /app/deploy/entrypoint.sh \
    && mkdir -p /app/data/audio /app/data/caddy

ENV DATABASE_PATH=/app/data/muluthangeya.db \
    CHECKPOINT_DB_PATH=/app/data/checkpoints.db \
    LOCAL_AUDIO_DIR=/app/data/audio \
    PUBLIC_API_BASE_URL=/ \
    SITE_ADDRESS=:8080

VOLUME ["/app/data"]

EXPOSE 80 443 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=5 \
    CMD ["uv", "--directory", "/app/backend", "run", "--no-dev", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"]

CMD ["/app/deploy/entrypoint.sh"]

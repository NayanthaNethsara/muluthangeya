#!/bin/sh
set -eu

mkdir -p /app/data/audio /app/data/caddy

export XDG_DATA_HOME=/app/data/caddy
export XDG_CONFIG_HOME=/app/data/caddy

cd /app/backend
uv run --no-dev uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 &
BACKEND_PID=$!

cd /app/frontend
HOSTNAME=127.0.0.1 PORT=3000 node server.js &
FRONTEND_PID=$!

caddy run --config /app/deploy/Caddyfile --adapter caddyfile &
CADDY_PID=$!

cleanup() {
  kill "$BACKEND_PID" "$FRONTEND_PID" "$CADDY_PID" 2>/dev/null || true
  wait "$BACKEND_PID" "$FRONTEND_PID" "$CADDY_PID" 2>/dev/null || true
}

trap 'cleanup; exit 0' INT TERM

while kill -0 "$BACKEND_PID" 2>/dev/null && kill -0 "$FRONTEND_PID" 2>/dev/null && kill -0 "$CADDY_PID" 2>/dev/null; do
  sleep 2
done

cleanup
exit 1

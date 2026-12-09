#!/bin/sh
set -eu

echo "[entrypoint] Running database migrations (alembic upgrade head)..."
attempt=1
max_attempts=10
until alembic upgrade head; do
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "[entrypoint] ERROR: alembic upgrade head failed after ${max_attempts} attempts."
    exit 1
  fi
  echo "[entrypoint] Database not ready yet (attempt ${attempt}/${max_attempts}), retrying in 2s..."
  attempt=$((attempt + 1))
  sleep 2
done

PORT="${PORT:-3000}"
echo "[entrypoint] Starting Uvicorn on 0.0.0.0:${PORT}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT}"

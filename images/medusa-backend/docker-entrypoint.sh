#!/bin/sh
set -e

echo "=== Medusa Backend Entrypoint ==="
echo "DATABASE_URL: ${DATABASE_URL:-(not set)}"
echo "REDIS_URL: ${REDIS_URL:-(not set)}"

# Extract host:port from URLs using Node.js (built-in, no external deps)
PG_HOST=$(node -e "const u=new URL(process.env.DATABASE_URL.replace(/^postgres:/, 'http:')); console.log(u.hostname)")
PG_PORT=$(node -e "const u=new URL(process.env.DATABASE_URL.replace(/^postgres:/, 'http:')); console.log(u.port || '5432')")
REDIS_HOST=$(node -e "const u=new URL(process.env.REDIS_URL); console.log(u.hostname)")
REDIS_PORT=$(node -e "const u=new URL(process.env.REDIS_URL); console.log(u.port || '6379')")

# Wait for PostgreSQL TCP connectivity
echo "Waiting for PostgreSQL at ${PG_HOST}:${PG_PORT}..."
until node -e "
  const net = require('net');
  const s = net.createConnection(${PG_PORT}, '${PG_HOST}');
  s.on('connect', () => { s.destroy(); process.exit(0); });
  s.on('error', (e) => { console.error(e); process.exit(1); });
  setTimeout(() => { console.error('Timeout'); process.exit(1); }, 5000);
"; do
  echo "  PostgreSQL not ready, retrying in 3s..."
  sleep 3
done
echo "PostgreSQL is ready!"

# Wait for Redis TCP connectivity
echo "Waiting for Redis at ${REDIS_HOST}:${REDIS_PORT}..."
until node -e "
  const net = require('net');
  const s = net.createConnection(${REDIS_PORT}, '${REDIS_HOST}');
  s.on('connect', () => { s.destroy(); process.exit(0); });
  s.on('error', (e) => { console.error(e); process.exit(1); });
  setTimeout(() => { console.error('Timeout'); process.exit(1); }, 5000);
"; do
  echo "  Redis not ready, retrying in 3s..."
  sleep 3
done
echo "Redis is ready!"

# Run migrations
echo "Running database migrations..."
npx medusa migrations run || {
  echo "Migrations failed, but continuing..."
}

# ─── Idempotent Template-Based Seeding ───
# Seed only once per database — use a marker file on the persistent volume.
# /app/data is mounted as a PVC; seed templates bundled at /app/seed-data/
# SEED_TEMPLATE env var selects which template to use (default: "default")
SEED_MARKER="/app/data/.seeded"
TEMPLATE="${SEED_TEMPLATE:-default}"
SEED_FILE="/app/seed-data/${TEMPLATE}-seed.json"

# Fallback to default if the chosen template doesn't exist
if [ ! -f "$SEED_FILE" ]; then
  echo "Template '${TEMPLATE}' not found, falling back to default."
  SEED_FILE="/app/seed-data/default-seed.json"
fi

# Copy selected seed into the PVC data dir for medusa to use
if [ ! -f /app/data/seed.json ] && [ -f "$SEED_FILE" ]; then
  cp "$SEED_FILE" /app/data/seed.json
  echo "Copied ${TEMPLATE} seed template into data volume."
fi

if [ ! -f "$SEED_MARKER" ]; then
  echo "First boot detected — seeding database with template '${TEMPLATE}'..."
  if npx medusa seed -f /app/data/seed.json; then
    touch "$SEED_MARKER"
    echo "Seeding completed successfully."
  else
    echo "WARNING: Seeding failed. Will retry on next restart."
  fi
else
  echo "Database already seeded (marker found). Skipping seed."
fi

# Start Medusa
echo "Starting Medusa server..."
exec npx medusa start

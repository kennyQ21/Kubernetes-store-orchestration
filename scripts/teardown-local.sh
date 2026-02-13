#!/usr/bin/env bash
# ──────────────────────────────────────────────────
# teardown-local.sh — Remove the Kind cluster and
#   all resources cleanly.
# ──────────────────────────────────────────────────
set -euo pipefail

CLUSTER_NAME="store-platform"

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

log() { echo -e "${GREEN}[INFO]${NC}  $*"; }

if kind get clusters 2>/dev/null | grep -q "^${CLUSTER_NAME}$"; then
  log "Deleting Kind cluster '${CLUSTER_NAME}'..."
  kind delete cluster --name "${CLUSTER_NAME}"
  log "Cluster deleted."
else
  log "Cluster '${CLUSTER_NAME}' does not exist."
fi

# Clean up docker images if desired
echo ""
echo "Optionally remove built images:"
echo "  docker rmi medusa-backend:latest medusa-storefront:latest platform-backend:latest platform-dashboard:latest"

#!/usr/bin/env bash
# ──────────────────────────────────────────────────
# setup-prod.sh — Deploy on a production VPS with k3s
# ──────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC}  $*"; }
err()  { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Usage: $0 <base-domain>"
  echo "  e.g. $0 urumi.ai"
  exit 1
fi

# ─── Pre-checks ─────────────────────────────────────
command -v kubectl >/dev/null || err "kubectl is required"
command -v helm    >/dev/null || err "helm is required"

# ─── 1. Install k3s if not present ──────────────────
if ! command -v k3s &>/dev/null; then
  log "Installing k3s..."
  curl -sfL https://get.k3s.io | sh -
  mkdir -p ~/.kube
  sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
  sudo chown "$(id -u):$(id -g)" ~/.kube/config
  export KUBECONFIG=~/.kube/config
else
  log "k3s already installed."
  export KUBECONFIG=${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}
fi

kubectl get nodes || err "Cannot connect to k3s cluster"

# ─── 2. Install Ingress-Nginx (k3s uses Traefik by default) ──
log "Installing ingress-nginx..."
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx 2>/dev/null || true
helm repo update
helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  --namespace ingress-nginx \
  --create-namespace \
  --set controller.publishService.enabled=true \
  --wait

# ─── 3. Build & push images (or build locally) ──────
log "Building Docker images..."
docker build -t medusa-backend:latest     "${ROOT_DIR}/images/medusa-backend"
docker build -t medusa-storefront:latest  "${ROOT_DIR}/images/medusa-storefront"

mkdir -p "${ROOT_DIR}/backend/charts-copy"
cp -r "${ROOT_DIR}/charts/"* "${ROOT_DIR}/backend/charts-copy/"
docker build -t platform-backend:latest   "${ROOT_DIR}/backend"
rm -rf "${ROOT_DIR}/backend/charts-copy"

cd "${ROOT_DIR}/dashboard" && npm install && npm run build
docker build -t platform-dashboard:latest "${ROOT_DIR}/dashboard"

# For k3s: import images into containerd
log "Importing images into k3s containerd..."
for img in medusa-backend:latest medusa-storefront:latest platform-backend:latest platform-dashboard:latest; do
  docker save "$img" | sudo k3s ctr images import -
done

# ─── 4. Deploy platform ─────────────────────────────
log "Deploying store-platform to k3s..."
helm upgrade --install store-platform \
  "${ROOT_DIR}/charts/store-platform" \
  --namespace store-platform \
  --create-namespace \
  --values "${ROOT_DIR}/charts/store-platform/values-prod.yaml" \
  --set baseDomain="${DOMAIN}" \
  --set ingress.domain="platform.${DOMAIN}" \
  --wait \
  --timeout 180s

# ─── 5. Optional: cert-manager for TLS ──────────────
log "Installing cert-manager for TLS..."
helm repo add jetstack https://charts.jetstack.io 2>/dev/null || true
helm repo update
helm upgrade --install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --set installCRDs=true \
  --wait || warn "cert-manager install failed, TLS not available"

# ─── 6. Summary ─────────────────────────────────────
log ""
log "═════════════════════════════════════════════"
log "  Store Platform deployed on VPS!"
log "═════════════════════════════════════════════"
log ""
log "  Dashboard:  https://platform.${DOMAIN}"
log "  API:        https://platform.${DOMAIN}/api/health"
log ""
log "  DNS Setup Required:"
log "    *.${DOMAIN}  →  <VPS-IP>"
log ""
log "  Or for individual stores:"
log "    platform.${DOMAIN}           →  <VPS-IP>"
log "    <store>-store.${DOMAIN}     →  <VPS-IP>"
log "    <store>-admin.${DOMAIN}     →  <VPS-IP>"
log "═════════════════════════════════════════════"

#!/usr/bin/env bash
# ──────────────────────────────────────────────────
# setup-local.sh — Bootstrap a local Kind cluster
#   with ingress-nginx and deploy the platform.
# ──────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
CLUSTER_NAME="store-platform"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC}  $*"; }
err()  { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

# ─── Pre-checks ─────────────────────────────────────
command -v docker  >/dev/null || err "docker is required"
command -v kind    >/dev/null || err "kind is required (brew install kind)"
command -v kubectl >/dev/null || err "kubectl is required"
command -v helm    >/dev/null || err "helm is required (brew install helm)"

# ─── 1. Create Kind cluster ─────────────────────────
if kind get clusters 2>/dev/null | grep -q "^${CLUSTER_NAME}$"; then
  log "Kind cluster '${CLUSTER_NAME}' already exists."
else
  log "Creating Kind cluster '${CLUSTER_NAME}'..."
  cat <<EOF | kind create cluster --name "${CLUSTER_NAME}" --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
    kubeadmConfigPatches:
      - |
        kind: InitConfiguration
        nodeRegistration:
          kubeletExtraArgs:
            node-labels: "ingress-ready=true"
    extraPortMappings:
      - containerPort: 80
        hostPort: 80
        protocol: TCP
      - containerPort: 443
        hostPort: 443
        protocol: TCP
  - role: worker
  - role: worker
EOF
fi

kubectl cluster-info --context "kind-${CLUSTER_NAME}" || err "Cannot connect to cluster"
log "Cluster is ready."

# ─── 2. Install Ingress-Nginx ────────────────────────
log "Installing ingress-nginx..."
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml

log "Waiting for ingress controller to be ready..."
kubectl wait --namespace ingress-nginx \
  --for=condition=ready pod \
  --selector=app.kubernetes.io/component=controller \
  --timeout=120s || warn "Ingress controller not ready yet, continuing..."

# ─── 3. Build Docker images ─────────────────────────
log "Building Docker images..."

log "  Building medusa-backend..."
docker build -t medusa-backend:latest "${ROOT_DIR}/images/medusa-backend"

log "  Building medusa-storefront..."
docker build -t medusa-storefront:latest "${ROOT_DIR}/images/medusa-storefront"

log "  Building platform-backend..."
# Copy charts into backend context for in-cluster use
mkdir -p "${ROOT_DIR}/backend/charts-copy"
cp -r "${ROOT_DIR}/charts/"* "${ROOT_DIR}/backend/charts-copy/" 2>/dev/null || true
docker build -t platform-backend:latest "${ROOT_DIR}/backend"
rm -rf "${ROOT_DIR}/backend/charts-copy"

log "  Building platform-dashboard..."
cd "${ROOT_DIR}/dashboard" && npm install && npm run build
docker build -t platform-dashboard:latest "${ROOT_DIR}/dashboard"

# ─── 4. Load images into Kind ───────────────────────
log "Loading images into Kind cluster..."
kind load docker-image medusa-backend:latest      --name "${CLUSTER_NAME}"
kind load docker-image medusa-storefront:latest    --name "${CLUSTER_NAME}"
kind load docker-image platform-backend:latest     --name "${CLUSTER_NAME}"
kind load docker-image platform-dashboard:latest   --name "${CLUSTER_NAME}"

# ─── 5. Deploy platform via Helm ────────────────────
log "Deploying store-platform..."
helm upgrade --install store-platform \
  "${ROOT_DIR}/charts/store-platform" \
  --namespace store-platform \
  --create-namespace \
  --values "${ROOT_DIR}/charts/store-platform/values-local.yaml" \
  --wait \
  --timeout 180s

# ─── 6. Summary ─────────────────────────────────────
log ""
log "═════════════════════════════════════════════"
log "  Store Platform deployed successfully!"
log "═════════════════════════════════════════════"
log ""
log "  Dashboard:  http://platform.localhost"
log "  API:        http://platform.localhost/api/health"
log "  API Docs:   http://platform.localhost/api/docs"
log ""
log "  Add to /etc/hosts if not using dnsmasq:"
log "    127.0.0.1 platform.localhost"
log ""
log "  To create a store:"
log "    curl -X POST http://platform.localhost/api/stores \\"
log "      -H 'Content-Type: application/json' \\"
log "      -d '{\"name\": \"My First Store\", \"engine\": \"medusa\"}'"
log ""
log "  After provisioning, the store will be available at:"
log "    Storefront:  http://my-first-store-store.localhost"
log "    Admin:       http://my-first-store-admin.localhost"
log "═════════════════════════════════════════════"

# Store Provisioning Platform

A **multi-tenant SaaS control plane** that provisions fully-isolated ecommerce stores (MedusaJS) on Kubernetes using Helm charts. Each store gets its own namespace with dedicated PostgreSQL, Redis, Medusa backend, storefront, and an embedded admin panel — completely isolated from other stores via ResourceQuota, LimitRange, and NetworkPolicy.

Built as a **local-to-production-ready** system: the same Helm charts run on **Kind** (local) and **k3s** (VPS) with only values-file changes.

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                     Kind (local) / k3s (VPS) Cluster                 │
│                                                                      │
│  ┌─────────── Platform (runs outside cluster) ───────────────────┐   │
│  │  React Dashboard (:3000) → FastAPI API (:8000) → PostgreSQL   │   │
│  │       (Vite + Tailwind)     (uvicorn + async)    (platform DB)│   │
│  └────────────────────────────────┬──────────────────────────────┘   │
│                                   │                                   │
│            helm upgrade --install / kubectl create namespace          │
│                                   │                                   │
│  ┌──── store-my-shop namespace ───┼──────────────────────────────┐   │
│  │  ResourceQuota │ LimitRange │ NetworkPolicy (deny-by-default) │   │
│  │                                                                │   │
│  │  ┌────────────┐ ┌──────────────┐ ┌──────────┐ ┌───────────┐  │   │
│  │  │ Storefront  │ │ Medusa       │ │PostgreSQL│ │ Redis     │  │   │
│  │  │ (nginx)     │ │ Backend      │ │ 15-alpine│ │ 7-alpine  │  │   │
│  │  │ + Admin     │ │ (port 9000)  │ │(Stateful │ │           │  │   │
│  │  │   Panel     │ │ + Seed Data  │ │  Set)    │ │           │  │   │
│  │  └────────────┘ └──────────────┘ └──────────┘ └───────────┘  │   │
│  │         │               │                                      │   │
│  │         │   Ingress routes: /store, /admin, /health → medusa  │   │
│  │         │                   / → storefront (+ /panel.html)    │   │
│  └─────────┼─────────────────────────────────────────────────────┘   │
│            │                                                          │
│  ┌──── store-another namespace ──────────────────────────────────┐   │
│  │    ...same isolated stack...                                   │   │
│  └────────────────────────────────────────────────────────────────┘   │
│                                                                      │
│  ┌── ingress-nginx ──────────────────────────────────────────────┐   │
│  │  <slug>-store.localhost → storefront + medusa (same-origin)   │   │
│  │  <slug>-admin.localhost → medusa backend (API-only)           │   │
│  └───────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Dashboard | React 18 + Vite 5 + Tailwind CSS 3 | Fast dev, smart polling, template picker UI |
| Backend API | FastAPI (Python 3.12) | Async K8s/Helm calls, Pydantic validation, auto Swagger docs |
| Platform DB | PostgreSQL 15 | Source of truth for store metadata (status, URLs, templates) |
| Orchestration | Helm v3 (v4.1.1 tested) | Templated multi-store deploys, `upgrade --install` idempotency |
| Local Cluster | Kind 0.31+ | Best for local K8s; single-node with ingress port mappings |
| Prod Cluster | k3s | Lightweight single-binary K8s for VPS deployment |
| Networking | Ingress-Nginx | Host-based routing; same-origin API proxying per store |
| Store Engine | MedusaJS 1.20.6 | Headless commerce with admin API, seed templates |
| Storefront | Vanilla JS + Nginx | 2MB image, full cart→checkout→order flow |
| Admin Panel | Embedded HTML (/panel.html) | Same-origin, JWT auth, products/orders/customers/settings |
| Store Engine | WooCommerce | Architecture-ready, chart stubbed (pluggable for Round 2) |

---

## Prerequisites

| Tool | Install | Minimum Version |
|---|---|---|
| Docker | `brew install --cask docker` | 20+ |
| Kind | `brew install kind` | 0.20+ |
| kubectl | `brew install kubectl` | 1.28+ |
| Helm | `brew install helm` | 3.x / 4.x |
| Node.js | `brew install node` | 18+ |
| Python | `brew install python@3.12` | 3.10+ |
| PostgreSQL | `brew install postgresql@15` | 15+ (for platform DB) |

---

## Local Setup (Kind)

### Option A: One-command bootstrap

```bash
./scripts/setup-local.sh
```

This script creates the Kind cluster, installs ingress-nginx, builds all Docker images, loads them into Kind, and deploys the platform Helm chart.

### Option B: Step-by-step manual setup

#### 1. Create the Kind cluster

```bash
kind create cluster --name store-platform --config kind-config.yaml
```

The [kind-config.yaml](kind-config.yaml) maps host ports 80/443 to the cluster for ingress.

#### 2. Install ingress-nginx

```bash
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml
kubectl wait --namespace ingress-nginx \
  --for=condition=ready pod \
  --selector=app.kubernetes.io/component=controller \
  --timeout=120s
```

#### 3. Build Docker images

```bash
docker build -t medusa-backend:latest   images/medusa-backend/
docker build -t medusa-storefront:latest images/medusa-storefront/
```

#### 4. Load images into Kind

```bash
kind load docker-image medusa-backend:latest   --name store-platform
kind load docker-image medusa-storefront:latest --name store-platform
```

#### 5. Set up the platform database

```bash
# Create the platform PostgreSQL database (runs locally, not in K8s)
createuser -s platform 2>/dev/null || true
createdb -O platform platform 2>/dev/null || true
```

#### 6. Start the backend API

```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The FastAPI backend starts at `http://localhost:8000`. Swagger docs at `http://localhost:8000/api/docs`.

#### 7. Start the dashboard

```bash
cd dashboard
npm install
npm run dev
```

The React dashboard starts at `http://localhost:3000`.

### DNS Setup (required)

Add to `/etc/hosts`:

```
127.0.0.1 platform.localhost
```

For **each store** you create (e.g., store named "Mojo Coffee" → slug `mojo-coffee`):

```
127.0.0.1 mojo-coffee-store.localhost mojo-coffee-admin.localhost
```

> **Note**: The slug is derived from the store name: lowercased, non-alphanumeric characters replaced with hyphens, max 60 chars.

### Verify setup

```bash
# Cluster running?
kubectl cluster-info --context kind-store-platform

# Ingress ready?
kubectl get pods -n ingress-nginx

# Backend healthy?
curl http://localhost:8000/api/health

# Dashboard?
open http://localhost:3000
```

---

## VPS / Production Setup (k3s)

### One-command deploy

```bash
# On your VPS (pass your domain):
./scripts/setup-prod.sh urumi.ai
```

This script:
1. Installs k3s if not present (disables Traefik)
2. Installs ingress-nginx controller
3. Builds and imports images into k3s containerd
4. Deploys the platform via Helm with production values
5. Installs cert-manager for automatic TLS certificates

### What changes via Helm values

| Setting | Local ([values-local.yaml](charts/medusa-store/values-local.yaml)) | Prod ([values-prod.yaml](charts/medusa-store/values-prod.yaml)) |
|---|---|---|
| Domain | `localhost` | `urumi.ai` (custom) |
| TLS | Disabled | Enabled (cert-manager + Let's Encrypt) |
| Image pull | `Never` (pre-loaded into Kind) | `Always` (from registry) |
| Storage class | `standard` (Kind default) | `local-path` (k3s default) |
| Replicas | 1 | 2+ |
| Resource limits | Dev-friendly (200m-500m CPU) | Production (500m-2 CPU) |
| PVC sizes | 256Mi-2Gi | 1Gi-10Gi |

### DNS (production)

Set up a **wildcard DNS** record pointing to your VPS:

```
*.urumi.ai  →  <VPS-IP>
```

This lets all store subdomains (e.g., `mojo-coffee-store.urumi.ai`) resolve automatically.

---

## How to Create a Store & Place an Order

### 1. Create a store via Dashboard

1. Open `http://localhost:3000`
2. Click **"Create Store"**
3. Enter a name (e.g., "Mojo Coffee")
4. Select engine: **MedusaJS** (WooCommerce is architecture-ready but stubbed)
5. Pick a **seed template**:
   - **Default** — T-Shirt ($19.99), Hoodie ($39.99), Mug ($12.99)
   - **Electronics** — Headphones ($79.99), Keyboard ($149.99), USB-C Hub ($49.99)
   - **Fashion** — T-Shirt ($29.99), Jeans ($59.99), Sneakers ($89.99)
6. Click **"Create Store"**
7. Watch the status change: **Provisioning → Ready** (takes ~60-90 seconds)

### 2. Create a store via API

```bash
curl -X POST http://localhost:8000/api/stores \
  -H 'Content-Type: application/json' \
  -d '{"name": "Mojo Coffee", "engine": "medusa", "template": "electronics"}'
```

### 3. Add DNS entries for the new store

```bash
# Replace 'mojo-coffee' with your store's slug
echo '127.0.0.1 mojo-coffee-store.localhost mojo-coffee-admin.localhost' | sudo tee -a /etc/hosts
```

### 4. Browse the storefront

Open `http://mojo-coffee-store.localhost` — you'll see the products from your chosen seed template.

### 5. Place an order (full end-to-end flow)

1. On the storefront, select a product variant from the dropdown
2. Click **"Add to Cart"**
3. Click the **Cart** button (top-right)
4. Click **"Proceed to Checkout"**
5. Fill in shipping info (test data is pre-filled)
6. Click **"Complete Order (Manual Payment)"**
7. See order confirmation with the order ID ✅

### 6. Verify the order in the Admin Panel

1. Open `http://mojo-coffee-store.localhost/panel.html`
2. Login with: `admin@medusa-test.com` / `supersecret`
3. The **Orders** page opens by default — your order should appear there
4. Click an order row to see full details (items, shipping address, totals)

The admin panel also shows:
- **Dashboard** — product count, order count, customer count, store status
- **Products** — list all products, create new ones
- **Customers** — list all registered customers
- **Settings** — store name, currencies, regions

### 7. Delete a store

Via API:
```bash
curl -X DELETE http://localhost:8000/api/stores/<store-id>
```

Or click the **Delete** button on the store card in the dashboard. The platform will:
1. Run `helm uninstall` to remove all Helm-managed resources
2. Delete the namespace (cascade-deletes everything)
3. Remove the store record from the platform database

---

## Project Structure

```
Store_provisioning_platform/
├── backend/                        # FastAPI backend (Python 3.12)
│   ├── app/
│   │   ├── main.py                # App entrypoint, CORS, lifespan hooks
│   │   ├── config.py             # Pydantic settings (env-driven)
│   │   ├── database.py           # Async SQLAlchemy + asyncpg
│   │   ├── models.py             # Store model (UUID PK, status enum, template)
│   │   ├── schemas.py            # Pydantic request/response schemas
│   │   ├── routers/
│   │   │   └── stores.py         # CRUD + background provisioning
│   │   └── services/
│   │       ├── helm.py           # Async Helm CLI wrapper (upgrade --install)
│   │       ├── k8s.py            # K8s client (namespace, pods, events)
│   │       └── provisioner.py    # Orchestrator: Helm + K8s lifecycle
│   ├── requirements.txt
│   └── venv/                      # Python virtual environment
│
├── dashboard/                      # React + Vite + Tailwind CSS
│   ├── src/
│   │   ├── App.jsx               # Smart polling, toast notifications
│   │   ├── api/stores.js         # API client (proxy to :8000)
│   │   └── components/
│   │       ├── Header.jsx        # Health indicator
│   │       ├── StoreList.jsx     # Store grid
│   │       ├── StoreCard.jsx     # Status badges, action buttons
│   │       └── CreateStoreModal.jsx  # Name + engine + template picker
│   ├── vite.config.js            # Dev proxy to backend
│   └── package.json
│
├── images/
│   ├── medusa-backend/            # MedusaJS Docker image
│   │   ├── Dockerfile            # Multi-stage: npm install → typeorm pin → lean prod
│   │   ├── medusa-config.js      # Plugins: fulfillment, payment, file-local (no admin)
│   │   ├── docker-entrypoint.sh  # TCP wait → migrations → idempotent seeding → start
│   │   └── data/
│   │       ├── default-seed.json     # T-Shirt, Hoodie, Mug
│   │       ├── electronics-seed.json # Headphones, Keyboard, USB-C Hub
│   │       └── fashion-seed.json     # T-Shirt, Jeans, Sneakers
│   └── medusa-storefront/         # Vanilla JS storefront + embedded admin
│       ├── Dockerfile             # nginx:alpine, ~2MB
│       ├── nginx.conf
│       └── public/
│           ├── index.html         # Storefront: products, cart, checkout
│           ├── styles.css         # Storefront styles
│           ├── app.js             # Store API client, cart logic, checkout flow
│           └── panel.html         # Embedded admin panel (692 lines, JWT auth)
│
├── charts/
│   ├── medusa-store/              # Per-store Helm chart (16 templates)
│   │   ├── Chart.yaml            # v1.0.0, appVersion 1.20.6
│   │   ├── values.yaml           # Default values
│   │   ├── values-local.yaml     # Kind overrides
│   │   ├── values-prod.yaml      # k3s/VPS overrides
│   │   └── templates/
│   │       ├── _helpers.tpl
│   │       ├── secrets.yaml          # Auto-generated DB/JWT/cookie secrets
│   │       ├── postgres-statefulset.yaml
│   │       ├── postgres-service.yaml
│   │       ├── redis-deployment.yaml
│   │       ├── redis-service.yaml
│   │       ├── medusa-deployment.yaml  # SEED_TEMPLATE env, /app/data PVC mount
│   │       ├── medusa-service.yaml
│   │       ├── medusa-data-pvc.yaml    # 256Mi PVC for seed marker
│   │       ├── storefront-deployment.yaml
│   │       ├── storefront-service.yaml
│   │       ├── ingress.yaml           # Host-based routing, same-origin API proxy
│   │       ├── pvc.yaml               # PostgreSQL data PVC
│   │       ├── resourcequota.yaml     # 2 CPU, 4Gi mem, 20 pods
│   │       ├── limitrange.yaml        # Default 300m/512Mi, max 1CPU/2Gi
│   │       └── networkpolicy.yaml     # Deny-by-default + allow ingress + intra-ns
│   ├── woocommerce-store/         # WooCommerce stub chart
│   │   ├── Chart.yaml
│   │   ├── values.yaml
│   │   └── templates/stub.yaml
│   └── store-platform/            # Platform Helm chart (8 templates)
│       ├── Chart.yaml
│       ├── values.yaml
│       ├── values-local.yaml
│       ├── values-prod.yaml
│       └── templates/
│           ├── _helpers.tpl
│           ├── backend.yaml
│           ├── dashboard.yaml
│           ├── postgres.yaml
│           ├── ingress.yaml
│           ├── rbac.yaml             # ClusterRole with least-privilege
│           ├── serviceaccount.yaml
│           └── secrets.yaml
│
├── scripts/
│   ├── setup-local.sh            # Kind bootstrap (127 lines)
│   ├── setup-prod.sh             # k3s VPS deploy (113 lines)
│   └── teardown-local.sh         # Cluster cleanup (28 lines)
│
├── kind-config.yaml              # Single-node, ports 80/443 mapped
├── docker-compose.dev.yaml       # Local dev without K8s
├── SYSTEM_DESIGN.md              # Architecture & tradeoffs document
└── README.md                     # This file
```

---

## Key API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check (status, env, version) |
| `GET` | `/api/docs` | Swagger UI (auto-generated) |
| `POST` | `/api/stores` | Create store `{name, engine, template}` |
| `GET` | `/api/stores` | List all stores with status |
| `GET` | `/api/stores/{id}` | Get single store details |
| `DELETE` | `/api/stores/{id}` | Delete store (async teardown) |

---

## Teardown

```bash
# Remove the entire Kind cluster and all stores
./scripts/teardown-local.sh

# Or just remove a single store
helm uninstall <store-slug> -n store-<store-slug>
kubectl delete namespace store-<store-slug>
```

---

## See Also

- [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) — Detailed architecture choices, idempotency/failure handling, isolation model, security posture, scaling plan, and what changes for production

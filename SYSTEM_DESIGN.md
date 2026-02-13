# System Design & Tradeoffs

## 1. Architecture Choice

### Multi-Tenant SaaS Control Plane

The platform is designed as a **control plane** that manages the lifecycle of isolated ecommerce store **data planes**. This is the pattern used by platforms like Shopify, Vercel, and Railway.

```
Control Plane (runs locally / in store-platform namespace)
├── Dashboard (React 18 + Vite + Tailwind) — user-facing UI with smart polling
├── API (FastAPI + async Python 3.12) — orchestration layer
└── PostgreSQL 15 — source of truth for store metadata (status, URLs, templates)

Data Plane (one namespace per store: store-<slug>)
├── Medusa Backend 1.20.6 — ecommerce API (port 9000)
├── Storefront (Nginx) — customer-facing shop + embedded admin panel
├── PostgreSQL 15 — store database (isolated, on PVC)
└── Redis 7 — caching + event bus
```

**Why this separation?**
- **Blast radius containment**: a store crash doesn't affect the platform or other stores
- **Independent lifecycle**: stores can be created/deleted without touching the platform
- **Security**: each store's secrets, data, and network are isolated by namespace
- **Clean teardown**: `kubectl delete namespace` cascade-deletes everything

### FastAPI over Express/Go

- **Async**: `asyncio.create_subprocess_exec()` for non-blocking Helm CLI calls + httpx for health polling
- **Type safety**: Pydantic 2.6 models with regex validators catch bad requests before hitting K8s
- **Auto docs**: Swagger UI at `/api/docs` for free — useful for demo/debugging/assignment review
- **Ecosystem**: Rich K8s/Helm Python tooling (kubernetes-client, httpx)
- **SQLAlchemy 2.0 async**: non-blocking DB operations via asyncpg driver

### Helm over raw manifests

- **Mandatory** per assignment, but also the right tool: same chart, different `values-*.yaml` for local vs production
- **Template reuse**: one `medusa-store` chart (16 templates) handles any number of stores
- **Rollback**: `helm rollback <release> <revision>` gives instant undo
- **Idempotency**: `helm upgrade --install` is safe to retry (core of our failure recovery strategy)
- **Parameterized per-store**: store slug, domain, seed template, CORS origins all passed via `--set`

### Embedded Admin Panel over Medusa Admin Plugin

The official `@medusajs/admin` plugin requires a React build step (2GB+ node_modules, 10-minute Docker build) and calls `process.exit()` if the build artifacts are missing. Instead, the platform uses a **692-line embedded HTML admin panel** served at `/panel.html` on the storefront origin:

- **Same-origin**: no CORS configuration needed for admin API calls
- **JWT auth**: uses Medusa's `/admin/auth/token` endpoint (not session cookies, which don't survive ingress proxying)
- **Full CRUD**: Orders (default page), Dashboard, Products, Customers, Settings/Regions
- **Zero build overhead**: pure HTML/CSS/JS, served by nginx, ~15KB

**Why not the hosted admin (admin.medusajs.com)?** It doesn't exist for self-hosted Medusa — Medusa's hosted admin requires a Medusa Cloud account.

### Template-Based Seeding

Stores are seeded with a configurable product catalog at first boot:

- **3 templates**: `default` (T-Shirt/Hoodie/Mug), `electronics` (Headphones/Keyboard/USB-C Hub), `fashion` (T-Shirt/Jeans/Sneakers)
- **Idempotent**: marker file `/app/data/.seeded` on a PVC prevents re-seeding on pod restart
- **Passed via Helm**: `SEED_TEMPLATE` env var → `docker-entrypoint.sh` selects the right JSON file
- **User-selectable**: 3-column template grid in the Create Store modal

---

## 2. Isolation Model

### Namespace-per-store

Each store gets its own Kubernetes namespace (`store-<slug>`). This provides:

| Isolation Layer | Mechanism |
|---|---|
| Resource isolation | `ResourceQuota` + `LimitRange` per namespace |
| Network isolation | `NetworkPolicy` (deny-by-default, allow-list) |
| Data isolation | Separate PostgreSQL 15 + Redis 7 per namespace |
| Secret isolation | Namespace-scoped K8s Secrets (auto-generated per release) |
| DNS isolation | Unique ingress hosts: `<slug>-store.localhost`, `<slug>-admin.localhost` |
| Storage isolation | Per-store PVCs: 2Gi for PostgreSQL data, 256Mi for seed marker |

### ResourceQuota per store

Each store namespace has hard limits:
- CPU: 2 cores requests / 4 cores limits
- Memory: 4Gi requests / 8Gi limits
- Pods: 20 max
- PVCs: 5 max

This prevents a single store from consuming all cluster resources.

### LimitRange per store

Default container limits are applied automatically:
- Default: 300m CPU, 512Mi memory
- Max: 1 CPU, 2Gi memory

This catches pods deployed without explicit resource specs.

### NetworkPolicy

- **Default deny**: all ingress to store namespace is blocked
- **Allow ingress controller**: only the nginx ingress can reach storefront/medusa
- **Allow intra-namespace**: medusa → postgres, medusa → redis

### Same-Origin Ingress Architecture

Each store's ingress routes are designed for **same-origin access**, eliminating CORS complexity:

```
<slug>-store.localhost
  /              → storefront (nginx)     ← shop UI + /panel.html admin
  /store/*       → medusa backend         ← store API (products, cart, checkout)
  /admin/*       → medusa backend         ← admin API (JWT-protected)
  /health        → medusa backend         ← readiness/liveness probes
```

The storefront, admin panel, and all API calls share the same origin — no cross-origin headers needed.

---

## 3. Idempotency & Failure Handling

### Idempotent provisioning

Every operation is designed to be **safe to retry** without side effects:

| Operation | Idempotency Mechanism |
|---|---|
| Namespace creation | `create_namespace()` catches `409 Conflict` (already exists) |
| Helm install | `upgrade --install` creates if absent, updates if present |
| Pod readiness poll | Read-only status check, no mutations |
| Database seeding | Marker file `/app/data/.seeded` on PVC prevents re-seeding |
| DB migrations | Medusa's `medusa migrations run` is idempotent (tracks applied migrations) |
| Store record update | SQLAlchemy `StaleDataError` handling — refreshes and retries on concurrent modify |

### Failure modes and recovery

| Failure | What Happens | Recovery |
|---|---|---|
| Helm timeout (300s) | Store → `Failed` status | Delete and re-create; `upgrade --install` cleans up partial state |
| Pod CrashLoopBackOff | Health check detects non-ready pods | Store remains `Provisioning`; user can delete |
| Backend restart mid-provision | Store stuck in `Provisioning` | Helm release is idempotent; deleting the store cascade-cleans the namespace |
| Database connection lost | SQLAlchemy async session error | Automatic retry on next request via session pool reconnect |
| Docker image not loaded | Pod `ImagePullBackOff` | Re-run `kind load docker-image`; pod auto-recovers |

### Recovery after restart

If the backend process restarts mid-provisioning:

1. The store record in PostgreSQL has `status=Provisioning`
2. On restart, the backend does **not** automatically retry (by design — avoids infinite retry loops)
3. The user sees the `Provisioning` state in the dashboard
4. The Helm release may be partially installed — `upgrade --install` on the next attempt will reconcile
5. If the release is corrupted beyond repair, deleting the store runs `helm uninstall` + `kubectl delete namespace` (cascade-delete)

**Design choice**: We deliberately omit a startup reconciliation loop. This avoids the complexity of partial-state detection and prevents a restart storm from hammering the K8s API. The architecture supports adding it later — query for `status=Provisioning` stores and re-invoke the provisioner.

### Cleanup guarantees (two-phase delete)

```
1. helm uninstall <release> -n store-<slug>   ← removes all Helm-managed K8s resources
2. kubectl delete namespace store-<slug>       ← cascade-deletes EVERYTHING (safety net)
3. DELETE store record from platform DB         ← only after K8s cleanup succeeds
```

- PVCs are deleted with the namespace — no orphan volumes
- The two-phase approach ensures cleanup even if Helm's tracking metadata is corrupted
- If step 1 fails (release not found), step 2 still runs as a safety net

### StaleDataError handling

When background provisioning tasks update the store record concurrently with API reads:

```python
try:
    store.status = StoreStatus.READY
    await db.commit()
except StaleDataError:
    await db.refresh(store)  # Re-read from DB
    store.status = StoreStatus.READY
    await db.commit()        # Retry the update
```

This prevents race conditions between the background provisioner and API endpoint reads.

---

## 4. Security Posture

### Secret handling

- **No hardcoded secrets** in source code
- Database passwords, JWT secrets, and cookie secrets are **auto-generated** by Helm using `randAlphaNum`
- Injected into pods via K8s Secrets + `secretKeyRef`
- Platform DB password is also generated at deploy time
- JWT token auth for admin panel (not session cookies — avoids ingress cookie-domain issues)

### RBAC / least privilege

- The backend runs with a dedicated `ServiceAccount` (`store-platform-sa`)
- A `ClusterRole` grants only the needed permissions:
  - Namespaces: get, list, create, delete, watch
  - Pods, Services, Events: get, list, watch (read-only monitoring)
  - Deployments, StatefulSets: get, list, watch
- No wildcard permissions, no `cluster-admin`

### What's exposed publicly vs internal-only

| Resource | Exposed? | How |
|---|---|---|
| Dashboard | Yes | `localhost:3000` (dev) or via Ingress |
| Backend API | Yes | `localhost:8000` or Ingress `/api` |
| Platform PostgreSQL | No | ClusterIP only (or local socket) |
| Store PostgreSQL | No | ClusterIP, same namespace only |
| Store Redis | No | ClusterIP, same namespace only |
| Medusa Backend | Yes | Via Ingress (`/store/*`, `/admin/*`, `/health`) |
| Storefront + Admin Panel | Yes | Via Ingress (`/`, `/panel.html`) |

### Container hardening

- Medusa backend runs as non-root user (`medusa`, UID 1001)
- PostgreSQL runs as `postgres` user (UID 999) with `runAsNonRoot: true`
- Redis runs as non-root (UID 999)
- Storefront nginx runs with non-root file ownership
- All images use Alpine-based images for minimal attack surface
- TypeORM pinned to 0.3.17 to avoid known crash bug in 0.3.18+

---

## 5. Horizontal Scaling Plan

### What scales horizontally

| Component | Horizontal? | How |
|---|---|---|
| Dashboard (React/Nginx) | Yes | Increase `replicas` in Helm values |
| Backend API (FastAPI) | Yes | Increase `replicas`; stateless except DB |
| Provisioning throughput | Yes | Multiple API replicas can run provisioning concurrently |
| Store (Medusa) | Partially | Storefront scales; backend needs sticky sessions for admin |
| Store (PostgreSQL) | No | Single instance per store (stateful) |
| Store (Redis) | No | Single instance, could use Redis Cluster |

### Scaling provisioning throughput

- Each `helm upgrade --install` spawns an independent subprocess
- Multiple stores can be provisioned concurrently (different namespaces, no Helm lock conflicts)
- The backend uses FastAPI `BackgroundTasks` so the API thread is free while Helm runs
- For very high throughput: add a task queue (Celery/Redis) between API and provisioner

### Smart polling (dashboard)

The dashboard uses an intelligent polling strategy instead of WebSockets:

- Polls every 5 seconds while stores are in transitional states (`Provisioning`, `Deleting`)
- **Stops polling** when all stores are in terminal states (`Ready`, `Failed`, `Error`)
- **Resumes polling** immediately on create/delete actions
- This reduces unnecessary API load by ~90% when stores are stable

### Stateful constraints

- **Platform PostgreSQL**: single instance; for HA, use CloudNativePG or managed DB
- **Per-store PostgreSQL**: single instance; acceptable per-store since each is small
- **Helm operations**: serialized per release (Helm holds a lock); concurrent cross-release is fine

---

## 6. Abuse Prevention

### Rate limiting

- In-memory rate limiter on create/delete endpoints
- Default: 10 requests per 60 seconds per client IP
- Configurable via `RATE_LIMIT_REQUESTS` / `RATE_LIMIT_WINDOW_SECONDS`

### Per-user quotas

- Max stores per user: 10 (configurable via `MAX_STORES_PER_USER`)
- Checked before provisioning starts

### Input validation

- Store name: regex validated (`^[a-zA-Z][a-zA-Z0-9 _-]{1,58}[a-zA-Z0-9]$`)
- Template: pattern validated (`^[a-z0-9-]+$`) — only known templates accepted
- Engine: enum validated (`medusa` or `woocommerce`)
- Slug: auto-derived, 60-char max, duplicate-checked

### Blast-radius controls

- `ResourceQuota` per store namespace limits total resource usage
- `LimitRange` sets default and max limits per container
- NetworkPolicy prevents cross-namespace traffic
- Provisioning timeout: 300s (configurable) — if pods don't become ready, status = Failed

### Audit trail

- All store create/delete operations are logged with timestamps (structured logs)
- Store records in PostgreSQL include `created_at`, `updated_at`
- K8s events per namespace provide detailed provisioning audit trail
- Dashboard surfaces store lifecycle status in real-time via smart polling

---

## 7. Local-to-VPS Production Story

### What changes between local and VPS

| Setting | Local (Kind) | Prod (k3s VPS) |
|---|---|---|
| Cluster | Kind (single-node) | k3s (single or multi-node) |
| Base domain | `localhost` | `urumi.ai` (or custom) |
| TLS | Disabled | Enabled (cert-manager + Let's Encrypt) |
| Image source | `kind load docker-image` | `k3s ctr images import` or registry |
| Pull policy | `Never` | `Always` |
| Storage class | `standard` (Kind default) | `local-path` (k3s default) |
| Replicas | 1 | 2+ |
| PVC sizes | 256Mi-2Gi | 1Gi-10Gi |
| DNS resolution | `/etc/hosts` per store | Wildcard DNS `*.domain → VPS-IP` |

### Ingress strategy

- **Local**: `*.localhost` domains; manual `/etc/hosts` entries for each store
- **Production**: wildcard DNS `*.urumi.ai → VPS-IP`; per-store TLS via cert-manager wildcard certificate

### Secrets strategy

- **Local**: auto-generated by Helm `randAlphaNum` (acceptable for dev)
- **Production**: override via `--set` flags, sealed-secrets controller, or External Secrets Operator

### Helm values override chain

```
values.yaml (defaults) → values-local.yaml (Kind overrides) → --set flags (per-store)
values.yaml (defaults) → values-prod.yaml  (k3s overrides)  → --set flags (per-store)
```

Per-store `--set` flags include: `storeName`, `storeSlug`, `baseDomain`, `cors.storeOrigin`, `cors.adminOrigin`, `seedTemplate`, and all image tags.

### Upgrade/rollback approach

```bash
# Upgrade the platform chart
helm upgrade store-platform ./charts/store-platform \
  --namespace store-platform \
  --values ./charts/store-platform/values-prod.yaml

# Rollback if something breaks
helm rollback store-platform 1 --namespace store-platform

# Upgrade a specific store's chart
helm upgrade my-store ./charts/medusa-store \
  --namespace store-my-store \
  --values ./charts/medusa-store/values-prod.yaml

# Rollback a store
helm rollback my-store 1 --namespace store-my-store

# View release history
helm history store-platform -n store-platform
helm history my-store -n store-my-store
```

---

## 8. Tradeoffs & Decisions

| Decision | Alternative Considered | Why This Choice |
|---|---|---|
| Namespace-per-store | All stores in one namespace | Stronger isolation, ResourceQuota, NetworkPolicy per store |
| Helm CLI subprocess | Helm SDK (Go) / pyhelm | Python backend makes CLI simpler; `upgrade --install` handles idempotency; subprocess is async via `asyncio` |
| Embedded admin panel (`/panel.html`) | Medusa admin plugin / admin.medusajs.com | Plugin calls `process.exit()` without build; hosted admin doesn't exist for self-hosted; embedded panel is same-origin, zero build overhead |
| JWT auth for admin | Session cookies | Cookies don't survive nginx ingress proxying reliably; JWT tokens work with any proxy setup |
| Vanilla JS storefront | Next.js Medusa starter | ~2MB nginx image, zero Node.js at runtime, fast build, no SSR complexity |
| Template-based seeding | Pre-populated Docker image / post-deploy script | Templates are selectable at create time; marker file prevents re-seeding; seed data in JSON is easy to extend |
| Background tasks (FastAPI) | Celery queue | Simpler for this scale; Celery adds Redis dependency + worker process; upgrade path is clear |
| In-memory rate limiter | Redis-backed rate limiter | Adequate for single-replica; for multi-replica prod, swap to Redis-backed |
| PostgreSQL per store | Shared multi-tenant DB | True data isolation; clean teardown (delete namespace → delete PVC → data gone) |
| Auto-generated secrets | Sealed Secrets / HashiCorp Vault | Dev-appropriate; document Sealed Secrets path for production |
| Smart polling (5s) | WebSockets | Simpler to implement and debug; stops when idle (terminal states); WebSocket is better at 100+ concurrent users |
| WooCommerce stub | Full implementation | Scope allows this; architecture is pluggable — add `charts/woocommerce-store/` templates for Round 2 |
| TypeORM pinned to 0.3.17 | Latest TypeORM | Version 0.3.18+ has a known `Empty criteria(s)` crash bug with MedusaJS 1.20 |
| Comma escaping in Helm `--set` | Use `--values` file per store | `--set` is simpler for dynamic per-store values; escaping commas (`\\,`) handles edge cases |

---

## 9. What I'd Add for Production

### Security
1. **Sealed Secrets or External Secrets Operator** — proper secret management, no `randAlphaNum`
2. **Pod Security Standards** — enforce `restricted` PSS profile per namespace
3. **Image scanning** — Trivy or Grype in CI pipeline
4. **Network policy egress rules** — restrict outbound traffic per store

### Reliability
5. **CloudNativePG** — HA PostgreSQL with automated failover + WAL archival
6. **Webhook-based reconciliation** — watch K8s pod events instead of polling for real-time status
7. **Startup reconciliation loop** — on backend restart, re-check `Provisioning` stores
8. **Pod Disruption Budgets** — ensure at least one replica during node drains

### Observability
9. **Prometheus + Grafana** — cluster-wide metrics (provision latency, store health, resource usage)
10. **Structured logging** (JSON) — ship to Loki/ELK for searchable audit trail
11. **Alerting** — PagerDuty/Slack on provision failure or store down

### Scale
12. **Celery/Redis task queue** — decouple provisioning for 100+ concurrent provisions
13. **Container registry** — Harbor or ECR instead of `kind load docker-image`
14. **CI/CD pipeline** — GitHub Actions: lint → build → push → Helm deploy

### Features
15. **User authentication** — JWT/OAuth for the dashboard (currently open)
16. **Custom domain support** — let users CNAME their domain to a store
17. **Terraform** — VPS infrastructure provisioning (DNS, networking, VMs)
18. **Backup strategy** — periodic PostgreSQL dumps to S3/object storage via CronJob
19. **Multi-engine support** — implement WooCommerce chart with same namespace-per-store model
20. **Store upgrade path** — Helm chart versioning + rolling update strategy for Medusa upgrades

import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm.exc import StaleDataError
from app.database import get_db
from app.models import Store, StoreStatus, StoreEngine
from app.schemas import StoreCreate, StoreResponse, StoreListResponse
from app.services.provisioner import StoreProvisioner
from app.config import get_settings
import re
import time

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/stores", tags=["stores"])
settings = get_settings()

# Simple in-memory rate limiter
_rate_limit_store: dict[str, list[float]] = {}


def _check_rate_limit(client_ip: str):
    now = time.time()
    window = settings.RATE_LIMIT_WINDOW_SECONDS
    max_requests = settings.RATE_LIMIT_REQUESTS

    if client_ip not in _rate_limit_store:
        _rate_limit_store[client_ip] = []

    # Clean old entries
    _rate_limit_store[client_ip] = [
        t for t in _rate_limit_store[client_ip] if now - t < window
    ]

    if len(_rate_limit_store[client_ip]) >= max_requests:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded. Max {max_requests} requests per {window}s.",
        )
    _rate_limit_store[client_ip].append(now)


def _slugify(name: str) -> str:
    slug = name.lower().strip()
    slug = re.sub(r"[^a-z0-9]+", "-", slug)
    slug = slug.strip("-")
    return slug[:60]


@router.post("", response_model=StoreResponse, status_code=201)
async def create_store(
    payload: StoreCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    slug = _slugify(payload.name)
    namespace = f"{settings.STORE_NAMESPACE_PREFIX}{slug}"

    # Check for duplicate name/slug
    existing = await db.execute(select(Store).where(Store.slug == slug))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail=f"Store '{payload.name}' already exists.")

    # Check max stores quota
    count_result = await db.execute(select(Store))
    all_stores = count_result.scalars().all()
    active = [s for s in all_stores if s.status not in (StoreStatus.FAILED, StoreStatus.DELETING)]
    if len(active) >= settings.MAX_STORES_PER_USER:
        raise HTTPException(
            status_code=429,
            detail=f"Maximum store limit ({settings.MAX_STORES_PER_USER}) reached.",
        )

    # Determine store URLs
    scheme = "https" if settings.USE_TLS else "http"
    base = settings.BASE_DOMAIN
    store_url = f"{scheme}://{slug}-store.{base}"
    # Embedded admin panel served by the storefront at /panel.html
    admin_url = f"{scheme}://{slug}-store.{base}/panel.html"

    store = Store(
        name=payload.name,
        slug=slug,
        engine=payload.engine,
        template=payload.template,
        status=StoreStatus.PROVISIONING,
        namespace=namespace,
        store_url=store_url,
        admin_url=admin_url,
    )
    db.add(store)
    await db.commit()
    await db.refresh(store)

    logger.info(f"Store '{store.name}' created with id={store.id}, starting provisioning...")

    # Launch provisioning in background
    background_tasks.add_task(_provision_store, str(store.id))

    return _to_response(store)


@router.get("", response_model=StoreListResponse)
async def list_stores(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Store).order_by(Store.created_at.desc()))
    stores = result.scalars().all()
    return StoreListResponse(
        stores=[_to_response(s) for s in stores],
        total=len(stores),
    )


@router.get("/{store_id}", response_model=StoreResponse)
async def get_store(store_id: str, db: AsyncSession = Depends(get_db)):
    store = await _get_store_or_404(store_id, db)
    return _to_response(store)


@router.delete("/{store_id}", status_code=202)
async def delete_store(
    store_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    store = await _get_store_or_404(store_id, db)

    if store.status == StoreStatus.DELETING:
        raise HTTPException(status_code=409, detail="Store is already being deleted.")

    store.status = StoreStatus.DELETING
    await db.commit()

    logger.info(f"Store '{store.name}' marked for deletion, starting teardown...")
    background_tasks.add_task(_teardown_store, str(store.id))

    return {"detail": f"Store '{store.name}' deletion initiated."}


# ─── Helpers ───────────────────────────────────────────────

async def _get_store_or_404(store_id: str, db: AsyncSession) -> Store:
    result = await db.execute(select(Store).where(Store.id == store_id))
    store = result.scalar_one_or_none()
    if not store:
        raise HTTPException(status_code=404, detail="Store not found.")
    return store


def _to_response(store: Store) -> StoreResponse:
    return StoreResponse(
        id=str(store.id),
        name=store.name,
        slug=store.slug,
        engine=store.engine,
        template=store.template,
        status=store.status,
        namespace=store.namespace,
        store_url=store.store_url,
        admin_url=store.admin_url,
        error_message=store.error_message,
        created_at=store.created_at,
        updated_at=store.updated_at,
    )


async def _provision_store(store_id: str):
    """Background task: provision K8s resources via Helm."""
    provisioner = StoreProvisioner()
    async with get_db_session() as db:
        result = await db.execute(select(Store).where(Store.id == store_id))
        store = result.scalar_one_or_none()
        if not store:
            logger.error(f"Store {store_id} not found for provisioning")
            return

        try:
            await provisioner.provision(store)
            store.status = StoreStatus.READY
            logger.info(f"Store '{store.name}' provisioned successfully.")
        except Exception as e:
            store.status = StoreStatus.FAILED
            store.error_message = str(e)[:500]
            logger.error(f"Store '{store.name}' provisioning failed: {e}")

        try:
            await db.commit()
        except StaleDataError:
            logger.warning(f"Store {store_id} was deleted during provisioning; skipping status update.")
            await db.rollback()


async def _teardown_store(store_id: str):
    """Background task: tear down K8s resources."""
    provisioner = StoreProvisioner()
    async with get_db_session() as db:
        result = await db.execute(select(Store).where(Store.id == store_id))
        store = result.scalar_one_or_none()
        if not store:
            logger.warning(f"Store {store_id} already removed; nothing to tear down.")
            return

        try:
            await provisioner.teardown(store)
            await db.delete(store)
            logger.info(f"Store '{store.name}' torn down and removed.")
        except Exception as e:
            store.status = StoreStatus.FAILED
            store.error_message = f"Teardown failed: {str(e)[:400]}"
            logger.error(f"Store '{store.name}' teardown failed: {e}")

        try:
            await db.commit()
        except StaleDataError:
            logger.warning(f"Store {store_id} was already deleted; skipping teardown commit.")
            await db.rollback()


# Context manager for background tasks (they don't have request-scoped DI)
from contextlib import asynccontextmanager
from app.database import async_session


@asynccontextmanager
async def get_db_session():
    async with async_session() as session:
        yield session

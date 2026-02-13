"""Store provisioning orchestrator — bridges Helm + K8s for store lifecycle."""

import logging
import os
from app.models import Store, StoreEngine
from app.services.helm import HelmClient, HelmError
from app.services.k8s import K8sClient
from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


class ProvisionError(Exception):
    pass


class StoreProvisioner:
    """Orchestrates store creation and teardown via Helm + K8s."""

    def __init__(self):
        self.helm = HelmClient()
        self.k8s = K8sClient()
        self.charts_dir = settings.CHARTS_DIR

    def _chart_path(self, engine: StoreEngine) -> str:
        chart_map = {
            StoreEngine.MEDUSA: "medusa-store",
            StoreEngine.WOOCOMMERCE: "woocommerce-store",
        }
        return os.path.join(self.charts_dir, chart_map[engine])

    def _values_file(self, engine: StoreEngine) -> str:
        env = settings.ENVIRONMENT
        chart_path = self._chart_path(engine)
        values_file = os.path.join(chart_path, f"values-{env}.yaml")
        if os.path.exists(values_file):
            return values_file
        return os.path.join(chart_path, "values.yaml")

    async def provision(self, store: Store):
        """
        Provision a store:
        1. Create namespace (idempotent)
        2. Install Helm chart (idempotent via upgrade --install)
        3. Wait for pods to become ready
        """
        namespace = store.namespace
        release_name = store.slug
        chart_path = self._chart_path(store.engine)
        values_file = self._values_file(store.engine)

        logger.info(
            f"Provisioning store '{store.name}' "
            f"(engine={store.engine}, namespace={namespace})"
        )

        # Step 1: Ensure namespace exists
        try:
            self.k8s.create_namespace(
                namespace,
                labels={
                    "managed-by": "store-platform",
                    "store-name": store.slug,
                    "store-engine": store.engine.value,
                },
            )
        except Exception as e:
            raise ProvisionError(f"Failed to create namespace: {e}")

        # Step 2: Helm install (idempotent)
        try:
            store_origin = f"http://{store.slug}-store.{settings.BASE_DOMAIN}"
            admin_origin = f"http://{store.slug}-admin.{settings.BASE_DOMAIN}"
            set_values = {
                "storeName": store.slug,
                "ingress.storeDomain": f"{store.slug}-store.{settings.BASE_DOMAIN}",
                "ingress.adminDomain": f"{store.slug}-admin.{settings.BASE_DOMAIN}",
                "medusa.env.storeCors": f"{store_origin},https://admin.medusajs.com,http://localhost:8000",
                "medusa.env.adminCors": f"{admin_origin},https://admin.medusajs.com,http://localhost:7000,http://localhost:7001",
                "medusa.env.seedTemplate": getattr(store, 'template', 'default') or 'default',
            }

            await self.helm.upgrade_or_install(
                release_name=release_name,
                chart_path=chart_path,
                namespace=namespace,
                values_file=values_file,
                set_values=set_values,
                timeout_seconds=settings.PROVISIONING_TIMEOUT_SECONDS,
            )
        except HelmError as e:
            raise ProvisionError(f"Helm install failed: {e}")

        # Step 3: Wait for pods
        ready = await self.k8s.wait_for_pods_ready(
            namespace, timeout_seconds=settings.PROVISIONING_TIMEOUT_SECONDS
        )
        if not ready:
            # Log pod statuses for debugging
            pod_statuses = self.k8s.get_pods_status(namespace)
            events = self.k8s.get_events(namespace, limit=10)
            logger.error(f"Pod statuses: {pod_statuses}")
            logger.error(f"Events: {events}")
            raise ProvisionError(
                "Pods did not become ready within timeout. "
                f"Pod statuses: {pod_statuses}"
            )

        logger.info(f"Store '{store.name}' provisioned successfully.")

    async def teardown(self, store: Store):
        """
        Teardown a store:
        1. Uninstall Helm release
        2. Delete namespace (cascade deletes all resources)
        """
        namespace = store.namespace
        release_name = store.slug

        logger.info(f"Tearing down store '{store.name}' (namespace={namespace})")

        # Step 1: Uninstall Helm release (ignore errors if already gone)
        try:
            if await self.helm.release_exists(release_name, namespace):
                await self.helm.uninstall(release_name, namespace)
                logger.info(f"Helm release '{release_name}' uninstalled.")
            else:
                logger.info(f"Helm release '{release_name}' not found, skipping.")
        except HelmError as e:
            logger.warning(f"Helm uninstall warning: {e}")

        # Step 2: Delete namespace
        try:
            self.k8s.delete_namespace(namespace)
        except Exception as e:
            raise ProvisionError(f"Failed to delete namespace: {e}")

        logger.info(f"Store '{store.name}' teardown complete.")

    def get_store_health(self, store: Store) -> dict:
        """Get current health/status of a store's K8s resources."""
        return {
            "pods": self.k8s.get_pods_status(store.namespace),
            "services": self.k8s.get_services(store.namespace),
            "events": self.k8s.get_events(store.namespace, limit=5),
            "all_ready": self.k8s.all_pods_ready(store.namespace),
        }

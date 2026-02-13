"""Kubernetes client wrapper for cluster operations."""

import asyncio
import logging
from typing import Optional
from kubernetes import client, config
from kubernetes.client.rest import ApiException
from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


class K8sClient:
    """Wrapper for kubernetes-python-client operations."""

    def __init__(self):
        try:
            if settings.IN_CLUSTER:
                config.load_incluster_config()
            else:
                config.load_kube_config()
        except Exception as e:
            logger.warning(f"Could not load kube config: {e}")

        self.core_v1 = client.CoreV1Api()
        self.apps_v1 = client.AppsV1Api()

    def namespace_exists(self, namespace: str) -> bool:
        try:
            self.core_v1.read_namespace(namespace)
            return True
        except ApiException as e:
            if e.status == 404:
                return False
            raise

    def create_namespace(self, namespace: str, labels: Optional[dict] = None):
        """Create namespace if it does not already exist (idempotent)."""
        if self.namespace_exists(namespace):
            logger.info(f"Namespace '{namespace}' already exists, skipping creation.")
            return

        body = client.V1Namespace(
            metadata=client.V1ObjectMeta(
                name=namespace,
                labels=labels or {"managed-by": "store-platform"},
            )
        )
        self.core_v1.create_namespace(body)
        logger.info(f"Namespace '{namespace}' created.")

    def delete_namespace(self, namespace: str):
        """Delete namespace and all resources within it."""
        if not self.namespace_exists(namespace):
            logger.info(f"Namespace '{namespace}' does not exist, nothing to delete.")
            return

        self.core_v1.delete_namespace(
            namespace,
            body=client.V1DeleteOptions(propagation_policy="Background"),
        )
        logger.info(f"Namespace '{namespace}' deletion initiated.")

    def get_pods_status(self, namespace: str) -> list[dict]:
        """Get status of all pods in a namespace."""
        try:
            pods = self.core_v1.list_namespaced_pod(namespace)
            return [
                {
                    "name": pod.metadata.name,
                    "phase": pod.status.phase,
                    "ready": all(
                        c.ready for c in (pod.status.container_statuses or [])
                    ),
                }
                for pod in pods.items
            ]
        except ApiException:
            return []

    def all_pods_ready(self, namespace: str) -> bool:
        """Check if all pods in namespace are Ready."""
        pods = self.get_pods_status(namespace)
        if not pods:
            return False
        return all(p["ready"] and p["phase"] == "Running" for p in pods)

    async def wait_for_pods_ready(
        self, namespace: str, timeout_seconds: int = 300, poll_interval: int = 10
    ) -> bool:
        """Poll until all pods are ready or timeout."""
        elapsed = 0
        while elapsed < timeout_seconds:
            if self.all_pods_ready(namespace):
                logger.info(f"All pods in '{namespace}' are ready.")
                return True
            await asyncio.sleep(poll_interval)
            elapsed += poll_interval
            logger.info(
                f"Waiting for pods in '{namespace}'... ({elapsed}/{timeout_seconds}s)"
            )

        logger.warning(f"Timed out waiting for pods in '{namespace}'")
        return False

    def get_services(self, namespace: str) -> list[dict]:
        """List services in namespace."""
        try:
            svcs = self.core_v1.list_namespaced_service(namespace)
            return [
                {
                    "name": svc.metadata.name,
                    "type": svc.spec.type,
                    "cluster_ip": svc.spec.cluster_ip,
                    "ports": [
                        {"port": p.port, "target_port": p.target_port}
                        for p in (svc.spec.ports or [])
                    ],
                }
                for svc in svcs.items
            ]
        except ApiException:
            return []

    def get_events(self, namespace: str, limit: int = 20) -> list[dict]:
        """Get recent events in namespace for observability."""
        try:
            events = self.core_v1.list_namespaced_event(
                namespace, limit=limit
            )
            return [
                {
                    "reason": e.reason,
                    "message": e.message,
                    "type": e.type,
                    "timestamp": str(e.last_timestamp or e.metadata.creation_timestamp),
                    "involved_object": e.involved_object.name,
                }
                for e in sorted(
                    events.items,
                    key=lambda e: e.metadata.creation_timestamp or "",
                    reverse=True,
                )
            ]
        except ApiException:
            return []

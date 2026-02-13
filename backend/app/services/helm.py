"""Helm CLI wrapper for chart install / uninstall / status operations."""

import asyncio
import json
import logging
import shlex
from typing import Optional
from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


class HelmError(Exception):
    pass


class HelmClient:
    """Async wrapper around the helm CLI."""

    def __init__(self, helm_bin: str = None):
        self.helm = helm_bin or settings.HELM_BIN

    async def _run(self, args: list[str], timeout: int = 120) -> str:
        cmd = [self.helm] + args
        cmd_str = " ".join(shlex.quote(a) for a in cmd)
        logger.info(f"Running: {cmd_str}")

        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(), timeout=timeout
            )
        except asyncio.TimeoutError:
            proc.kill()
            raise HelmError(f"Helm command timed out after {timeout}s: {cmd_str}")

        if proc.returncode != 0:
            err = stderr.decode().strip()
            raise HelmError(f"Helm command failed (rc={proc.returncode}): {err}")

        return stdout.decode().strip()

    async def install(
        self,
        release_name: str,
        chart_path: str,
        namespace: str,
        values_file: Optional[str] = None,
        set_values: Optional[dict] = None,
        create_namespace: bool = True,
        wait: bool = True,
        timeout_seconds: int = 300,
    ) -> str:
        args = ["install", release_name, chart_path, "--namespace", namespace]

        if create_namespace:
            args.append("--create-namespace")
        if values_file:
            args.extend(["--values", values_file])
        if set_values:
            for k, v in set_values.items():
                # Escape commas — Helm treats unescaped commas as array separators
                escaped_v = str(v).replace(",", "\\,")
                args.extend(["--set", f"{k}={escaped_v}"])
        if wait:
            args.extend(["--wait", "--timeout", f"{timeout_seconds}s"])

        return await self._run(args, timeout=timeout_seconds + 30)

    async def uninstall(self, release_name: str, namespace: str) -> str:
        args = ["uninstall", release_name, "--namespace", namespace]
        return await self._run(args, timeout=120)

    async def status(self, release_name: str, namespace: str) -> dict:
        args = ["status", release_name, "--namespace", namespace, "-o", "json"]
        try:
            output = await self._run(args, timeout=30)
            return json.loads(output)
        except HelmError:
            return {}

    async def release_exists(self, release_name: str, namespace: str) -> bool:
        """Check if a Helm release already exists (idempotency)."""
        args = ["list", "--namespace", namespace, "-o", "json"]
        try:
            output = await self._run(args, timeout=30)
            releases = json.loads(output) if output else []
            return any(r.get("name") == release_name for r in releases)
        except HelmError:
            return False

    async def upgrade_or_install(
        self,
        release_name: str,
        chart_path: str,
        namespace: str,
        values_file: Optional[str] = None,
        set_values: Optional[dict] = None,
        timeout_seconds: int = 300,
    ) -> str:
        """Idempotent install: uses `upgrade --install`."""
        args = [
            "upgrade", "--install",
            release_name, chart_path,
            "--namespace", namespace,
            "--create-namespace",
            "--wait",
            "--timeout", f"{timeout_seconds}s",
        ]
        if values_file:
            args.extend(["--values", values_file])
        if set_values:
            for k, v in set_values.items():
                # Escape commas — Helm treats unescaped commas as array separators
                escaped_v = str(v).replace(",", "\\,")
                args.extend(["--set", f"{k}={escaped_v}"])

        return await self._run(args, timeout=timeout_seconds + 30)

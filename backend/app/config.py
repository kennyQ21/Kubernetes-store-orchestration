import os
from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    """Application configuration via environment variables."""

    # Environment
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "local")  # local | production

    # Database
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql+asyncpg://platform:platform@localhost:5432/platform",
    )
    DATABASE_URL_SYNC: str = os.getenv(
        "DATABASE_URL_SYNC",
        "postgresql://platform:platform@localhost:5432/platform",
    )

    # Kubernetes
    KUBECONFIG: str = os.getenv("KUBECONFIG", "")
    IN_CLUSTER: bool = os.getenv("IN_CLUSTER", "false").lower() == "true"

    # Helm
    HELM_BIN: str = os.getenv("HELM_BIN", "helm")
    CHARTS_DIR: str = os.getenv(
        "CHARTS_DIR",
        os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "charts"),
    )

    # Store defaults
    STORE_NAMESPACE_PREFIX: str = "store-"
    MAX_STORES_PER_USER: int = int(os.getenv("MAX_STORES_PER_USER", "10"))
    PROVISIONING_TIMEOUT_SECONDS: int = int(
        os.getenv("PROVISIONING_TIMEOUT_SECONDS", "600")
    )

    # Domain configuration
    BASE_DOMAIN: str = os.getenv("BASE_DOMAIN", "localhost")
    USE_TLS: bool = os.getenv("USE_TLS", "false").lower() == "true"

    # Rate limiting
    RATE_LIMIT_REQUESTS: int = int(os.getenv("RATE_LIMIT_REQUESTS", "10"))
    RATE_LIMIT_WINDOW_SECONDS: int = int(
        os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60")
    )

    class Config:
        env_file = ".env"
        case_sensitive = True


@lru_cache()
def get_settings() -> Settings:
    return Settings()

import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, DateTime, Enum as SAEnum, Text
from sqlalchemy.dialects.postgresql import UUID
from app.database import Base
import enum


class StoreStatus(str, enum.Enum):
    PROVISIONING = "Provisioning"
    READY = "Ready"
    FAILED = "Failed"
    DELETING = "Deleting"


class StoreEngine(str, enum.Enum):
    MEDUSA = "medusa"
    WOOCOMMERCE = "woocommerce"


class Store(Base):
    __tablename__ = "stores"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), unique=True, nullable=False, index=True)
    slug = Column(String(120), unique=True, nullable=False, index=True)
    engine = Column(SAEnum(StoreEngine), nullable=False, default=StoreEngine.MEDUSA)
    template = Column(String(50), nullable=False, default="default")
    status = Column(
        SAEnum(StoreStatus), nullable=False, default=StoreStatus.PROVISIONING
    )
    namespace = Column(String(120), nullable=False)
    store_url = Column(String(500), nullable=True)
    admin_url = Column(String(500), nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

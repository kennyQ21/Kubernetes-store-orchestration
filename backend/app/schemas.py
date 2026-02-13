from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime
from app.models import StoreStatus, StoreEngine


class StoreCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 _-]*$")
    engine: StoreEngine = StoreEngine.MEDUSA
    template: str = Field(default="default", pattern=r"^[a-z0-9-]+$", max_length=50,
                          description="Seed template: default, electronics, fashion")


class StoreResponse(BaseModel):
    id: str
    name: str
    slug: str
    engine: StoreEngine
    template: str = "default"
    status: StoreStatus
    namespace: str
    store_url: Optional[str] = None
    admin_url: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class StoreListResponse(BaseModel):
    stores: list[StoreResponse]
    total: int


class HealthResponse(BaseModel):
    status: str
    environment: str
    version: str


class ErrorResponse(BaseModel):
    detail: str

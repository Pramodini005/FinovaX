"""FinovaX FastAPI application entry point.

Configures CORS, registers routers, and manages application lifecycle.
"""

import sys
if sys.platform == "win32":
    import torch  # noqa: F401 — Must precede C-extensions like PyMuPDF on Windows
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.database.connection import engine
from app.database.base import Base
from app.models import *  # noqa: F401, F403 — ensures all models are registered
from app.observability import setup_logging

# Configure structlog globally
setup_logging(settings.log_level)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifecycle — create tables on startup, cleanup on shutdown."""
    logger.info(f"Starting {settings.app_name} v{settings.app_version}")

    # Create database tables
    from sqlalchemy import text
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for col_name, col_sql in [
            ("workflow_id", "VARCHAR(36)"),
            ("reviewer_id", "VARCHAR(36)"),
        ]:
            try:
                await conn.execute(text(f"ALTER TABLE approvals ADD COLUMN {col_name} {col_sql}"))
            except Exception:
                pass
    logger.info("Database tables created/verified.")

    yield

    # Cleanup
    await engine.dispose()
    logger.info("Application shutdown complete.")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Evidence-grounded autonomous multi-agent financial intelligence platform",
    lifespan=lifespan,
)

# CORS — support explicit CORS_ORIGINS plus Vercel, Render, Netlify, and GoDaddy Airo origins with credentials
_cors_origins = settings.cors_origins_list
if "*" in _cors_origins:
    _allow_origins = []
    _allow_origin_regex = r"https?://.*"
else:
    _allow_origins = _cors_origins
    _allow_origin_regex = r"https://([a-zA-Z0-9-]+\.)*(vercel\.app|onrender\.com|netlify\.app|airoapp\.ai|godaddysites\.com)"

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allow_origins,
    allow_origin_regex=_allow_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
from app.api.auth import router as auth_router
from app.api.documents import router as documents_router
from app.api.chat import router as chat_router
from app.api.workflows import router as workflows_router
from app.api.approvals import router as approvals_router
from app.api.reports import router as reports_router
from app.api.analytics import router as analytics_router

app.include_router(auth_router)
app.include_router(documents_router)
app.include_router(chat_router)
app.include_router(workflows_router)
app.include_router(approvals_router)
app.include_router(reports_router)
app.include_router(analytics_router)


@app.get("/api/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "app": settings.app_name,
        "version": settings.app_version,
    }

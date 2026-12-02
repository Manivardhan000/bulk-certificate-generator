import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from app.api.certificates import router as certificates_router
from app.api.jobs import router as jobs_router
from app.core.config import get_settings
from app.db.init_db import init_db
from app.db.session import engine
from app.workers.generator import requeue_stale_jobs

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if settings.recover_stale_jobs:
        recovered = requeue_stale_jobs()
        if recovered:
            logger.info("Re-queued %d interrupted job(s)", recovered)
    yield


settings = get_settings()
app = FastAPI(
    title=settings.app_name,
    description="Bulk certificate generation service with job tracking and resilient per-recipient processing.",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(jobs_router)
app.include_router(certificates_router)


@app.get("/health", tags=["Health"])
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception:
        return {"status": "degraded", "database": "unavailable"}
    return {"status": "ok", "database": "ok"}

"""Standalone local demo; run one worker with access logging disabled."""
from contextlib import asynccontextmanager
import os

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.clay_service import ClayService
from app.config import ROOT, Settings, get_settings
from app.logging_setup import configure_logging
from app.routes.clay import router
from app.security import RateLimiter, RequestBodyLimitMiddleware


def build_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    if settings.environment == "production":
        if not os.getenv("SESSION_HASH_SECRET") or not settings.trust_proxy_headers:
            raise RuntimeError("Production requires a stable SESSION_HASH_SECRET and a verified trusted client-IP header.")
    configure_logging()

    @asynccontextmanager
    async def lifespan(app):
        try:
            yield
        finally:
            await app.state.clay.close()

    app = FastAPI(title="Nearby3D", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.clay = ClayService(settings)
    app.state.limiter = RateLimiter()
    app.add_middleware(RequestBodyLimitMiddleware, max_bytes=4096, timeout_seconds=10)

    @app.get("/health")
    async def health():
        return {"status": "ok", "project": "Nearby3D"}

    @app.get("/")
    async def studio():
        # The key-free place pipeline belongs to the Node demo server.
        return RedirectResponse("/studio.html", status_code=307)

    app.include_router(router)
    app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
    return app


app = build_app()

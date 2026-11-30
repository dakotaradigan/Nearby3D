"""Standalone local demo; run one worker with access logging disabled."""
from contextlib import asynccontextmanager
import os

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.clay_service import ClayService
from app.config import ROOT, Settings, get_settings
from app.logging_setup import configure_logging
from app.routes.clay import router
from app.security import RateLimiter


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

    @app.middleware("http")
    async def response_policy(request: Request, call_next):
        # The demo never needs a request body larger than a location string.
        if request.method == "POST":
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "Use this site's place form."}, status_code=403)
            body = await request.body()
            if len(body) > 4096:
                return JSONResponse({"detail": "Request too large."}, status_code=413)
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()"
        if request.url.path.startswith('/api/'):
            response.headers["Cache-Control"] = "no-store"
        return response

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

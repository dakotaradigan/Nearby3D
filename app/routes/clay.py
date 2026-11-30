"""Same-origin hometown requests, status polling and saved GLB downloads."""

from __future__ import annotations

import hashlib
import hmac
import re

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.clay_providers import ClayError
from app.clay_service import UNAVAILABLE
from app.security import get_client_ip

router = APIRouter(prefix="/api/clay")


class LocationRequest(BaseModel):
    location: str = Field(min_length=2, max_length=160)


@router.get("/capabilities")
async def capabilities(request: Request):
    enabled = request.app.state.clay.enabled
    return {"generation_available": enabled, "message": "" if enabled else UNAVAILABLE}


@router.post("/jobs", status_code=202)
async def create_job(payload: LocationRequest, request: Request):
    service = request.app.state.clay
    if not service.enabled:
        raise HTTPException(503, UNAVAILABLE)
    query = " ".join(payload.location.split())
    if len(query) < 2:
        raise HTTPException(422, "Enter a city, US ZIP or named local place.")
    settings = request.app.state.settings
    ip = get_client_ip(request, settings)
    owner = hmac.new(settings.session_hash_secret.encode(), ip.encode(), hashlib.sha256).hexdigest()
    if not await request.app.state.limiter.check_rate_limit(f"clay-lookup:{owner}", 5):
        raise HTTPException(429, "Please wait a minute before trying another place.")
    try:
        return await service.submit(query, owner)
    except ClayError as exc:
        raise HTTPException(429, str(exc)) from None


def job_for(request: Request, job_id: str):
    if not re.fullmatch(r"[a-f0-9]{32}", job_id):
        raise HTTPException(404, "Sculpture not found.")
    job = request.app.state.clay.get(job_id)
    if job is None:
        raise HTTPException(404, "Sculpture not found.")
    return job


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, request: Request):
    return job_for(request, job_id)


@router.get("/jobs/{job_id}/model")
async def model(job_id: str, request: Request):
    job = job_for(request, job_id)
    path = request.app.state.clay.folder / f"{job_id}.glb"
    if job["state"] != "ready" or not path.is_file():
        raise HTTPException(404, "Sculpture not ready.")
    return FileResponse(path, media_type="model/gltf-binary", filename="a-little-piece-of-home.glb")

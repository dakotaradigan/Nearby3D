"""Small, durable generation queue for the supported single-process deployment."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import sqlite3
import time
from pathlib import Path
from uuid import uuid4

import httpx

from app import clay_providers as provider
from app.config import Settings

logger = logging.getLogger(__name__)
UNAVAILABLE = "New hometown sculptures aren’t switched on yet. You can still explore Seattle."
ACTIVE = ("queued", "finding", "shaping", "texturing", "finishing")


class ClayService:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.enabled = bool(settings.google_maps_api_key and settings.meshy_api_key and settings.clay_daily_limit > 0)
        if settings.environment == "production" and not settings.clay_cache_dir:
            self.enabled = False  # Production needs a mounted persistent directory.
        self.tasks: set[asyncio.Task] = set()
        self.db = None
        self.folder = Path(settings.clay_cache_dir) if settings.clay_cache_dir else settings.data_dir / "clay-cache"
        if self.enabled:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(self.folder / "jobs.sqlite3", check_same_thread=False)
            self.db.row_factory = sqlite3.Row
            self.db.execute("""CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, query_key TEXT NOT NULL, owner TEXT NOT NULL,
                created REAL NOT NULL, state TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
                prompt TEXT NOT NULL DEFAULT '', place_id TEXT NOT NULL DEFAULT '',
                provider_id TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
                attributions TEXT NOT NULL DEFAULT '[]',
                spent INTEGER NOT NULL DEFAULT 1)""")
            # Never replay a paid POST after a restart or uncertain response.
            self.db.execute("UPDATE jobs SET state='failed', message=? WHERE state NOT IN ('ready', 'failed')",
                            ("The build was interrupted. Please try again later.",))
            stale = self.db.execute("SELECT id FROM jobs WHERE created < ?", (time.time() - 30 * 86400,)).fetchall()
            for row in stale:
                (self.folder / f"{row['id']}.glb").unlink(missing_ok=True)
            self.db.execute("DELETE FROM jobs WHERE created < ?", (time.time() - 30 * 86400,))
            self.db.commit()

    def update(self, job_id: str, **values) -> None:
        allowed = {"state", "label", "prompt", "place_id", "attributions", "provider_id", "message", "spent"}
        if not values.keys() <= allowed:
            raise ValueError("Invalid job fields")
        row = dict(self.db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone())
        row.update(values)
        with self.db:
            self.db.execute("""UPDATE jobs SET state=?, label=?, prompt=?, place_id=?,
                attributions=?, provider_id=?, message=?, spent=? WHERE id=?""",
                (row["state"], row["label"], row["prompt"], row["place_id"], row["attributions"],
                 row["provider_id"], row["message"], row["spent"], job_id))

    def get(self, job_id: str) -> dict | None:
        if self.db is None:
            return None
        row = self.db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        if row is None or row["created"] < time.time() - 30 * 86400:
            return None
        result = {key: row[key] for key in ("id", "state", "label", "prompt", "message", "place_id")}
        result["attributions"] = json.loads(row["attributions"])
        if row["state"] == "ready":
            result["model_url"] = f"/api/clay/jobs/{job_id}/model"
        return result

    async def submit(self, query: str, owner: str) -> dict:
        if not self.enabled:
            raise provider.ClayError(UNAVAILABLE)
        query_key = hashlib.sha256(("clay-v1:" + " ".join(query.casefold().split())).encode()).hexdigest()
        now = time.time()
        day = now - now % 86400
        # No await inside this transaction: duplicate submits reuse one task,
        # and reservations survive a restart. Cache hits never buy another mesh.
        with self.db:
            existing = self.db.execute(
                "SELECT id, state FROM jobs WHERE query_key=? AND state != 'failed' AND created>? ORDER BY created DESC LIMIT 1",
                (query_key, now - 30 * 86400),
            ).fetchone()
            if existing:
                if existing["state"] != "ready" or (self.folder / f"{existing['id']}.glb").exists():
                    return self.get(existing["id"])
                self.update(existing["id"], state="failed", message="Saved sculpture unavailable.")
            total = self.db.execute("SELECT COUNT(*) FROM jobs WHERE spent=1 AND created>=?", (day,)).fetchone()[0]
            personal = self.db.execute("SELECT COUNT(*) FROM jobs WHERE owner=? AND spent=1 AND created>=?", (owner, day)).fetchone()[0]
            lookups = self.db.execute("SELECT COUNT(*) FROM jobs WHERE created>=?", (day,)).fetchone()[0]
            if total >= self.settings.clay_daily_limit or personal >= 2 or lookups >= max(10, self.settings.clay_daily_limit * 5):
                raise provider.ClayError("Today’s sculpture-making limit has been reached. Please come back tomorrow.")
            active = self.db.execute("SELECT COUNT(*) FROM jobs WHERE state NOT IN ('ready', 'failed')").fetchone()[0]
            if active >= 2:
                raise provider.ClayError("The clay studio is busy. Try again in a few minutes.")
            job_id = uuid4().hex
            self.db.execute("INSERT INTO jobs (id,query_key,owner,created,state) VALUES (?,?,?,?,?)",
                            (job_id, query_key, owner, now, "queued"))
        task = asyncio.create_task(self.build(job_id, query))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return self.get(job_id)

    async def build(self, job_id: str, query: str) -> None:
        paid_post_started = False
        try:
            async with httpx.AsyncClient(timeout=40, follow_redirects=False) as http:
                self.update(job_id, state="finding")
                landmark = await provider.find_landmark(query, self.settings, http)
                self.update(job_id, **landmark, state="shaping")
                paid_post_started = True
                preview_id = await provider.create_mesh(self.settings, http, {
                    "mode": "preview", "prompt": landmark["prompt"], "ai_model": "meshy-7.1",
                    "should_remesh": True, "target_polycount": 10000,
                    "target_formats": ["glb"], "moderation": True,
                })
                self.update(job_id, provider_id=preview_id)
                await provider.wait_for_mesh(self.settings, http, preview_id)
                self.update(job_id, state="texturing")
                refine_id = await provider.create_mesh(self.settings, http, {
                    "mode": "refine", "preview_task_id": preview_id, "ai_model": "meshy-7",
                    "texture_prompt": provider.STYLE, "enable_pbr": False,
                    "target_formats": ["glb"], "moderation": True,
                })
                self.update(job_id, provider_id=refine_id)
                result = await provider.wait_for_mesh(self.settings, http, refine_id)
                self.update(job_id, state="finishing")
                raw = await provider.download_model(http, result["model_urls"]["glb"])
                target = self.folder / f"{job_id}.glb"
                temporary = target.with_suffix(".tmp")
                temporary.write_bytes(raw)
                temporary.replace(target)
                self.update(job_id, state="ready")
        except asyncio.CancelledError:
            self.update(job_id, state="failed", message="The build was interrupted. Please try again later.", spent=int(paid_post_started))
            raise
        except Exception as exc:
            # Provider URLs can contain keys/signatures. Never log the exception.
            logger.warning("Clay job %s failed (%s)", job_id, type(exc).__name__)
            message = str(exc) if isinstance(exc, provider.ClayError) else "This sculpture couldn’t be made right now. Your previous one is still here."
            self.update(job_id, state="failed", message=message, spent=int(paid_post_started))

    async def close(self) -> None:
        pending = list(self.tasks)
        for task in pending:
            task.cancel()
        for task in pending:
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if self.db is not None:
            self.db.close()

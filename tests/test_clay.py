"""Offline contract tests. These do not claim a live Google/Meshy generation."""

import asyncio
import base64
import json
import struct
import tempfile
import unittest
import zlib
from dataclasses import replace
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import FastAPI

from app.clay_providers import ClayError, find_landmark, prepare_glb
from app.clay_service import ClayService
from app.config import Settings
from app.logging_setup import redact
from app.routes.clay import router


def settings(folder, **overrides):
    base = Settings(environment="test", data_dir=Path(folder), google_maps_api_key="test-map-key",
                    meshy_api_key="test-mesh-key", clay_daily_limit=3, session_hash_secret="test-secret")
    return replace(base, **overrides)


def glb(document, binary=b"abcd"):
    meta = json.dumps(document).encode()
    meta += b" " * (-len(meta) % 4)
    binary += b"\x00" * (-len(binary) % 4)
    return (struct.pack("<4sII", b"glTF", 2, 28 + len(meta) + len(binary)) +
            struct.pack("<II", len(meta), 0x4E4F534A) + meta +
            struct.pack("<II", len(binary), 0x004E4942) + binary)


def png(width=1, height=1, padding=0):
    def chunk(kind, value):
        return struct.pack(">I", len(value)) + kind + value + struct.pack(">I", zlib.crc32(kind + value))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + (chunk(b"tEXt", b"Comment\x00" + b"x" * padding) if padding else b"")
            + chunk(b"IDAT", zlib.compress(b"\x00\x01\x02\x03\xff")) + chunk(b"IEND", b""))


def textured_glb(texture, count=1):
    return glb({"asset": {"version": "2.0"}, "buffers": [{"byteLength": len(texture)}],
                "bufferViews": [{"buffer": 0, "byteLength": len(texture)}],
                "images": [{"bufferView": 0, "mimeType": "image/png"} for _ in range(count)]}, texture)


class ModelTests(unittest.TestCase):
    def test_embedded_textures_are_preserved_without_external_fetches(self):
        texture = png()
        raw = textured_glb(texture)
        output = prepare_glb(raw)
        size = struct.unpack_from("<I", output, 12)[0]
        image = json.loads(output[20:20 + size])["images"][0]
        self.assertEqual(base64.b64decode(image["uri"].split(",")[1]), texture)
        self.assertNotIn("bufferView", image)
        self.assertEqual(struct.unpack_from("<I", output, 8)[0], len(output))

    def test_expanded_output_budget_is_checked_before_encoding_textures(self):
        # Each reference is small enough; their repeated serialized URIs are not.
        raw = textured_glb(png(padding=1024 * 1024), count=16)
        with patch("app.clay_providers.base64.b64encode", side_effect=AssertionError("encoded before budget check")) as encode:
            with self.assertRaisesRegex(ClayError, "too large"):
                prepare_glb(raw)
            encode.assert_not_called()

    def test_image_count_and_aggregate_pixels_are_bounded_before_encoding(self):
        for raw in (textured_glb(png(), count=65), textured_glb(png(width=4096, height=4096), count=2)):
            with self.subTest(bytes=len(raw)), patch("app.clay_providers.base64.b64encode") as encode:
                with self.assertRaises(ClayError):
                    prepare_glb(raw)
                encode.assert_not_called()

    def test_shared_texture_is_encoded_once_and_preserved_in_each_image(self):
        with patch("app.clay_providers.base64.b64encode", wraps=base64.b64encode) as encode:
            output = prepare_glb(textured_glb(png(), count=2))
        self.assertEqual(encode.call_count, 1)
        length = struct.unpack_from("<I", output, 12)[0]
        images = json.loads(output[20:20 + length])["images"]
        self.assertEqual(images[0]["uri"], images[1]["uri"])
        self.assertEqual(base64.b64decode(images[0]["uri"].split(",")[1]), png())

    def test_malformed_containers_and_image_references_fail_safely(self):
        base = {"asset": {"version": "2.0"}, "buffers": [{"byteLength": 4}],
                "bufferViews": [{"buffer": 0, "byteLength": 4}]}
        cases = [glb([]), glb({**base, "images": [{"bufferView": -1, "mimeType": "image/png"}]}),
                 glb({**base, "images": [{"bufferView": 0, "mimeType": "image/png"}]}),
                 glb({**base, "images": [{"bufferView": 0, "mimeType": "image/png", "uri": "https://example.invalid/x"}]}),
                 textured_glb(png())[:-4]]
        for raw in cases:
            with self.subTest(bytes=len(raw)), self.assertRaises(ClayError):
                prepare_glb(raw)

    def test_external_textures_buffers_and_unsupported_compression_rejected(self):
        base = {"asset": {"version": "2.0"}, "buffers": [{"byteLength": 4}]}
        for change in ({"images": [{"uri": "https://example.com/image.png"}]},
                       {"buffers": [{"uri": "file:///etc/passwd"}]},
                       {"extensionsRequired": ["KHR_draco_mesh_compression"]}):
            with self.subTest(change=change), self.assertRaises(ClayError):
                prepare_glb(glb({**base, **change}))

    def test_maps_query_key_is_redacted(self):
        self.assertEqual(redact("https://example.com?key=test-map-key&address=Seattle"),
                         "https://example.com?key=***&address=Seattle")
        self.assertEqual(redact("https://maps.googleapis.com/maps/api/geocode/json?address=98038&key=test-key"),
                         "https://maps.googleapis.com/maps/api/geocode/json?***")


class LookupTests(unittest.IsolatedAsyncioTestCase):
    async def test_zip_uses_nearby_places_and_new_city_has_no_allowlist(self):
        calls = []
        def reply(request):
            calls.append(request)
            if request.url.host == "maps.googleapis.com":
                return httpx.Response(200, json={"status": "OK", "results": [{
                    "types": ["postal_code"], "geometry": {"location": {"lat": 47.4, "lng": -122.0}}}]})
            return httpx.Response(200, json={"places": [{"id": "park-id", "displayName": {"text": "Lake Wilderness Park"}, "types": ["park"]}]})
        with tempfile.TemporaryDirectory() as folder:
            async with httpx.AsyncClient(transport=httpx.MockTransport(reply)) as http:
                result = await find_landmark("98038", settings(folder), http)
                other = await find_landmark("A newly entered town", settings(folder), http)
        self.assertEqual(result["label"], "Lake Wilderness Park")
        self.assertEqual(calls[0].url.params["components"], "country:US")
        self.assertEqual(calls[1].url.path, "/v1/places:searchNearby")
        self.assertLessEqual(len(result["prompt"]), 800)
        self.assertIn("A newly entered town", other["prompt"])

    async def test_unresolved_input_does_not_generate_a_substitute(self):
        with tempfile.TemporaryDirectory() as folder:
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"status": "ZERO_RESULTS"}))) as http:
                with self.assertRaisesRegex(ClayError, "couldn’t find"):
                    await find_landmark("unknown", settings(folder), http)


class QueueTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.config = settings(self.temp.name)
        self.service = ClayService(self.config)
        self.landmark = {"label": "Nearby Park", "place_id": "park-1", "prompt": "Clay park", "attributions": "[]"}

    async def asyncTearDown(self):
        await self.service.close()
        self.temp.cleanup()

    async def test_duplicate_requests_share_job_and_cached_model(self):
        with patch("app.clay_service.provider.find_landmark", AsyncMock(return_value=self.landmark)), \
             patch("app.clay_service.provider.create_mesh", AsyncMock(side_effect=["preview-id", "refine-id"])) as create, \
             patch("app.clay_service.provider.wait_for_mesh", AsyncMock(return_value={"model_urls": {"glb": "https://assets.meshy.ai/model.glb"}})), \
             patch("app.clay_service.provider.download_model", AsyncMock(return_value=b"model")):
            first = await self.service.submit("Paris", "owner")
            duplicate = await self.service.submit(" PARIS ", "owner")
            self.assertEqual(first["id"], duplicate["id"])
            await asyncio.gather(*self.service.tasks)
            done = self.service.get(first["id"])
            self.assertEqual(done["state"], "ready")
            self.assertEqual(done["label"], "Nearby Park")
            self.assertEqual((self.service.folder / f"{done['id']}.glb").read_bytes(), b"model")
            self.assertEqual(create.await_count, 2)  # One geometry task, one texture task.
            self.assertEqual((await self.service.submit("Paris", "someone-else"))["id"], first["id"])
            self.assertNotIn("provider_id", done)

    async def test_uncertain_paid_post_is_not_retried_and_budget_survives_restart(self):
        self.service.settings = replace(self.config, clay_daily_limit=1)
        with patch("app.clay_service.provider.find_landmark", AsyncMock(return_value=self.landmark)), \
             patch("app.clay_service.provider.create_mesh", AsyncMock(side_effect=httpx.ReadTimeout("uncertain"))) as create:
            first = await self.service.submit("Rome", "owner")
            await asyncio.gather(*self.service.tasks)
            self.assertEqual(self.service.get(first["id"])["state"], "failed")
            self.assertEqual(create.await_count, 1)
        await self.service.close()
        self.service = ClayService(replace(self.config, clay_daily_limit=1))
        with self.assertRaisesRegex(ClayError, "limit"):
            await self.service.submit("Tokyo", "different-owner")

    async def test_lookup_failure_has_no_mesh_call_and_refunds_generation_budget(self):
        with patch("app.clay_service.provider.find_landmark", AsyncMock(side_effect=ClayError("Try another place"))), \
             patch("app.clay_service.provider.create_mesh", AsyncMock()) as create:
            first = await self.service.submit("Not a place", "owner")
            await asyncio.gather(*self.service.tasks)
            self.assertEqual(self.service.get(first["id"])["message"], "Try another place")
            create.assert_not_called()
            self.assertEqual(self.service.db.execute("SELECT spent FROM jobs").fetchone()[0], 0)


class RouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_disabled_keys_never_enqueue_and_unknown_ids_are_not_files(self):
        with tempfile.TemporaryDirectory() as folder:
            config = settings(folder, meshy_api_key="")
            app = FastAPI()
            app.state.settings = config
            app.state.clay = ClayService(config)
            app.include_router(router)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
                self.assertFalse((await client.get("/api/clay/capabilities")).json()["generation_available"])
                self.assertEqual((await client.post("/api/clay/jobs", json={"location": "San Francisco"})).status_code, 503)
                self.assertEqual((await client.get("/api/clay/jobs/not-a-job/model")).status_code, 404)
                self.assertEqual((await client.post("/api/clay/jobs", json={"location": "x" * 161})).status_code, 422)

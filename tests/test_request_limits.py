"""Bounded synthetic ASGI streams; no network or provider calls."""
import asyncio
from pathlib import Path
import tempfile
import unittest

import httpx

from app.config import Settings
from app.security import RequestBodyLimitMiddleware


def request_scope(headers=()):
    return {"type": "http", "asgi": {"version": "3.0"}, "method": "POST",
            "http_version": "1.1", "scheme": "http", "path": "/api/clay/jobs",
            "raw_path": b"/api/clay/jobs", "query_string": b"", "root_path": "",
            "server": ("localhost", 80), "client": ("127.0.0.1", 12345),
            "headers": list(headers)}


class RequestBodyLimitTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.responses = []
        self.received_bodies = []

        async def application(scope, receive, send):
            message = await receive()
            self.assertEqual(message["type"], "http.request")
            self.assertFalse(message["more_body"])
            self.received_bodies.append(message["body"])
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"ok"})

        self.application = application
        self.middleware = RequestBodyLimitMiddleware(application)

    async def send(self, message):
        self.responses.append(message)

    def status(self):
        return next(message["status"] for message in self.responses
                    if message["type"] == "http.response.start")

    async def test_oversized_content_length_rejected_without_reading(self):
        async def receive():
            self.fail("An oversized Content-Length must be rejected before reading")

        for value in (b"1048576", b"9" * 10000):
            with self.subTest(value_length=len(value)):
                self.responses.clear()
                await self.middleware(request_scope([(b"content-length", value)]), receive, self.send)
                self.assertEqual(self.status(), 413)
                self.assertFalse(self.received_bodies)
                self.assertIn((b"cache-control", b"no-store"), self.responses[0]["headers"])

    async def test_invalid_or_ambiguous_framing_rejected_before_reading(self):
        async def receive():
            self.fail("Invalid framing must be rejected before reading")

        cases = [
            [(b"content-length", value)] for value in (b"", b"-1", b"+1", b"1.0", b"1, 1", b"wat")
        ] + [
            [(b"content-length", b"1"), (b"Content-Length", b"1")],
            [(b"content-length", b"1"), (b"transfer-encoding", b"chunked")],
        ]
        for headers in cases:
            with self.subTest(headers=headers):
                self.responses.clear()
                await self.middleware(request_scope(headers), receive, self.send)
                self.assertEqual(self.status(), 400)
                self.assertFalse(self.received_bodies)

    async def test_one_megabyte_stream_stops_at_first_over_limit_chunk(self):
        for headers in ([], [(b"transfer-encoding", b"chunked")]):
            with self.subTest(headers=headers):
                reads = 0
                self.responses.clear()

                async def receive():
                    nonlocal reads
                    reads += 1
                    return {"type": "http.request", "body": b"x" * 2048, "more_body": reads < 512}

                await self.middleware(request_scope(headers), receive, self.send)
                self.assertEqual(self.status(), 413)
                self.assertEqual(reads, 3)  # 6 KiB received, not the offered 1 MiB.
                self.assertFalse(self.received_bodies)

    async def test_lying_content_length_does_not_bypass_actual_byte_limit(self):
        reads = 0

        async def receive():
            nonlocal reads
            reads += 1
            return {"type": "http.request", "body": b"x" * 8192, "more_body": True}

        await self.middleware(request_scope([(b"content-length", b"1")]), receive, self.send)
        self.assertEqual(self.status(), 413)
        self.assertEqual(reads, 1)
        self.assertFalse(self.received_bodies)

    async def test_exact_limit_is_replayed_without_changing_bytes(self):
        chunks = [b"a" * 1024, b"", b"b" * 3072]
        reads = 0

        async def receive():
            nonlocal reads
            body = chunks[reads]
            reads += 1
            return {"type": "http.request", "body": body, "more_body": reads < len(chunks)}

        await self.middleware(request_scope([(b"content-length", b" 0004096\t")]), receive, self.send)
        self.assertEqual(self.status(), 200)
        self.assertEqual(reads, 3)
        self.assertEqual(self.received_bodies, [b"".join(chunks)])

    async def test_incorrect_content_length_within_limit_is_rejected(self):
        async def receive():
            return {"type": "http.request", "body": b"abc", "more_body": False}

        for value in (b"2", b"4"):
            with self.subTest(value=value):
                self.responses.clear()
                await self.middleware(request_scope([(b"content-length", value)]), receive, self.send)
                self.assertEqual(self.status(), 400)
                self.assertFalse(self.received_bodies)

    async def test_deadline_cancels_stalled_read(self):
        cancelled = asyncio.Event()
        never = asyncio.Event()

        async def receive():
            try:
                await never.wait()
            finally:
                cancelled.set()

        middleware = RequestBodyLimitMiddleware(self.application, timeout_seconds=0.01)
        await asyncio.wait_for(middleware(request_scope(), receive, self.send), timeout=1)
        self.assertEqual(self.status(), 408)
        self.assertTrue(cancelled.is_set())
        self.assertFalse(self.received_bodies)

    async def test_external_cancellation_propagates_without_a_response(self):
        reading = asyncio.Event()
        cancelled = asyncio.Event()
        never = asyncio.Event()

        async def receive():
            reading.set()
            try:
                await never.wait()
            finally:
                cancelled.set()

        task = asyncio.create_task(self.middleware(request_scope(), receive, self.send))
        await asyncio.wait_for(reading.wait(), timeout=1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertTrue(cancelled.is_set())
        self.assertFalse(self.responses)
        self.assertFalse(self.received_bodies)

    async def test_disconnect_drops_partial_body_without_dispatch(self):
        messages = iter([
            {"type": "http.request", "body": b"partial", "more_body": True},
            {"type": "http.disconnect"},
        ])

        async def receive():
            return next(messages)

        await self.middleware(request_scope(), receive, self.send)
        self.assertFalse(self.responses)
        self.assertFalse(self.received_bodies)


class RequestBodyIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_studio_rejects_stream_before_buffering_and_preserves_routes(self):
        from app.main import build_app

        with tempfile.TemporaryDirectory() as folder:
            app = build_app(Settings(data_dir=Path(folder)))
            reads = 0

            async def one_megabyte():
                nonlocal reads
                for _ in range(512):
                    reads += 1
                    yield b"x" * 2048

            try:
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                             base_url="http://localhost") as client:
                    oversized = await client.post("/api/clay/jobs", content=one_megabyte())
                    self.assertEqual(oversized.status_code, 413)
                    self.assertEqual(reads, 3)
                    self.assertEqual(oversized.headers["cache-control"], "no-store")
                    self.assertIn("script-src 'self'", oversized.headers["content-security-policy"])

                    reads = 0
                    declared = await client.post("/api/clay/jobs", content=one_megabyte(),
                                                 headers={"content-length": "1048576"})
                    self.assertEqual(declared.status_code, 413)
                    self.assertEqual(reads, 0)

                    cross_site = await client.post("/api/clay/jobs", content=one_megabyte(),
                                                   headers={"sec-fetch-site": "cross-site"})
                    self.assertEqual(cross_site.status_code, 403)
                    self.assertEqual(reads, 0)

                    # Valid JSON reaches route validation and the existing
                    # disabled-generation response, without any paid work.
                    valid = await client.post("/api/clay/jobs", json={"location": "Paris"})
                    self.assertEqual(valid.status_code, 503)
                    self.assertEqual((await client.get("/health")).status_code, 200)
            finally:
                await app.state.clay.close()

    async def test_studio_disconnect_returns_without_response_or_exception(self):
        from app.main import build_app

        with tempfile.TemporaryDirectory() as folder:
            app = build_app(Settings(data_dir=Path(folder)))
            responses = []
            messages = iter([
                {"type": "http.request", "body": b"partial", "more_body": True},
                {"type": "http.disconnect"},
            ])

            async def receive():
                return next(messages)

            async def send(message):
                responses.append(message)

            try:
                await asyncio.wait_for(app(request_scope(), receive, send), timeout=1)
                self.assertFalse(responses)
            finally:
                await app.state.clay.close()

    async def test_studio_request_cancellation_propagates(self):
        from app.main import build_app

        with tempfile.TemporaryDirectory() as folder:
            app = build_app(Settings(data_dir=Path(folder)))
            responses = []
            reading = asyncio.Event()
            cancelled = asyncio.Event()
            never = asyncio.Event()

            async def receive():
                reading.set()
                try:
                    await never.wait()
                finally:
                    cancelled.set()

            async def send(message):
                responses.append(message)

            task = asyncio.create_task(app(request_scope(), receive, send))
            try:
                await asyncio.wait_for(reading.wait(), timeout=1)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
                self.assertTrue(cancelled.is_set())
                self.assertFalse(responses)
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                await app.state.clay.close()


if __name__ == "__main__":
    unittest.main()

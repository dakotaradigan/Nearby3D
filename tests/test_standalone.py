import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from app.config import Settings, get_settings
from app.main import build_app
from app.security import RateLimiter


class StandaloneTests(unittest.IsolatedAsyncioTestCase):
    async def test_keyless_demo_and_no_portfolio_routes(self):
        with tempfile.TemporaryDirectory() as folder:
            app = build_app(Settings(data_dir=Path(folder)))
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as client:
                entry = await client.get('/')
                self.assertEqual(entry.status_code, 307)
                self.assertEqual(entry.headers['location'], '/studio.html')
                page = await client.get('/studio.html')
                self.assertEqual(page.status_code, 200)
                self.assertIn('Nearby3D', page.text)
                self.assertNotIn('ask-bar', page.text)
                model = await client.get('/clay/seattle.glb')
                self.assertEqual(model.content[:4], b'glTF')
                self.assertEqual((await client.get('/api/clay/capabilities')).json()['generation_available'], False)
                self.assertEqual((await client.post('/api/clay/jobs', json={'location': 'Paris'})).status_code, 503)
                self.assertEqual((await client.get('/api/resume')).status_code, 404)
                self.assertIn("script-src 'self'", page.headers['content-security-policy'])
                self.assertEqual(page.headers['permissions-policy'], 'geolocation=(self), camera=(), microphone=()')
                self.assertIn('Nearby3D', page.text)
                self.assertEqual((await client.get('/lib/location.js')).status_code, 200)
                self.assertEqual((await client.get('/studio.html')).status_code, 200)
                self.assertEqual((await client.post('/api/clay/jobs', content='x'*4097)).status_code, 413)
                self.assertEqual((await client.post('/api/clay/jobs', json={'location': 'Paris'}, headers={'sec-fetch-site': 'cross-site'})).status_code, 403)
            await app.state.clay.close()

    async def test_limiter_caps_and_expires(self):
        limiter = RateLimiter()
        with patch('app.security.time.monotonic', return_value=100):
            for _ in range(5):
                self.assertTrue(await limiter.check_rate_limit('a', 5))
            self.assertFalse(await limiter.check_rate_limit('a', 5))
            self.assertTrue(await limiter.check_rate_limit('b', 5))
        with patch('app.security.time.monotonic', return_value=161):
            self.assertTrue(await limiter.check_rate_limit('a', 5))

    def test_legacy_google_key_variable_supported(self):
        with patch('app.config.load_dotenv'), patch.dict('os.environ', {'GOOGLE_MAPS_API_KEY': '', 'GOOG_MAPS': 'test-key'}, clear=True):
            get_settings.cache_clear()
            self.assertEqual(get_settings().google_maps_api_key, 'test-key')
        get_settings.cache_clear()

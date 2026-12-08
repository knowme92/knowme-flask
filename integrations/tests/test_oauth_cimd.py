"""Unit tests for secure OAuth Client ID Metadata Document support."""

from __future__ import annotations

import json
import os
import unittest
from unittest.mock import patch

try:
    import flask  # noqa: F401
except ImportError:  # pragma: no cover - exercised in the full Flask environment
    flask = None


@unittest.skipIf(flask is None, "Requires Flask app dependencies; unavailable in this minimal test environment")
class CimdMetadataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("DATABASE_URL", "sqlite://")
        os.environ.setdefault("SECRET_KEY", "unit-test-secret-that-is-not-used-for-live-tokens")
        from integrations import oauth
        cls.oauth = oauth

    def setUp(self):
        self.oauth._CIMD_CACHE.clear()
        self.client_id = "https://agent.example/.well-known/oauth-client.json"
        self.payload = {
            "client_id": self.client_id,
            "client_name": "Test AI Agent",
            "redirect_uris": ["http://127.0.0.1:43125/oauth/callback"],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        }

    def _fake_connection(self, body: bytes, *, status: int = 200, content_type: str = "application/json", cache_control: str = ""):
        class Response:
            def getheader(self, name):
                return {
                    "Content-Type": content_type,
                    "Cache-Control": cache_control,
                }.get(name)

            def read(self, limit):
                return body[:limit]

        class Connection:
            def __init__(self, host, address, timeout=3.0):
                self.host = host
                self.address = address
                self.timeout = timeout

            def request(self, method, path, headers=None):
                self.requested = (method, path, headers or {})

            def getresponse(self):
                response = Response()
                response.status = status
                return response

            def close(self):
                return None

        return Connection

    def _run_fetch(self, payload=None, **response_options):
        body = json.dumps(self.payload if payload is None else payload).encode("utf-8")
        with patch.object(self.oauth, "_resolve_public_host", return_value="93.184.216.34"), patch.object(
            self.oauth, "_PinnedHTTPSConnection", self._fake_connection(body, **response_options)
        ):
            return self.oauth._fetch_cimd_metadata(self.client_id)

    def test_valid_metadata_is_normalized_and_cached(self):
        metadata = self._run_fetch(cache_control="public, max-age=60")
        self.assertTrue(metadata["client_id"].startswith("cimd_"))
        self.assertEqual(metadata["client_id_url"], self.client_id)
        self.assertEqual(metadata["client_name"], "Test AI Agent")
        self.assertEqual(metadata["grant_types"], ["authorization_code", "refresh_token"])
        self.assertIn(self.client_id, self.oauth._CIMD_CACHE)

    def test_client_id_must_match_document_url_exactly(self):
        payload = dict(self.payload, client_id="https://agent.example/other.json")
        with self.assertRaisesRegex(ValueError, "exactly match"):
            self._run_fetch(payload)

    def test_non_string_grant_types_fail_with_validation_error(self):
        payload = dict(self.payload, grant_types=["authorization_code", {}])
        with self.assertRaises(ValueError):
            self._run_fetch(payload)

    def test_unsupported_response_types_are_rejected(self):
        payload = dict(self.payload, response_types=["code", "token"])
        with self.assertRaisesRegex(ValueError, "response type"):
            self._run_fetch(payload)

    def test_redirect_uri_must_be_predeclared_and_safe(self):
        payload = dict(self.payload, redirect_uris=["http://evil.example/callback"])
        with self.assertRaisesRegex(ValueError, "redirect_uris"):
            self._run_fetch(payload)

    def test_non_json_metadata_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "JSON content type"):
            self._run_fetch(content_type="text/html")

    def test_non_200_metadata_is_rejected_without_redirect_following(self):
        with self.assertRaisesRegex(ValueError, "without redirects"):
            self._run_fetch(status=302)


if __name__ == "__main__":
    unittest.main()

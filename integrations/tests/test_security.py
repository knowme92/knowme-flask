import base64
import hashlib
import unittest

try:
    import flask  # noqa: F401
except ImportError:  # pragma: no cover - exercised in the full Flask environment
    flask = None

if flask is not None:
    from integrations.security import pkce_s256_matches, validate_redirect_uri, redirect_uri_matches


@unittest.skipIf(flask is None, "Requires Flask app dependencies; unavailable in this minimal test environment")
class OAuthSecurityTests(unittest.TestCase):
    def test_https_redirect_is_allowed(self):
        self.assertTrue(validate_redirect_uri("https://agent.example/callback"))

    def test_loopback_http_redirect_is_allowed(self):
        self.assertTrue(validate_redirect_uri("http://127.0.0.1:8765/callback"))

    def test_non_loopback_http_redirect_is_rejected(self):
        self.assertFalse(validate_redirect_uri("http://agent.example/callback"))

    def test_loopback_native_client_may_select_an_ephemeral_port(self):
        self.assertTrue(redirect_uri_matches(
            ["http://127.0.0.1:8400/oauth/callback"],
            "http://127.0.0.1:52941/oauth/callback",
        ))
        self.assertTrue(redirect_uri_matches(
            ["http://[::1]:8400/oauth/callback"],
            "http://[::1]:52941/oauth/callback",
        ))

    def test_loopback_port_exception_does_not_change_path_or_host(self):
        registered = ["http://127.0.0.1:8400/oauth/callback"]
        self.assertFalse(redirect_uri_matches(registered, "http://127.0.0.1:52941/other"))
        self.assertFalse(redirect_uri_matches(registered, "http://localhost:52941/oauth/callback"))
        self.assertFalse(redirect_uri_matches(registered, "https://127.0.0.1/oauth/callback"))

    def test_redirect_with_fragment_or_userinfo_is_rejected(self):
        self.assertFalse(validate_redirect_uri("https://agent.example/callback#fragment"))
        self.assertFalse(validate_redirect_uri("https://user:pass@agent.example/callback"))

    def test_pkce_s256(self):
        verifier = "a" * 64
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        self.assertTrue(pkce_s256_matches(verifier, challenge))
        self.assertFalse(pkce_s256_matches(verifier, "b" * 43))


if __name__ == "__main__":
    unittest.main()

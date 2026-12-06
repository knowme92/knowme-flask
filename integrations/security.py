"""Shared security primitives for external-agent integrations."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timezone
from urllib.parse import urlsplit

from flask import current_app, request

from .config import settings

UTC = timezone.utc


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Normalize SQLAlchemy SQLite-naive and timezone-aware timestamps to UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def normalize_email(value: str) -> str:
    email = str(value or "").strip()
    if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise ValueError("Enter a valid email address.")
    return email.lower()


def random_token(size: int = 48) -> str:
    return secrets.token_urlsafe(size)


def token_digest(raw_token: str) -> str:
    pepper = settings.token_pepper or current_app.secret_key or ""
    if len(pepper) < 16:
        raise RuntimeError("AGENT_TOKEN_PEPPER or SECRET_KEY must be configured")
    return hmac.new(pepper.encode("utf-8"), raw_token.encode("utf-8"), hashlib.sha256).hexdigest()


def pkce_s256_matches(verifier: str, expected_challenge: str) -> bool:
    if not isinstance(verifier, str) or not 43 <= len(verifier) <= 128:
        return False
    if not re.fullmatch(r"[A-Za-z0-9._~-]+", verifier):
        return False
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    actual = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return hmac.compare_digest(actual, expected_challenge)


def validate_redirect_uri(uri: str) -> bool:
    """Allow exact HTTPS redirects and loopback HTTP for native/local clients."""
    if not isinstance(uri, str) or len(uri) > 1000 or any(ch.isspace() for ch in uri):
        return False
    try:
        parsed = urlsplit(uri)
        if parsed.username or parsed.password or parsed.fragment or not parsed.netloc:
            return False
        if parsed.scheme == "https":
            return bool(parsed.hostname)
        if parsed.scheme == "http":
            return parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        return False
    except ValueError:
        return False


def redirect_uri_matches(registered_uris: list[str], requested_uri: str) -> bool:
    """Match exact redirects, with RFC 8252's variable-port loopback exception."""
    if not isinstance(registered_uris, list) or not validate_redirect_uri(requested_uri):
        return False
    if requested_uri in registered_uris:
        return True
    try:
        requested = urlsplit(requested_uri)
        if requested.scheme != "http" or requested.hostname not in {"127.0.0.1", "::1"}:
            return False
        for registered_uri in registered_uris:
            if not validate_redirect_uri(registered_uri):
                continue
            registered = urlsplit(registered_uri)
            if (
                registered.scheme == "http"
                and registered.hostname == requested.hostname
                and registered.path == requested.path
                and registered.query == requested.query
                and not registered.fragment
                and not requested.fragment
                and not registered.username
                and not requested.username
            ):
                # RFC 8252 section 7.3 requires allowing the ephemeral port
                # selected by a native application on its loopback interface.
                return True
    except ValueError:
        return False
    return False


def valid_scope_list(scopes: list[str]) -> bool:
    return bool(scopes) and len(scopes) <= 12 and all(
        isinstance(scope, str) and scope in settings.allowed_scopes for scope in scopes
    ) and len(set(scopes)) == len(scopes)


def require_internal_secret() -> bool:
    expected = settings.internal_api_secret
    supplied = request.headers.get("X-KNOWME-INTERNAL-KEY", "")
    if len(expected) < 32 or not supplied:
        return False
    return hmac.compare_digest(expected, supplied)


def get_bearer_token() -> str | None:
    value = request.headers.get("Authorization", "")
    scheme, _, token = value.partition(" ")
    if scheme.lower() != "bearer" or not token or len(token) > 4096:
        return None
    return token.strip()


def safe_client_name(value: str) -> str:
    value = re.sub(r"[\x00-\x1f\x7f]", "", str(value or "")).strip()
    return value[:120] or "External AI Client"

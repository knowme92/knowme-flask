"""Environment configuration for the independently deployed MCP service."""

from __future__ import annotations

import os
from urllib.parse import urlsplit

from dotenv import load_dotenv

load_dotenv()


def _absolute_http_url(name: str, default: str) -> str:
    value = os.getenv(name, default).strip().rstrip("/")
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise RuntimeError(f"{name} must be an absolute HTTP(S) URL")
    if parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError(f"{name} must use HTTPS outside local development")
    return value


KNOWME_PUBLIC_BASE_URL = _absolute_http_url(
    "KNOWME_PUBLIC_BASE_URL", "https://knowme-studio.onrender.com"
)
KNOWME_MCP_PUBLIC_URL = _absolute_http_url(
    "KNOWME_MCP_PUBLIC_URL", "https://knowme-mcp.onrender.com"
)
KNOWME_MCP_RESOURCE_URL = os.getenv(
    "KNOWME_MCP_RESOURCE_URL", f"{KNOWME_MCP_PUBLIC_URL}/mcp"
).strip()
_resource = urlsplit(KNOWME_MCP_RESOURCE_URL)
if (_resource.scheme != "https" and _resource.hostname not in {"localhost", "127.0.0.1", "::1"}) or not _resource.netloc or _resource.username or _resource.password or _resource.query or _resource.fragment:
    raise RuntimeError("KNOWME_MCP_RESOURCE_URL must be an absolute HTTPS URL (or local HTTP URL) without credentials, query or fragment")
def _internal_http_url(name: str, default: str) -> str:
    value = os.getenv(name, default).strip().rstrip("/")
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username
            or parsed.password or parsed.query or parsed.fragment):
        raise RuntimeError(f"{name} must be an absolute HTTP(S) URL without credentials, query or fragment")
    return value


KNOWME_INTERNAL_API_BASE_URL = _internal_http_url(
    "KNOWME_INTERNAL_API_BASE_URL", KNOWME_PUBLIC_BASE_URL
)
KNOWME_INTERNAL_API_SECRET = os.getenv("KNOWME_INTERNAL_API_SECRET", "").strip()
KNOWME_INTERNAL_TIMEOUT_SECONDS = float(os.getenv("KNOWME_INTERNAL_TIMEOUT_SECONDS", "20"))
KNOWME_MCP_ALLOWED_HOSTS = tuple(
    item.strip().lower()
    for item in os.getenv(
        "KNOWME_MCP_ALLOWED_HOSTS",
        "knowme-mcp.onrender.com,knowme-mcp.onrender.com:*,localhost:8000,127.0.0.1:8000",
    ).split(",")
    if item.strip()
)


def _allowed_origins() -> tuple[str, ...]:
    origins = []
    for value in os.getenv("KNOWME_MCP_ALLOWED_ORIGINS", "").split(","):
        origin = value.strip().rstrip("/")
        if not origin:
            continue
        parsed = urlsplit(origin)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.netloc
            or parsed.username
            or parsed.password
            or parsed.path
            or parsed.query
            or parsed.fragment
            or (parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"})
        ):
            raise RuntimeError("KNOWME_MCP_ALLOWED_ORIGINS must be comma-separated HTTPS origins (HTTP only for localhost)")
        origins.append(origin)
    return tuple(dict.fromkeys(origins))


KNOWME_MCP_ALLOWED_ORIGINS = _allowed_origins()

if len(KNOWME_INTERNAL_API_SECRET) < 32 and (os.getenv("APP_ENV", "").lower() == "production" or os.getenv("RENDER", "").lower() == "true"):
    raise RuntimeError("KNOWME_INTERNAL_API_SECRET must contain at least 32 characters")

"""Environment configuration for the independently deployed MCP service."""

from __future__ import annotations

import os
import sys
import ipaddress
from urllib.parse import urlsplit

from dotenv import load_dotenv

if os.getenv("KNOWME_TESTING") == "1" or any(
    module_name in sys.modules for module_name in ("pytest", "unittest")
):
    os.environ["PYTHON_DOTENV_DISABLED"] = "1"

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
_public = urlsplit(KNOWME_MCP_PUBLIC_URL)
if (_resource.scheme, _resource.netloc, _resource.path) != (_public.scheme, _public.netloc, "/mcp"):
    raise RuntimeError("KNOWME_MCP_RESOURCE_URL must exactly match KNOWME_MCP_PUBLIC_URL plus /mcp")
def _internal_http_url(name: str, default: str) -> str:
    value = os.getenv(name, default).strip().rstrip("/")
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username
            or parsed.password or parsed.query or parsed.fragment):
        raise RuntimeError(f"{name} must be an absolute HTTP(S) URL without credentials, query or fragment")
    if parsed.scheme == "http" and not _is_private_network_host(parsed.hostname or ""):
        raise RuntimeError(f"{name} must use HTTPS unless it targets a local or private-network host")
    return value


def _is_private_network_host(host: str) -> bool:
    host = host.lower().rstrip(".")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host in {"localhost", "localhost.localdomain"} or host.endswith((".internal", ".local")) or "." not in host
    return address.is_private or address.is_loopback or address.is_link_local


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

# Keep this value aligned with KNOWME_AGENT_SCOPES on the Flask OAuth service.
# The initial OAuth challenge must advertise every scope needed by the tools,
# otherwise a client can connect successfully but receive read-only tokens.
_MCP_OAUTH_SCOPE_ALLOWLIST = {
    "projects:read", "sites:read", "sites:write", "assets:read",
    "assets:write", "preview:read", "publish:request", "offline_access",
}
KNOWME_MCP_OAUTH_SCOPES = tuple(dict.fromkeys(
    item.strip()
    for item in os.getenv(
        "KNOWME_AGENT_SCOPES",
        "projects:read,sites:read,sites:write,assets:read,assets:write,publish:request,offline_access",
    ).split(",")
    if item.strip()
))
_REQUIRED_MCP_TOOL_SCOPES = {
    "projects:read", "sites:read", "sites:write", "assets:read",
    "assets:write", "publish:request", "offline_access",
}
if (
    not KNOWME_MCP_OAUTH_SCOPES
    or not _REQUIRED_MCP_TOOL_SCOPES.issubset(KNOWME_MCP_OAUTH_SCOPES)
    or not set(KNOWME_MCP_OAUTH_SCOPES).issubset(_MCP_OAUTH_SCOPE_ALLOWLIST)
):
    raise RuntimeError(
        "KNOWME_AGENT_SCOPES must include the scopes used by the published MCP tools "
        "(projects:read, sites:read, sites:write, assets:read, assets:write, "
        "publish:request, offline_access) and contain only supported MCP scopes"
    )

if len(KNOWME_INTERNAL_API_SECRET) < 32 and (os.getenv("APP_ENV", "").lower() == "production" or os.getenv("RENDER", "").lower() == "true"):
    raise RuntimeError("KNOWME_INTERNAL_API_SECRET must contain at least 32 characters")

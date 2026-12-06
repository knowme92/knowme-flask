"""Configuration for KNOWME external-agent integrations.

The Flask application remains the system of record. This package never reads
provider API keys and never exposes the admin session to external agents.
"""

from __future__ import annotations

import json
import ipaddress
import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit


DEFAULT_SITE_URL = "https://knowme-studio.onrender.com"
DEFAULT_3D_ASSET_CATALOG = [
    {
        "id": "milky-way-galaxy",
        "title": "Our Milky Way Galaxy",
        "description": "A detailed Milky Way model for cinematic space-themed website sections and hero visuals.",
        "category": "space",
        "file": "models/milky_way_galaxy.glb",
        "format": "glb",
        "license": "CC BY 4.0 — attribution required",
        "source_url": "https://sketchfab.com/3d-models/our-milky-way-galaxy-f4d5ff16b66c4ed38bc07402030cbc30",
    },
    {
        "id": "black-hole",
        "title": "Theia Prime F — The Black Hole",
        "description": "A black-hole model for immersive, space-inspired website visuals.",
        "category": "space",
        "file": "models/black_hole.glb",
        "format": "glb",
        "license": "CC BY 4.0 — attribution required",
        "source_url": "https://sketchfab.com/3d-models/theia-prime-f-the-black-hole-ebe9353f4766419e8b52ff0243e749a2",
    },
]


def _env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _clean_base_url(value: str, name: str) -> str:
    value = value.strip().rstrip("/")
    parsed = urlsplit(value)
    if parsed.scheme not in {"https", "http"} or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise RuntimeError(f"{name} must be an absolute HTTP(S) URL without query or fragment")
    if parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError(f"{name} must use HTTPS outside local development")
    return value


def _clean_internal_base_url(value: str, name: str) -> str:
    """Allow HTTP only for local/private service networking."""
    value = value.strip().rstrip("/")
    parsed = urlsplit(value)
    if (parsed.scheme not in {"https", "http"} or not parsed.netloc or parsed.username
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



def load_asset_catalog() -> tuple[dict, ...]:
    """Load the safe, license-verified catalog without initializing OAuth/SMTP settings."""
    # Default to repository models with known licenses. Older deployments may
    # still have KNOWME_3D_ASSET_CATALOG_JSON=[] from an earlier example; do not
    # silently hide the approved assets unless explicitly requested.
    catalog_raw = os.getenv("KNOWME_3D_ASSET_CATALOG_JSON")
    try:
        if catalog_raw is None or not catalog_raw.strip():
            catalog_data = DEFAULT_3D_ASSET_CATALOG
        else:
            catalog_data = json.loads(catalog_raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError("KNOWME_3D_ASSET_CATALOG_JSON must be valid JSON") from exc

    if catalog_data == [] and not _env_bool("KNOWME_DISABLE_DEFAULT_3D_ASSETS", False):
        catalog_data = DEFAULT_3D_ASSET_CATALOG
    if not isinstance(catalog_data, list):
        raise RuntimeError("KNOWME_3D_ASSET_CATALOG_JSON must contain a JSON array")

    catalog: list[dict] = []
    seen_ids: set[str] = set()
    for item in catalog_data:
        if not isinstance(item, dict):
            raise RuntimeError("Every 3D asset catalog entry must be an object")

        asset_id = str(item.get("id", "")).strip()
        title = str(item.get("title", "")).strip()
        file_path = str(item.get("file", "")).strip()
        license_name = str(item.get("license", "")).strip()

        if (
            not asset_id
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", asset_id)
            or not title
            or not file_path
            or not license_name
        ):
            raise RuntimeError("Each 3D asset needs a safe id, title, file and verified license fields")
        if asset_id in seen_ids:
            raise RuntimeError(f"Duplicate 3D asset id: {asset_id}")

        normalized_path = file_path.replace("\\", "/")
        if file_path.startswith(("/", "\\")) or ".." in normalized_path.split("/"):
            raise RuntimeError(f"3D asset file path must be relative: {asset_id}")
        if not normalized_path.startswith("models/") or not normalized_path.lower().endswith((".glb", ".gltf")):
            raise RuntimeError(f"3D asset file must be below static/models and be GLB/glTF: {asset_id}")

        preview_image = str(item.get("preview_image", ""))[:500]
        if preview_image and not preview_image.startswith("/static/"):
            raise RuntimeError(f"3D asset preview_image must be a local /static/ path: {asset_id}")

        source_url = str(item.get("source_url", "")).strip()[:500]
        if source_url:
            source_parts = urlsplit(source_url)
            if (
                source_parts.scheme != "https"
                or not source_parts.netloc
                or source_parts.username
                or source_parts.password
            ):
                raise RuntimeError(f"3D asset source_url must be an absolute HTTPS URL: {asset_id}")

        seen_ids.add(asset_id)
        catalog.append({
            "id": asset_id[:80],
            "title": title[:120],
            "description": str(item.get("description", ""))[:500],
            "category": str(item.get("category", "other"))[:60],
            "preview_image": preview_image,
            "file": normalized_path[:300],
            "format": "glb" if normalized_path.lower().endswith(".glb") else "gltf",
            "license": license_name[:180],
            "source_url": source_url,
        })

    return tuple(catalog)


@dataclass(frozen=True)
class IntegrationSettings:
    site_url: str
    mcp_public_url: str
    mcp_resource_url: str
    internal_api_base_url: str
    internal_api_secret: str
    token_pepper: str
    email_enabled: bool
    smtp_host: str
    smtp_port: int
    smtp_username: str
    smtp_password: str
    email_from: str
    email_reply_to: str
    email_use_ssl: bool
    access_token_seconds: int
    refresh_token_days: int
    claim_token_minutes: int
    login_token_minutes: int
    oauth_code_seconds: int
    allowed_scopes: tuple[str, ...]
    allowed_agent_hosts: tuple[str, ...]
    asset_catalog: tuple[dict, ...]

    @classmethod
    def from_env(cls) -> "IntegrationSettings":
        site_url = _clean_base_url(
            os.getenv("KNOWME_PUBLIC_BASE_URL", DEFAULT_SITE_URL),
            "KNOWME_PUBLIC_BASE_URL",
        )
        mcp_public_url = _clean_base_url(
            os.getenv("KNOWME_MCP_PUBLIC_URL", "https://knowme-mcp.onrender.com"),
            "KNOWME_MCP_PUBLIC_URL",
        )
        resource_url = os.getenv("KNOWME_MCP_RESOURCE_URL", f"{mcp_public_url}/mcp").strip().rstrip("/")
        parsed_resource = urlsplit(resource_url)
        parsed_mcp_public = urlsplit(mcp_public_url)
        if parsed_resource.scheme not in {"https", "http"} or not parsed_resource.netloc or parsed_resource.username or parsed_resource.password or parsed_resource.query or parsed_resource.fragment:
            raise RuntimeError("KNOWME_MCP_RESOURCE_URL must be an absolute URL without query or fragment")
        if parsed_resource.scheme != "https" and parsed_resource.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise RuntimeError("KNOWME_MCP_RESOURCE_URL must use HTTPS in production")
        if (parsed_resource.scheme, parsed_resource.netloc, parsed_resource.path) != (parsed_mcp_public.scheme, parsed_mcp_public.netloc, "/mcp"):
            raise RuntimeError("KNOWME_MCP_RESOURCE_URL must exactly match KNOWME_MCP_PUBLIC_URL plus /mcp")

        internal_api_base = _clean_internal_base_url(
            os.getenv("KNOWME_INTERNAL_API_BASE_URL", site_url),
            "KNOWME_INTERNAL_API_BASE_URL",
        )
        smtp_port = int(os.getenv("AGENT_SMTP_PORT", "587"))
        if not 1 <= smtp_port <= 65535:
            raise RuntimeError("AGENT_SMTP_PORT must be between 1 and 65535")

        scopes = tuple(
            item.strip()
            for item in os.getenv(
                "KNOWME_AGENT_SCOPES",
                "projects:read,sites:read,sites:write,assets:read,assets:write,publish:request,offline_access",
            ).split(",")
            if item.strip()
        )
        supported = {
            "projects:read", "sites:read", "sites:write", "assets:read", "assets:write",
            "preview:read", "publish:request", "offline_access",
        }
        if not scopes or not set(scopes).issubset(supported):
            raise RuntimeError("KNOWME_AGENT_SCOPES contains an unsupported scope")

        catalog = list(load_asset_catalog())

        return cls(
            site_url=site_url,
            mcp_public_url=mcp_public_url,
            mcp_resource_url=resource_url,
            internal_api_base_url=internal_api_base,
            internal_api_secret=os.getenv("KNOWME_INTERNAL_API_SECRET", "").strip(),
            token_pepper=os.getenv("AGENT_TOKEN_PEPPER", "").strip() or os.getenv("SECRET_KEY", "").strip(),
            email_enabled=_env_bool("AGENT_EMAIL_ENABLED", False),
            smtp_host=os.getenv("AGENT_SMTP_HOST", "").strip(),
            smtp_port=smtp_port,
            smtp_username=os.getenv("AGENT_SMTP_USERNAME", ""),
            smtp_password=os.getenv("AGENT_SMTP_PASSWORD", ""),
            email_from=os.getenv("AGENT_EMAIL_FROM", "").strip(),
            email_reply_to=os.getenv("AGENT_EMAIL_REPLY_TO", "").strip(),
            email_use_ssl=_env_bool("AGENT_SMTP_USE_SSL", False),
            access_token_seconds=int(os.getenv("AGENT_ACCESS_TOKEN_SECONDS", "3600")),
            refresh_token_days=int(os.getenv("AGENT_REFRESH_TOKEN_DAYS", "30")),
            claim_token_minutes=int(os.getenv("AGENT_CLAIM_TOKEN_MINUTES", "30")),
            login_token_minutes=int(os.getenv("AGENT_LOGIN_TOKEN_MINUTES", "15")),
            oauth_code_seconds=int(os.getenv("AGENT_OAUTH_CODE_SECONDS", "180")),
            allowed_scopes=scopes,
            allowed_agent_hosts=tuple(
                h.strip().lower() for h in os.getenv("KNOWME_MCP_ALLOWED_HOSTS", "localhost:8000,127.0.0.1:8000").split(",") if h.strip()
            ),
            asset_catalog=tuple(catalog),
        )


class _SettingsProxy:
    """Build strict OAuth/MCP/SMTP settings only when external agents are enabled."""

    def __init__(self) -> None:
        self._value: IntegrationSettings | None = None

    def _load(self) -> IntegrationSettings:
        if self._value is None:
            self._value = IntegrationSettings.from_env()
        return self._value

    def __getattr__(self, name: str):
        return getattr(self._load(), name)


settings = _SettingsProxy()


def assert_production_secrets() -> None:
    """Fail closed when the integration is explicitly enabled in production."""
    production = os.getenv("APP_ENV", "").strip().lower() == "production" or os.getenv("RENDER", "").lower() == "true"
    enabled = _env_bool("KNOWME_EXTERNAL_AGENTS_ENABLED", False)
    if production and enabled:
        if len(settings.internal_api_secret) < 32:
            raise RuntimeError("KNOWME_INTERNAL_API_SECRET must contain at least 32 characters")
        pepper = os.getenv("AGENT_TOKEN_PEPPER", "").strip()
        app_secret = os.getenv("SECRET_KEY", "").strip()
        if len(pepper) < 32:
            raise RuntimeError("AGENT_TOKEN_PEPPER must be an independent secret of at least 32 characters")
        if pepper in {settings.internal_api_secret, app_secret}:
            raise RuntimeError("AGENT_TOKEN_PEPPER must be different from the Flask and internal API secrets")
        if settings.internal_api_secret == app_secret:
            raise RuntimeError("KNOWME_INTERNAL_API_SECRET must be different from the Flask SECRET_KEY")
        if not settings.email_enabled or not settings.smtp_host or not settings.email_from:
            raise RuntimeError("Agent email delivery must be configured before enabling external agents")
        if bool(settings.smtp_username) != bool(settings.smtp_password):
            raise RuntimeError("AGENT_SMTP_USERNAME and AGENT_SMTP_PASSWORD must be configured together")

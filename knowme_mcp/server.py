"""Production-oriented Streamable HTTP MCP server for KNOWME Studio.

The Flask application is the OAuth authorization server and application data
system. This independent ASGI service is only the protected MCP resource.
"""

from __future__ import annotations

from contextlib import asynccontextmanager

from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Mount, Route

from .config import (
    KNOWME_MCP_ALLOWED_HOSTS,
    KNOWME_MCP_ALLOWED_ORIGINS,
    KNOWME_MCP_PUBLIC_URL,
    KNOWME_MCP_RESOURCE_URL,
    KNOWME_PUBLIC_BASE_URL,
)
from .security.bearer_middleware import KnowmeBearerMiddleware
from .tools.assets_3d import knowme_add_3d_asset, knowme_search_3d_assets
from .tools.deployment import knowme_get_publish_approval, knowme_request_publish
from .tools.projects import knowme_get_project, knowme_list_projects
from .tools.website import knowme_create_website_draft, knowme_get_website_draft


mcp = MCPServer("KNOWME Studio External Agent Gateway")


@mcp.tool()
async def list_projects() -> dict:
    """List projects explicitly authorized for this connection."""
    return await knowme_list_projects()


@mcp.tool()
async def get_project() -> dict:
    """Read the selected KNOWME project brief without contact details."""
    return await knowme_get_project()


@mcp.tool()
async def create_website_draft(html: str, css: str, js: str = "") -> dict:
    """Create a validated website draft and return the owner's private KNOWME workspace URL.

    After saving, tell the user to open workspace_url to see the live preview.
    For a model attached with add_3d_asset, add a matching HTML element such as
    <div data-knowme-3d-asset=\"milky-way-galaxy\"></div>. Only project-attached
    assets are rendered. This creates a private draft; it does not publish the
    public domain.
    """
    return await knowme_create_website_draft(html=html, css=css, js=js)


@mcp.tool()
async def get_website_draft() -> dict:
    """Read the latest saved HTML/CSS/JS draft revision."""
    return await knowme_get_website_draft()


@mcp.tool()
async def search_3d_assets(query: str = "", category: str = "") -> dict:
    """Search the KNOWME approved, license-checked GLB/glTF catalog and the
    Sketchfab models that the owner has imported into this exact project.

    The owner may already have selected models in Start Project. Attach any
    additional imported model with add_3d_asset before using its HTML placeholder.
    Sketchfab downloads are never initiated by an AI agent; the project owner
    must authorize Sketchfab and import the model in KNOWME first.
    """
    return await knowme_search_3d_assets(query=query, category=category)


@mcp.tool()
async def add_3d_asset(asset_id: str) -> dict:
    """Attach an approved 3D asset to the selected project using its asset ID.

    Include <div data-knowme-3d-asset=\"ASSET_ID\"></div> in the website HTML
    so the private KNOWME workspace can render the attached model.
    """
    return await knowme_add_3d_asset(asset_id=asset_id)


@mcp.tool()
async def request_publish() -> dict:
    """Request project-owner approval to publish the latest draft. Does not deploy."""
    return await knowme_request_publish()


@mcp.tool()
async def get_publish_approval(approval_id: str) -> dict:
    """Check whether the project owner approved or rejected a publication request."""
    return await knowme_get_publish_approval(approval_id=approval_id)


async def health(_: Request) -> JSONResponse:
    return JSONResponse({"status": "ok", "service": "knowme-mcp", "version": "0.1.0"})


async def protected_resource_metadata(_: Request) -> JSONResponse:
    """RFC 9728 resource metadata for the MCP resource identifier."""
    return JSONResponse({
        "resource": KNOWME_MCP_RESOURCE_URL,
        "authorization_servers": [KNOWME_PUBLIC_BASE_URL],
        "scopes_supported": [
            "projects:read", "sites:read", "sites:write", "assets:read",
            "assets:write", "preview:read", "publish:request", "offline_access",
        ],
        "bearer_methods_supported": ["header"],
        "resource_documentation": f"{KNOWME_PUBLIC_BASE_URL}/integrations",
    }, headers={"Cache-Control": "public, max-age=300"})


@asynccontextmanager
async def lifespan(_: Starlette):
    # Mounting a sub-app suppresses that sub-app's lifespan, so the host owns
    # the MCP session manager lifecycle explicitly.
    async with mcp.session_manager.run():
        yield


transport_security = TransportSecuritySettings(
    enable_dns_rebinding_protection=True,
    allowed_hosts=list(KNOWME_MCP_ALLOWED_HOSTS),
    allowed_origins=list(KNOWME_MCP_ALLOWED_ORIGINS),
)

mcp_http_app = mcp.streamable_http_app(transport_security=transport_security)
cors_middleware = []
if KNOWME_MCP_ALLOWED_ORIGINS:
    cors_middleware.append(Middleware(
        CORSMiddleware,
        allow_origins=list(KNOWME_MCP_ALLOWED_ORIGINS),
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=[
            "Accept", "Authorization", "Content-Type", "Last-Event-ID",
            "Mcp-Method", "Mcp-Name", "Mcp-Protocol-Version", "Mcp-Session-Id",
        ],
        expose_headers=["Mcp-Session-Id", "WWW-Authenticate", "Retry-After"],
        allow_credentials=False,
    ))

host_app = Starlette(
    routes=[
        Route("/health", health, methods=["GET"]),
        # RFC 9728 permits both root discovery and a path-derived discovery URL.
        # MCP clients typically try the path-derived location for resource URLs
        # ending in /mcp, then fall back to the root location.
        Route("/.well-known/oauth-protected-resource", protected_resource_metadata, methods=["GET"]),
        Route("/.well-known/oauth-protected-resource/mcp", protected_resource_metadata, methods=["GET"]),
        Mount("/", app=mcp_http_app),
    ],
    middleware=cors_middleware,
    lifespan=lifespan,
)

# Authentication wraps MCP after transport host/origin protections. Health and
# OAuth discovery metadata remain publicly readable; /mcp always needs a token.
app = KnowmeBearerMiddleware(host_app)

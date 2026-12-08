"""ASGI middleware that validates every MCP request against the Flask OAuth AS."""

from __future__ import annotations

import json

import httpx
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from ..config import (
    KNOWME_INTERNAL_API_BASE_URL,
    KNOWME_INTERNAL_API_SECRET,
    KNOWME_MCP_PUBLIC_URL,
    KNOWME_MCP_RESOURCE_URL,
    KNOWME_MCP_ALLOWED_HOSTS,
    KNOWME_MCP_ALLOWED_ORIGINS,
    KNOWME_INTERNAL_TIMEOUT_SECONDS,
)
from ..context import AgentRequestContext, current_agent_context


class KnowmeBearerMiddleware:
    """Protect /mcp while leaving discovery and health metadata publicly readable."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.resource_metadata_url = f"{KNOWME_MCP_PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path", "").rstrip("/") != "/mcp":
            await self.app(scope, receive, send)
            return

        header_values: dict[str, list[str]] = {}
        for key, value in scope.get("headers", []):
            header_values.setdefault(key.decode("latin1").lower(), []).append(value.decode("latin1"))
        if any(len(header_values.get(name, [])) > 1 for name in ("host", "origin", "authorization")):
            await JSONResponse({"error": "Duplicate security header"}, status_code=400)(scope, receive, send)
            return
        headers = {name: values[0] for name, values in header_values.items()}
        host = headers.get("host", "").strip().lower()
        allowed_host = any(
            host == item or (item.endswith(":*") and host.startswith(item[:-1]))
            for item in KNOWME_MCP_ALLOWED_HOSTS
        )
        if not allowed_host:
            await JSONResponse({"error": "Invalid Host header"}, status_code=400)(scope, receive, send)
            return
        origin = headers.get("origin", "")
        allowed_origins = {item.strip().rstrip("/").lower() for item in KNOWME_MCP_ALLOWED_ORIGINS}
        if origin and (origin != origin.strip() or origin.endswith("/") or origin.lower() not in allowed_origins):
            # The official SDK only checks Origin when an allowlist is passed.
            # Fail closed when a browser Origin is present and no exact trusted
            # origin has been configured; server-to-server MCP requests usually
            # omit Origin and continue through bearer validation below.
            await JSONResponse({"error": "Invalid Origin header"}, status_code=403)(scope, receive, send)
            return
        # The outer Starlette CORSMiddleware answers approved browser preflights.
        # They must pass host validation but do not carry a bearer token.
        if scope.get("method") == "OPTIONS" and origin.lower() in allowed_origins:
            await self.app(scope, receive, send)
            return
        auth = headers.get("authorization", "")
        scheme, _, raw_token = auth.partition(" ")
        if scheme.lower() != "bearer" or not raw_token or len(raw_token) > 4096:
            await self._unauthorized(scope, receive, send)
            return
        if len(KNOWME_INTERNAL_API_SECRET) < 32:
            await JSONResponse({"error": "MCP internal authentication is not configured"}, status_code=503)(scope, receive, send)
            return

        try:
            timeout = httpx.Timeout(KNOWME_INTERNAL_TIMEOUT_SECONDS, connect=5.0)
            async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
                async with client.stream(
                    "POST",
                    f"{KNOWME_INTERNAL_API_BASE_URL}/integrations/internal/agent/validate",
                    headers={
                        "Authorization": f"Bearer {raw_token.strip()}",
                        "X-KNOWME-INTERNAL-KEY": KNOWME_INTERNAL_API_SECRET,
                        "Accept": "application/json",
                    },
                ) as response:
                    if response.status_code in {401, 403}:
                        await self._unauthorized(scope, receive, send)
                        return
                    if response.status_code != 200:
                        await JSONResponse({"error": "KNOWME authorization service returned an error"}, status_code=503)(scope, receive, send)
                        return
                    declared_length = response.headers.get("content-length", "")
                    if declared_length.isdigit() and int(declared_length) > 65_536:
                        await JSONResponse({"error": "Invalid authorization response"}, status_code=503)(scope, receive, send)
                        return
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        body.extend(chunk)
                        if len(body) > 65_536:
                            await JSONResponse({"error": "Invalid authorization response"}, status_code=503)(scope, receive, send)
                            return
        except httpx.RequestError:
            await JSONResponse({"error": "KNOWME authorization service is unavailable"}, status_code=503)(scope, receive, send)
            return

        try:
            if not response.headers.get("content-type", "").lower().startswith("application/json"):
                await JSONResponse({"error": "Invalid authorization response"}, status_code=503)(scope, receive, send)
                return
            data = json.loads(bytes(body).decode("utf-8"))
            if not isinstance(data, dict) or data.get("active") is not True:
                raise ValueError("Token validation did not return an active principal")
            scopes = data["scopes"]
            if not isinstance(scopes, list) or not scopes or any(not isinstance(item, str) for item in scopes):
                raise ValueError("Invalid token scopes")
            if str(data["resource"]) != KNOWME_MCP_RESOURCE_URL:
                raise ValueError("The authorization response is for another MCP resource")
            identity_id = str(data["identity_id"]).strip()
            client_id = str(data["client_id"]).strip()
            if not identity_id or not client_id:
                raise ValueError("Missing token principal")
            principal = AgentRequestContext(
                access_token=raw_token.strip(),
                identity_id=identity_id,
                project_request_id=int(data["project_request_id"]),
                client_id=client_id,
                scopes=tuple(dict.fromkeys(scopes)),
            )
        except (KeyError, TypeError, ValueError, UnicodeDecodeError, json.JSONDecodeError):
            await JSONResponse({"error": "Invalid authorization response"}, status_code=503)(scope, receive, send)
            return

        token = current_agent_context.set(principal)
        try:
            await self.app(scope, receive, send)
        finally:
            current_agent_context.reset(token)

    async def _unauthorized(self, scope: Scope, receive: Receive, send: Send) -> None:
        header = f'Bearer resource_metadata="{self.resource_metadata_url}", scope="projects:read"'
        response_headers = {"WWW-Authenticate": header, "Cache-Control": "no-store"}
        request_headers = {
            key.decode("latin1").lower(): value.decode("latin1")
            for key, value in scope.get("headers", [])
        }
        origin = request_headers.get("origin", "").rstrip("/")
        if origin and origin in KNOWME_MCP_ALLOWED_ORIGINS:
            response_headers.update({
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Expose-Headers": "WWW-Authenticate, Retry-After",
                "Vary": "Origin",
            })
        response = JSONResponse(
            {"error": "unauthorized", "message": "Connect this MCP server through OAuth 2.1"},
            status_code=401,
            headers=response_headers,
        )
        await response(scope, receive, send)

"""ASGI OAuth enforcement for KNOWME's Streamable HTTP MCP resource.

Tool discovery and MCP session setup are public. Every project-scoped tool
call is authenticated and checked against its individual OAuth scope before
it is allowed to reach the MCP handler.
"""

from __future__ import annotations

import json

import httpx
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from ..config import (
    KNOWME_INTERNAL_API_BASE_URL,
    KNOWME_INTERNAL_API_SECRET,
    KNOWME_MCP_PUBLIC_URL,
    KNOWME_MCP_RESOURCE_URL,
    KNOWME_MCP_OAUTH_SCOPES,
    KNOWME_MCP_ALLOWED_HOSTS,
    KNOWME_MCP_ALLOWED_ORIGINS,
    KNOWME_INTERNAL_TIMEOUT_SECONDS,
)
from ..context import AgentRequestContext, current_agent_context


_TOOL_REQUIRED_SCOPES = {
    "list_projects": "projects:read",
    "get_project": "projects:read",
    "get_website_draft": "sites:read",
    "create_website_draft": "sites:write",
    "search_3d_assets": "assets:read",
    "add_3d_asset": "assets:write",
    "request_publish": "publish:request",
    "get_publish_approval": "projects:read",
}
_PUBLIC_MCP_METHODS = {
    "initialize",
    "notifications/initialized",
    "notifications/cancelled",
    "ping",
    "tools/list",
}
_MAX_MCP_REQUEST_BYTES = 512 * 1024


class KnowmeBearerMiddleware:
    """Expose MCP discovery, then enforce OAuth for every protected tool call."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.resource_metadata_url = f"{KNOWME_MCP_PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"
        self.allowed_origins = {item.strip().rstrip("/").lower() for item in KNOWME_MCP_ALLOWED_ORIGINS}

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
        if origin and (origin != origin.strip() or origin.endswith("/") or origin.lower() not in self.allowed_origins):
            await JSONResponse({"error": "Invalid Origin header"}, status_code=403)(scope, receive, send)
            return

        # The outer Starlette CORSMiddleware answers approved browser preflights.
        if scope.get("method") == "OPTIONS" and origin.lower() in self.allowed_origins:
            await self.app(scope, receive, send)
            return

        request_data = None
        replay_receive = receive
        if scope.get("method") == "POST":
            try:
                request_body, replay_receive = await self._capture_body(receive, headers)
            except ValueError as exc:
                await JSONResponse({"error": str(exc)}, status_code=413)(scope, receive, send)
                return
            try:
                request_data = json.loads(request_body.decode("utf-8")) if request_body else None
            except (UnicodeDecodeError, json.JSONDecodeError):
                request_data = None

        # MCP's initialize/list handshake does not reveal customer data. Keeping
        # it public lets ChatGPT scan tools before the user links their account.
        if self._is_public_control_request(request_data):
            await self.app(scope, replay_receive, send)
            return

        method = request_data.get("method") if isinstance(request_data, dict) else None
        request_id = request_data.get("id") if isinstance(request_data, dict) else None
        tool_name = None
        if method == "tools/call":
            params = request_data.get("params")
            if isinstance(params, dict) and isinstance(params.get("name"), str):
                tool_name = params["name"]
            if not isinstance(request_id, (str, int)) or isinstance(request_id, bool):
                await self._unauthorized(scope, receive, send)
                return

        auth = headers.get("authorization", "")
        scheme, _, raw_token = auth.partition(" ")
        if scheme.lower() != "bearer" or not raw_token or len(raw_token) > 4096:
            if method == "tools/call" and request_id is not None:
                await self._tool_auth_required(
                    scope, receive, send, request_id,
                    self._tool_scope(tool_name),
                    error="invalid_token",
                    description="Connect your KNOWME project to use this tool.",
                )
            else:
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
                        if method == "tools/call" and request_id is not None:
                            await self._tool_auth_required(
                                scope, receive, send, request_id,
                                self._tool_scope(tool_name),
                                error="invalid_token",
                                description="Your KNOWME authorization is expired or unavailable. Reconnect to continue.",
                            )
                        else:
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
                    content_type = response.headers.get("content-type", "").lower()
        except httpx.RequestError:
            await JSONResponse({"error": "KNOWME authorization service is unavailable"}, status_code=503)(scope, receive, send)
            return

        try:
            if not content_type.startswith("application/json"):
                raise ValueError("Unexpected authorization response content type")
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
            if method == "tools/call" and request_id is not None:
                await self._tool_auth_required(
                    scope, receive, send, request_id,
                    self._tool_scope(tool_name),
                    error="invalid_token",
                    description="KNOWME could not validate this authorization. Reconnect to continue.",
                )
            else:
                await JSONResponse({"error": "Invalid authorization response"}, status_code=503)(scope, receive, send)
            return

        required_scope = self._tool_scope(tool_name) if method == "tools/call" else None
        if required_scope and required_scope not in principal.scopes:
            await self._tool_auth_required(
                scope, receive, send, request_id, required_scope,
                error="insufficient_scope",
                description=f"Grant the {required_scope} permission to use this KNOWME tool.",
            )
            return

        token = current_agent_context.set(principal)
        try:
            await self.app(scope, replay_receive, send)
        finally:
            current_agent_context.reset(token)

    async def _capture_body(self, receive: Receive, headers: dict[str, str]) -> tuple[bytes, Receive]:
        declared_length = headers.get("content-length", "")
        if declared_length.isdigit() and int(declared_length) > _MAX_MCP_REQUEST_BYTES:
            raise ValueError("MCP request body is too large")
        chunks = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                break
            if message["type"] != "http.request":
                continue
            chunks.extend(message.get("body", b""))
            if len(chunks) > _MAX_MCP_REQUEST_BYTES:
                raise ValueError("MCP request body is too large")
            if not message.get("more_body", False):
                break
        body = bytes(chunks)
        replayed = False

        async def replay() -> dict:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        return body, replay

    @staticmethod
    def _is_public_control_request(data: object) -> bool:
        if isinstance(data, dict):
            return data.get("method") in _PUBLIC_MCP_METHODS
        if isinstance(data, list) and data:
            return all(isinstance(item, dict) and item.get("method") in _PUBLIC_MCP_METHODS for item in data)
        return False

    @staticmethod
    def _tool_scope(tool_name: str | None) -> str | None:
        return _TOOL_REQUIRED_SCOPES.get(tool_name or "")

    async def _tool_auth_required(
        self,
        scope: Scope,
        receive: Receive,
        send: Send,
        request_id: object,
        required_scope: str | None,
        *,
        error: str,
        description: str,
    ) -> None:
        if required_scope:
            requested_scopes = list(dict.fromkeys(("projects:read", required_scope, "offline_access")))
            # The Flask authorization flow deliberately requires project-read
            # access and issues refresh tokens only with offline_access.
            scope_value = " ".join(
                item for item in requested_scopes if item in KNOWME_MCP_OAUTH_SCOPES
            )
        else:
            scope_value = " ".join(KNOWME_MCP_OAUTH_SCOPES)
        challenge = (
            f'Bearer resource_metadata="{self.resource_metadata_url}", '
            f'error="{error}", error_description="{description}", scope="{scope_value}"'
        )
        await JSONResponse(
            {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": {
                    "content": [{"type": "text", "text": description}],
                    "_meta": {"mcp/www_authenticate": [challenge]},
                    "isError": True,
                },
            },
            status_code=200,
            headers={"Cache-Control": "no-store"},
        )(scope, receive, send)

    async def _unauthorized(self, scope: Scope, receive: Receive, send: Send) -> None:
        required_scopes = " ".join(KNOWME_MCP_OAUTH_SCOPES)
        header = f'Bearer resource_metadata="{self.resource_metadata_url}", scope="{required_scopes}"'
        response_headers = {"WWW-Authenticate": header, "Cache-Control": "no-store"}
        request_headers = {
            key.decode("latin1").lower(): value.decode("latin1")
            for key, value in scope.get("headers", [])
        }
        origin = request_headers.get("origin", "").rstrip("/").lower()
        if origin and origin in self.allowed_origins:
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

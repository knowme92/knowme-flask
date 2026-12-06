"""Narrow, authenticated MCP-to-Flask service client.

All MCP tools use this module. It only allows fixed internal Agent API paths,
never accepts arbitrary URLs, disables proxy inheritance and never logs tokens.
"""

from __future__ import annotations

import json
from typing import Any

import httpx

from ..config import (
    KNOWME_INTERNAL_API_BASE_URL,
    KNOWME_INTERNAL_API_SECRET,
    KNOWME_INTERNAL_TIMEOUT_SECONDS,
)
from ..context import get_current_agent_context


_MAX_RESPONSE_BYTES = 1_000_000
_ALLOWED_PREFIX = "/integrations/internal/agent/"


class KnowmeAPIError(RuntimeError):
    def __init__(self, message: str, *, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


async def call_knowme_api(
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    payload: dict[str, Any] | None = None,
) -> dict:
    context = get_current_agent_context()
    method = str(method).upper()
    if method not in {"GET", "POST"}:
        raise ValueError("Unsupported internal API method")
    if not isinstance(path, str) or not path.startswith(_ALLOWED_PREFIX) or "?" in path or "#" in path or ".." in path.split("/"):
        raise ValueError("Unsupported internal Agent API path")
    if len(KNOWME_INTERNAL_API_SECRET) < 32:
        raise KnowmeAPIError("KNOWME internal Agent API is not configured", status_code=503)

    url = KNOWME_INTERNAL_API_BASE_URL.rstrip("/") + path
    headers = {
        "Authorization": f"Bearer {context.access_token}",
        "X-KNOWME-INTERNAL-KEY": KNOWME_INTERNAL_API_SECRET,
        "Accept": "application/json",
    }
    timeout = httpx.Timeout(max(2.0, min(KNOWME_INTERNAL_TIMEOUT_SECONDS, 45.0)), connect=5.0)
    try:
        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
            limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
        ) as client:
            async with client.stream(
                method,
                url,
                headers=headers,
                params=params if method == "GET" else None,
                json=payload if method == "POST" else None,
            ) as response:
                declared_length = response.headers.get("content-length", "")
                if declared_length.isdigit() and int(declared_length) > _MAX_RESPONSE_BYTES:
                    raise KnowmeAPIError("KNOWME returned an oversized internal response", status_code=502)
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > _MAX_RESPONSE_BYTES:
                        raise KnowmeAPIError("KNOWME returned an oversized internal response", status_code=502)
                status_code = response.status_code
                content_type = response.headers.get("content-type", "").lower()
    except httpx.TimeoutException:
        raise KnowmeAPIError("KNOWME authorization service timed out", status_code=503) from None
    except httpx.RequestError:
        raise KnowmeAPIError("KNOWME authorization service is unavailable", status_code=503) from None

    if status_code in {401, 403}:
        raise KnowmeAPIError("The KNOWME project connection is no longer authorized", status_code=status_code)
    if status_code >= 500:
        raise KnowmeAPIError("KNOWME could not complete the requested operation", status_code=503)
    if not content_type.startswith("application/json"):
        raise KnowmeAPIError("KNOWME returned an unexpected internal response", status_code=502)
    try:
        data = json.loads(bytes(body).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise KnowmeAPIError("KNOWME returned invalid internal JSON", status_code=502) from None
    if not isinstance(data, dict):
        raise KnowmeAPIError("KNOWME returned an invalid internal payload", status_code=502)

    if status_code >= 400:
        message = data.get("error")
        safe_message = str(message)[:240] if isinstance(message, str) and message else "KNOWME rejected the requested operation"
        raise KnowmeAPIError(safe_message, status_code=status_code)
    return data

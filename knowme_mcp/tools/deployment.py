"""Publication-request tools backed by the KNOWME production deployment adapter."""

import re

from ..services.knowme_api import call_knowme_api


async def knowme_request_publish() -> dict:
    """Request owner approval to publish the latest validated static website draft.

    KNOWME does not deploy on this call. The project owner must approve the
    request in the KNOWME approvals page. After approval, the Flask deployment
    adapter uploads the isolated static site and selected licensed 3D assets to
    the configured Cloudflare Workers for Platforms namespace. The response
    includes the approval_id and draft revision.
    """
    return await call_knowme_api("POST", "/integrations/internal/agent/publish-request", payload={})


async def knowme_get_publish_approval(approval_id: str) -> dict:
    """Check owner approval, deployment status and public_url for a website draft."""
    if not isinstance(approval_id, str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", approval_id):
        raise ValueError("Invalid approval_id")
    return await call_knowme_api(
        "GET", f"/integrations/internal/agent/approvals/{approval_id}"
    )

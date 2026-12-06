"""Approved KNOWME 3D asset catalog tools."""

import re

from ..services.knowme_api import call_knowme_api


async def knowme_search_3d_assets(query: str = "", category: str = "") -> dict:
    """Search only the owner-approved 3D asset catalog (GLB/glTF with verified license)."""
    return await call_knowme_api(
        "GET", "/integrations/internal/agent/assets",
        params={"q": query[:100], "category": category[:60]},
    )


async def knowme_add_3d_asset(asset_id: str) -> dict:
    """Attach an approved 3D asset to the authorized project by its catalog ID.

    After attaching it, include a container in the website HTML using the exact
    returned asset ID, for example: <div data-knowme-3d-asset=\"milky-way-galaxy\"></div>.
    KNOWME renders that attached GLB in the owner's private live preview.
    """
    if not isinstance(asset_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", asset_id):
        raise ValueError("Invalid asset_id")
    return await call_knowme_api(
        "POST", f"/integrations/internal/agent/assets/{asset_id}"
    )

"""Project-scoped MCP tools. OAuth grants authorize one project per connection."""

from __future__ import annotations

from ..services.knowme_api import call_knowme_api


async def knowme_get_project() -> dict:
    """Read the one project selected and authorized by the project owner."""
    return await call_knowme_api("GET", "/integrations/internal/agent/project")


async def knowme_list_projects() -> dict:
    """Return the project bound to this access token (not every customer project)."""
    project = await knowme_get_project()
    return {
        "projects": [project],
        "count": 1,
        "access_model": "one-project-per-authorization",
    }

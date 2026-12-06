"""Website draft tools. Submitted files are validated by KNOWME before storage."""

from ..services.knowme_api import call_knowme_api


async def knowme_create_website_draft(html: str, css: str, js: str = "") -> dict:
    """Save a new validated HTML/CSS/JS draft revision for the authorized project.

    This does not publish to the public domain or execute JavaScript on the server.
    The result includes workspace_url so the owner can open the private live preview.
    The HTML, CSS and JS are subject to KNOWME's restrictive static-site policy.
    """
    if len(html.encode("utf-8")) > 65_000 or len(css.encode("utf-8")) > 80_000 or len(js.encode("utf-8")) > 30_000:
        raise ValueError("Website draft exceeds the allowed per-file size limits")
    return await call_knowme_api(
        "POST", "/integrations/internal/agent/draft",
        payload={"html": html, "css": css, "js": js},
    )


async def knowme_get_website_draft() -> dict:
    """Read the latest saved website draft for the authorized project."""
    return await call_knowme_api("GET", "/integrations/internal/agent/draft")

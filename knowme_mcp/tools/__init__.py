"""MCP tools and shared KNOWME tool/permission catalog.

The catalog is intentionally dependency-free so both the Flask application and
the separately deployed MCP process can use the same names, schemas and scopes.
"""

from __future__ import annotations


def _object(properties: dict, required: list[str] | None = None) -> dict:
    schema = {"type": "object", "properties": properties, "additionalProperties": False}
    if required:
        schema["required"] = required
    return schema


_FILES = {
    "html": {"type": "string", "maxLength": 65000},
    "css": {"type": "string", "maxLength": 80000},
    "js": {"type": "string", "maxLength": 30000},
}
_FILE_PROPERTIES = _object(_FILES, ["html", "css"])

# Only tools with an implementation in the Flask services or the existing
# Start Project builder are listed. `mcp_name` keeps the already published MCP
# names stable while the internal runtime uses short logical names.
AGENT_TOOL_REGISTRY = {
    "get_project": {
        "description": "Read the authorized project brief and its approved assets.",
        "parameters": _object({}), "scope": "projects:read", "mcp_name": "knowme_get_project",
    },
    "get_project_configuration": {
        "description": "Read the project configuration and design requirements.",
        "parameters": _object({}), "scope": "projects:read", "mcp_name": "knowme_get_project",
    },
    "get_website_draft": {
        "description": "Read the latest saved HTML, CSS and JavaScript website draft.",
        "parameters": _object({}), "scope": "sites:read", "mcp_name": "knowme_get_website_draft",
    },
    "get_website_structure": {
        "description": "Summarize sections and headings in the current authorized website draft.",
        "parameters": _object({}), "scope": "sites:read",
    },
    "inspect_html": {
        "description": "Inspect the current authorized website HTML.",
        "parameters": _object({}), "scope": "sites:read",
    },
    "inspect_css": {
        "description": "Inspect the current authorized website stylesheet.",
        "parameters": _object({}), "scope": "sites:read",
    },
    "inspect_javascript": {
        "description": "Inspect the current authorized website JavaScript.",
        "parameters": _object({}), "scope": "sites:read",
    },
    "create_website_draft": {
        "description": "Create a validated private website draft; this does not publish it.",
        "parameters": _FILE_PROPERTIES, "scope": "sites:write", "mcp_name": "knowme_create_website_draft", "write": True,
    },
    "update_website": {
        "description": "Update a website draft with validated HTML, CSS and JavaScript files.",
        "parameters": _FILE_PROPERTIES, "scope": "sites:write", "write": True,
    },
    "modify_existing_website": {
        "description": "Modify the existing website while returning a complete validated file set.",
        "parameters": _FILE_PROPERTIES, "scope": "sites:write", "write": True,
    },
    "modify_existing_css": {
        "description": "Change existing CSS rules only. Existing HTML and JavaScript are preserved.",
        "parameters": _object({"css": _FILES["css"]}, ["css"]), "scope": "sites:write", "write": True,
    },
    "validate_website": {
        "description": "Validate website HTML, CSS and JavaScript against KNOWME safety rules.",
        "parameters": _FILE_PROPERTIES, "scope": "sites:read",
    },
    "preview_website": {
        "description": "Open the private preview for the current saved website draft.",
        "parameters": _object({}), "scope": "sites:read", "mcp_name": "knowme_get_website_draft",
    },
    "search_3d_assets": {
        "description": "Search KNOWME-approved 3D assets and models already imported into this project.",
        "parameters": _object({"query": {"type": "string", "maxLength": 100}, "category": {"type": "string", "maxLength": 60}}),
        "scope": "assets:read", "mcp_name": "knowme_search_3d_assets",
    },
    "get_3d_asset_details": {
        "description": "Get details for one approved asset available to this project.",
        "parameters": _object({"asset_id": {"type": "string", "maxLength": 80}}, ["asset_id"]),
        "scope": "assets:read",
    },
    "add_3d_asset": {
        "description": "Attach one approved 3D asset to this project.",
        "parameters": _object({"asset_id": {"type": "string", "maxLength": 80}}, ["asset_id"]),
        "scope": "assets:write", "mcp_name": "knowme_add_3d_asset", "write": True,
    },
    "get_project_status": {
        "description": "Check the latest website draft and publication state for this project.",
        "parameters": _object({}), "scope": "projects:read",
    },
    "save_project_changes": {
        "description": "Save a validated website draft revision to the private project workspace.",
        "parameters": _FILE_PROPERTIES, "scope": "sites:write", "write": True,
    },
    "create_deployment_preview": {
        "description": "Return the authenticated private preview URL for the latest saved draft.",
        "parameters": _object({}), "scope": "sites:read",
    },
    "request_publish": {
        "description": "Create a publication request that always waits for explicit owner approval.",
        "parameters": _object({}), "scope": "publish:request", "mcp_name": "knowme_request_publish", "write": True,
    },
}

# Keep this list aligned with the functions registered by knowme_mcp.server.
# It is the user-facing consent catalog for capabilities the external MCP
# gateway actually exposes; internal-only runtime tools are not shown here.
MCP_TOOL_CATALOG = (
    {"name": "list_projects", "description": "List the one project authorized for this connection.", "scope": "projects:read", "group": "project", "write": False},
    {"name": "get_project", "description": AGENT_TOOL_REGISTRY["get_project"]["description"], "scope": "projects:read", "group": "project", "write": False},
    {"name": "get_website_draft", "description": AGENT_TOOL_REGISTRY["get_website_draft"]["description"], "scope": "sites:read", "group": "website", "write": False},
    {"name": "create_website_draft", "description": AGENT_TOOL_REGISTRY["create_website_draft"]["description"], "scope": "sites:write", "group": "website", "write": True},
    {"name": "search_3d_assets", "description": AGENT_TOOL_REGISTRY["search_3d_assets"]["description"], "scope": "assets:read", "group": "assets", "write": False},
    {"name": "add_3d_asset", "description": AGENT_TOOL_REGISTRY["add_3d_asset"]["description"], "scope": "assets:write", "group": "assets", "write": True},
    {"name": "request_publish", "description": AGENT_TOOL_REGISTRY["request_publish"]["description"], "scope": "publish:request", "group": "project", "write": True},
    {"name": "get_publish_approval", "description": "Read the status of a publication request for the authorized project.", "scope": "projects:read", "group": "project", "write": False},
)


def openrouter_tool_definitions(tool_names: list[str] | tuple[str, ...]) -> list[dict]:
    """Return OpenAI-compatible function tools from the shared catalog."""
    return [
        {"type": "function", "function": {
            "name": name,
            "description": AGENT_TOOL_REGISTRY[name]["description"],
            "parameters": AGENT_TOOL_REGISTRY[name]["parameters"],
        }}
        for name in tool_names if name in AGENT_TOOL_REGISTRY
    ]

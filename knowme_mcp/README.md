# KNOWME MCP service

This is the independently deployed Model Context Protocol resource server. The
Flask application remains responsible for OAuth 2.1 authorization, verified
project ownership, database grants and owner approvals. The MCP process does not
connect directly to the database: it validates the bearer token through the
private Flask API and forwards only project-scoped operations.

## Install and run

```bash
python -m pip install -r knowme_mcp/requirements.txt
uvicorn knowme_mcp.server:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers
```

The public MCP endpoint is `/mcp`; the health check is `/health`. The server
implements Streamable HTTP using the official MCP Python SDK v2.

## Required service environment

- `KNOWME_PUBLIC_BASE_URL`: public Flask site URL (OAuth authorization server).
- `KNOWME_MCP_PUBLIC_URL`: public MCP service URL, without a trailing slash.
- `KNOWME_MCP_RESOURCE_URL`: exact resource identifier, normally
  `${KNOWME_MCP_PUBLIC_URL}/mcp`.
- `KNOWME_INTERNAL_API_BASE_URL`: private or HTTPS base URL of the Flask service.
- `KNOWME_INTERNAL_API_SECRET`: same independent 32+ character secret configured
  on the Flask service.
- `KNOWME_MCP_ALLOWED_HOSTS`: comma-separated exact MCP Host values; include the
  Render service hostname and any custom hostname used by the client.
- `KNOWME_MCP_ALLOWED_ORIGINS`: comma-separated exact HTTPS origins for
  browser health checks and browser-based MCP clients. Requests to `/mcp` that
  include an `Origin` header are rejected unless that origin is listed.
  Non-browser clients that omit `Origin` do not need a browser origin entry.
  Include the KNOWME web origin for the Agent Manager health check. Never use a
  wildcard origin.

Do not put these secrets in Git or in a browser-side environment. The MCP
service sends the access token and internal shared secret only to the configured
Flask API base URL.

## Authorization flow

The Flask service publishes OAuth Authorization Server Metadata at
`/.well-known/oauth-authorization-server`. The MCP resource publishes RFC 9728
Protected Resource Metadata at both the path-derived
`/.well-known/oauth-protected-resource/mcp` and root
`/.well-known/oauth-protected-resource` locations. Clients use Authorization
Code + PKCE (S256), public-client registration/CIMD, exact redirect validation,
owner-approved project scopes, refresh-token rotation and revocation.

Each access token is bound to one verified KNOWME project. The `list_projects`
tool therefore returns only the single project selected and authorized for that
connection; it does not enumerate a customer's other projects.

## Production release order

1. Configure and verify SMTP on the Flask service.
2. Run `python -m integrations.migrate` against the production database.
3. Deploy this MCP service and verify `/health` returns HTTP 200.
4. Set the exact public URLs, Host allowlist and matching internal API secret on
   both services.
5. Enable `KNOWME_EXTERNAL_AGENTS_ENABLED=true` on Flask only after all previous
   checks pass, then submit a fresh project or request a login link for an already
   verified project owner.

This release creates private static-site drafts and owner-approved publishing
requests. It does not deploy Python/Flask backends or customer databases.

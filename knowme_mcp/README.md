# KNOWME MCP service

This is the independently deployed Streamable HTTP MCP resource server. The Flask application remains responsible for OAuth authorization, email verification, project grants and owner approvals. The MCP process validates each bearer token through the private Flask API; it does not connect directly to the database.

Install and run:

```bash
pip install -r knowme_mcp/requirements.txt
uvicorn knowme_mcp.server:app --host 0.0.0.0 --port $PORT --proxy-headers
```

Configure the service using the MCP section of `README_EXTERNAL_AGENTS.md` at the repository root. The Render health check path is `/health`.

# KNOWME external integrations

This package registers the project-scoped OAuth/Agent integration, Sketchfab owner authentication and private asset import, owner approvals, and Cloudflare Workers for Platforms static deployment.

- `models.py`: customer identities, project email claims/grants, OAuth clients/tokens, website drafts, approvals, audit records, Sketchfab connections/assets and deployment history.
- `oauth.py`: OAuth metadata, CIMD metadata-document support, DCR compatibility, Authorization Code + PKCE, refresh rotation, offline access and revocation.
- `claims.py` / `email_service.py`: one-time project verification and sign-in links.
- `routes.py`: project workspace, private preview, Sketchfab search/import/OAuth, internal MCP APIs and owner-approved static deployment to isolated WFP User Workers.
- `services/`: token validation, project/draft/asset/approval operations and strict static website validation.
- `migrate.py`: additive table creation using the existing KNOWME SQLAlchemy `Base`.

Register with the existing Flask app using `init_app(app, csrf=csrf, limiter=limiter)` after the existing security components are initialized. Keep the feature disabled until email, secrets, persistent private asset storage, MCP and Cloudflare configuration are complete. See the root `README_EXTERNAL_AGENTS.md` for the full customer workflow, Sketchfab OAuth setup and Cloudflare WFP dispatcher setup.

The current deployment release publishes static HTML/CSS/JavaScript and approved 3D assets only. It does not deploy customer Python/Flask backends or databases.

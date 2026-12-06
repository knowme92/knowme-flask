# KNOWME external integrations

This package registers the project-scoped OAuth/Agent integration, Sketchfab owner authentication and private asset import, owner approvals, and Cloudflare Workers for Platforms static deployment.

- `models.py`: customer identities, project email claims/grants, OAuth clients/tokens, website drafts, approvals, audit records, Sketchfab connections/assets and deployment history.
- `oauth.py`: OAuth metadata, CIMD metadata-document support, DCR compatibility, Authorization Code + PKCE, refresh rotation, offline access and revocation.
- `claims.py` / `email_service.py`: one-time project verification and sign-in links.
- `routes.py`: project workspace, private preview, Sketchfab search/import/OAuth, internal MCP APIs and owner-approved static deployment to isolated WFP User Workers.
- `services/`: token validation, project/draft/asset/approval operations and strict static website validation.
- `migrate.py`: additive, idempotent table creation using the existing KNOWME SQLAlchemy `Base`.

Register with the existing Flask app using `init_app(app, csrf=csrf, limiter=limiter)` after the existing security components are initialized. Keep the feature disabled until email, secrets, persistent private asset storage, MCP and Cloudflare configuration are complete.

The current deployment release publishes static HTML/CSS/JavaScript and approved 3D assets only. It does not deploy customer Python/Flask backends or databases.


## Database migration

The Agent schema is additive and shares the existing SQLAlchemy `Base` with the
KNOWME application. After the existing `project_requests` table exists, run:

```bash
python -m integrations.migrate
```

The migration creates only the tables declared in `integrations.models`, uses
`checkfirst` so it can safely be run again, and records the migration version in
`knowme_integration_schema_migrations`. It does not drop or rewrite existing
KNOWME tables. Run it as a pre-deploy/release command before enabling
`KNOWME_EXTERNAL_AGENTS_ENABLED=true` in production.

## OAuth enablement prerequisites

Do not enable the feature until the database migration has completed, SMTP is
working for both project-claim and magic-login messages, and the separate MCP
service is healthy. Production additionally requires independent 32+ character
`KNOWME_INTERNAL_API_SECRET` and `AGENT_TOKEN_PEPPER` values. Keep both secrets
only in the hosting provider's secret environment settings.

## Existing project ownership verification

When external Agents are enabled, the unsigned AI Connections page also exposes a
rate-limited email-only request at `/integrations/request-project-claims`. It
sends one-time ownership-claim messages for existing project requests that match
the submitted email (up to 20 most recent requests) and always returns the same
public response whether a match exists or not. This lets owners verify briefs
created before the Agent integration was enabled without submitting the brief
again. The claim token is one-time, hashed at rest and consumed only by the
explicit POST confirmation form.

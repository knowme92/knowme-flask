"""Register external-AI integration routes in the existing KNOWME Flask app."""

from __future__ import annotations

import os

def init_app(app, *, csrf=None, limiter=None) -> None:
    """Register integration routes without replacing any existing app config.

    Call after the host app has initialized its CSRFProtect and Flask-Limiter
    instances. OAuth protocol endpoints and private service-to-service routes
    are exempted from browser CSRF only; authorization/approval forms remain
    protected by Flask-WTF.
    """
    if app.config.get("KNOWME_EXTERNAL_AGENTS_INITIALIZED"):
        return
    enabled = os.getenv("KNOWME_EXTERNAL_AGENTS_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}
    if not enabled:
        app.logger.info("KNOWME external AI integrations are disabled (KNOWME_EXTERNAL_AGENTS_ENABLED is false)")
        return
    # Defer all integration imports and strict environment checks until the
    # opt-in feature is enabled. The regular KNOWME website must still boot
    # when the external MCP/OAuth service has not been configured.
    from .config import assert_production_secrets

    assert_production_secrets()

    from . import models as _registered_models  # noqa: F401 - register SQLAlchemy tables
    from .oauth import bp
    from . import routes as _routes  # noqa: F401 - attach handlers to blueprint

    app.register_blueprint(bp)

    if csrf is None:
        raise RuntimeError("Pass the existing CSRFProtect instance to integrations.init_app")

    exempt_endpoints = (
        "integrations.oauth_register",
        "integrations.oauth_token",
        "integrations.oauth_revoke",
        "integrations.internal_validate_token",
        "integrations.internal_get_project",
        "integrations.internal_get_draft",
        "integrations.internal_save_draft",
        "integrations.internal_search_assets",
        "integrations.internal_add_asset",
        "integrations.internal_publish_request",
        "integrations.internal_get_approval",
    )
    for endpoint in exempt_endpoints:
        view = app.view_functions.get(endpoint)
        if view is not None:
            csrf.exempt(view)

    if limiter is not None:
        for endpoint, limit in (
            ("integrations.request_project_claim", "3 per hour"),
            ("integrations.request_project_claims_by_email", "3 per hour"),
            ("integrations.request_agent_login", "5 per hour"),
            ("integrations.integrations_home", "60 per minute"),
            ("integrations.agent_connections_status", "30 per minute"),
            ("integrations.internal_agents_list", "60 per minute"),
            ("integrations.internal_agents_create", "20 per hour"),
            ("integrations.internal_agents_update", "30 per hour"),
            ("integrations.internal_agents_delete", "10 per hour"),
            ("integrations.agent_task_status", "120 per minute"),
            ("integrations.agent_task_cancel", "20 per hour"),
            ("integrations.agent_project_workspace", "30 per minute"),
            ("integrations.agent_project_workspace_latest", "60 per minute"),
            ("integrations.agent_draft_preview_content", "60 per minute"),
            ("integrations.sketchfab_connect", "8 per hour"),
            ("integrations.sketchfab_callback", "12 per 10 minutes"),
            ("integrations.sketchfab_import_model", "5 per hour"),
            ("integrations.sketchfab_disconnect", "10 per hour"),
            ("integrations.agent_sketchfab_preview_asset", "240 per minute"),
            ("integrations.decide_approval", "10 per hour"),
            ("integrations.retry_deployment", "3 per hour"),
            ("integrations.oauth_register", "30 per hour"),
            ("integrations.oauth_token", "60 per minute"),
            ("integrations.oauth_login_link", "5 per hour"),
            ("integrations.oauth_authorize", "30 per minute"),
            ("integrations.oauth_authorize_decision", "20 per minute"),
            ("integrations.oauth_magic_login", "10 per hour"),
            ("integrations.verify_project_email", "10 per hour"),
            ("integrations.internal_validate_token", "120 per minute"),
            ("integrations.internal_get_project", "60 per minute"),
            ("integrations.internal_get_draft", "60 per minute"),
            ("integrations.internal_save_draft", "10 per minute"),
            ("integrations.internal_search_assets", "120 per minute"),
            ("integrations.internal_add_asset", "30 per minute"),
            ("integrations.internal_publish_request", "10 per hour"),
            ("integrations.internal_get_approval", "60 per minute"),
        ):
            view = app.view_functions.get(endpoint)
            if view is not None:
                app.view_functions[endpoint] = limiter.limit(limit)(view)

    app.config["KNOWME_EXTERNAL_AGENTS_INITIALIZED"] = True


__all__ = ["init_app"]

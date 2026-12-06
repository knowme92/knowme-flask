"""Create missing KNOWME tables, then inspect the connected database.

This intentionally uses SQLAlchemy create_all(checkfirst=True): it creates missing
registered tables but does not drop tables or alter existing table definitions.
"""

from sqlalchemy import inspect

from database import Base, engine
import models as _knowme_models  # noqa: F401 - register application tables
from integrations import models as _agent_models  # noqa: F401 - register AI-agent tables


def main() -> int:
    print("HOST:", engine.url.host or "local/embedded")
    print("DATABASE:", engine.url.database or "unspecified")
    print("DIALECT:", engine.dialect.name)

    # Merged behavior from create_db.py. Safe for existing databases.
    Base.metadata.create_all(bind=engine, checkfirst=True)
    print("\nTABLE CREATION:")
    print("Missing registered tables created; existing tables left unchanged.")

    inspector = inspect(engine)
    table_names = sorted(inspector.get_table_names())
    print("\nDATABASE TABLES:")
    for table_name in table_names:
        print(f"- {table_name}")

    required = {"project_requests", "contact_messages"}
    missing = sorted(required.difference(table_names))
    print("\nCORE TABLE CHECK:")
    if missing:
        print("Missing:", ", ".join(missing))
        return 1
    print("project_requests: OK")
    print("contact_messages: OK")

    agent_tables = {
        "agent_identities", "agent_project_email_claims", "agent_login_tokens",
        "agent_project_grants", "agent_oauth_clients", "agent_oauth_authorization_codes",
        "agent_oauth_access_tokens", "agent_oauth_refresh_tokens", "agent_project_assets",
        "agent_website_drafts", "agent_approvals", "agent_tool_audits", "agent_jobs",
        "agent_sketchfab_connections", "agent_sketchfab_assets", "agent_deployments",
    }
    created_or_present = sorted(agent_tables.intersection(table_names))
    missing_agent = sorted(agent_tables.difference(table_names))
    print("\nEXTERNAL AI TABLES:")
    for table_name in created_or_present:
        print(f"- {table_name}: OK")
    if missing_agent:
        print("Missing:", ", ".join(missing_agent))
        return 1
    print(f"All {len(agent_tables)} external-AI tables are present.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

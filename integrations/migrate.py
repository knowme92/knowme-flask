"""Idempotent, additive schema migration for KNOWME external-agent tables.

Run after the existing KNOWME project schema is present:
    python -m integrations.migrate

This migration never drops or rewrites existing customer tables. SQLAlchemy
creates only the integration tables declared in integrations.models and records
its migration version after the DDL succeeds.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, MetaData, String, Table, insert, inspect, select
from sqlalchemy.engine import Engine

from database import Base, engine

MIGRATION_VERSION = "20261209_agent_client_identity_v2"
_migration_metadata = MetaData()
_migration_table = Table(
    "knowme_integration_schema_migrations",
    _migration_metadata,
    Column("version", String(100), primary_key=True),
    Column("applied_at", DateTime(timezone=True), nullable=False),
)


def _tables_to_create():
    # Import the root project model first so the integrations' foreign keys to
    # project_requests resolve against the existing shared DeclarativeBase.
    from models import ProjectRequest  # noqa: F401
    from .models import (
        AgentApproval,
        AgentDeployment,
        AgentIdentity,
        AgentClientConnection,
        InternalAgentProfile,
        AgentJob,
        AgentLoginToken,
        AgentProjectAsset,
        AgentProjectGrant,
        AgentSketchfabAsset,
        AgentSketchfabConnection,
        AgentToolAudit,
        AgentWebsiteDraft,
        OAuthAccessToken,
        OAuthAuthorizationCode,
        OAuthClient,
        OAuthRefreshToken,
        ProjectEmailClaim,
    )

    return [
        AgentIdentity.__table__,
        InternalAgentProfile.__table__,
        AgentClientConnection.__table__,
        ProjectEmailClaim.__table__,
        AgentLoginToken.__table__,
        AgentProjectGrant.__table__,
        OAuthClient.__table__,
        OAuthAuthorizationCode.__table__,
        OAuthAccessToken.__table__,
        OAuthRefreshToken.__table__,
        AgentProjectAsset.__table__,
        AgentWebsiteDraft.__table__,
        AgentApproval.__table__,
        AgentToolAudit.__table__,
        AgentJob.__table__,
        AgentSketchfabConnection.__table__,
        AgentSketchfabAsset.__table__,
        AgentDeployment.__table__,
    ]


def run_migrations(bind: Engine | None = None) -> dict:
    """Create missing Agent tables and return a compact migration report."""
    target = bind or engine
    tables = _tables_to_create()
    with target.begin() as connection:
        inspector = inspect(connection)
        if not inspector.has_table("project_requests"):
            raise RuntimeError(
                "The existing project_requests table is missing. Run the KNOWME core database setup first."
            )

        _migration_metadata.create_all(bind=connection, tables=[_migration_table], checkfirst=True)
        before = {table.name for table in tables if inspect(connection).has_table(table.name)}
        Base.metadata.create_all(bind=connection, tables=tables, checkfirst=True)
        after = {table.name for table in tables if inspect(connection).has_table(table.name)}
        # Additive upgrade for databases that already have the OAuth client
        # table. The URL is public CIMD metadata, not a credential; nullable
        # preserves all existing client rows and works with SQLite/PostgreSQL.
        client_columns = {column["name"] for column in inspect(connection).get_columns("agent_oauth_clients")}
        if "client_id_url" not in client_columns:
            connection.exec_driver_sql("ALTER TABLE agent_oauth_clients ADD COLUMN client_id_url VARCHAR(2048)")
        row = connection.execute(
            select(_migration_table.c.version).where(_migration_table.c.version == MIGRATION_VERSION)
        ).first()
        if row is None:
            connection.execute(insert(_migration_table).values(
                version=MIGRATION_VERSION,
                applied_at=datetime.now(timezone.utc),
            ))

    return {
        "version": MIGRATION_VERSION,
        "created_tables": sorted(after - before),
        "verified_tables": sorted(after),
        "table_count": len(after),
    }


def main() -> int:
    report = run_migrations()
    print(f"KNOWME Agent database migration: {report['version']}")
    print(f"Verified integration tables: {report['table_count']}")
    if report["created_tables"]:
        print("Created:")
        for table_name in report["created_tables"]:
            print(f"  + {table_name}")
    else:
        print("No tables needed creation; schema is already current.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""The Agent schema migration is additive and safe to run more than once."""

from __future__ import annotations

import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("SECRET_KEY", "test-secret-for-schema-migration-only")

try:
    import flask  # noqa: F401
    from sqlalchemy import create_engine, inspect
except ImportError:  # pragma: no cover - exercised in the full application environment
    flask = None


@unittest.skipIf(flask is None, "Requires the KNOWME Flask and SQLAlchemy dependencies")
class AgentMigrationTests(unittest.TestCase):
    def test_migration_is_additive_and_idempotent(self):
        from database import Base
        from models import ProjectRequest
        from integrations.migrate import run_migrations

        engine = create_engine("sqlite://")
        try:
            # Simulate an existing KNOWME database: only the pre-existing project
            # table is created before the Agent migration runs.
            Base.metadata.create_all(bind=engine, tables=[ProjectRequest.__table__])
            first = run_migrations(engine)
            self.assertEqual(first["table_count"], 16)
            self.assertEqual(len(first["created_tables"]), 16)
            self.assertTrue(inspect(engine).has_table("project_requests"))
            self.assertTrue(inspect(engine).has_table("agent_oauth_access_tokens"))

            second = run_migrations(engine)
            self.assertEqual(second["created_tables"], [])
            self.assertEqual(second["table_count"], 16)
            self.assertTrue(inspect(engine).has_table("knowme_integration_schema_migrations"))
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()

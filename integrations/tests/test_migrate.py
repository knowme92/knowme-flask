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
    def test_test_database_url_rejects_external_database_targets(self):
        from database import _validate_test_database_url

        self.assertEqual(_validate_test_database_url("sqlite://"), "sqlite://")
        with self.assertRaisesRegex(RuntimeError, "non-SQLite"):
            _validate_test_database_url("postgresql://example.invalid/prod")
        with self.assertRaisesRegex(RuntimeError, "temporary directory"):
            _validate_test_database_url("sqlite:///C:/production/knowme.db")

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
            self.assertEqual(first["table_count"], 18)
            self.assertEqual(len(first["created_tables"]), 18)
            self.assertTrue(inspect(engine).has_table("project_requests"))
            self.assertTrue(inspect(engine).has_table("agent_oauth_access_tokens"))
            self.assertTrue(inspect(engine).has_table("agent_internal_profiles"))
            self.assertTrue(inspect(engine).has_table("agent_client_connections"))

            second = run_migrations(engine)
            self.assertEqual(second["created_tables"], [])
            self.assertEqual(second["table_count"], 18)
            self.assertTrue(inspect(engine).has_table("knowme_integration_schema_migrations"))
        finally:
            engine.dispose()

    def test_migration_adds_public_cimd_identity_to_an_existing_oauth_client_table(self):
        from database import Base
        from models import ProjectRequest
        from integrations.migrate import run_migrations

        engine = create_engine("sqlite://")
        try:
            Base.metadata.create_all(bind=engine, tables=[ProjectRequest.__table__])
            with engine.begin() as connection:
                connection.exec_driver_sql(
                    "CREATE TABLE agent_oauth_clients ("
                    "client_id VARCHAR(80) PRIMARY KEY, client_name VARCHAR(120) NOT NULL, "
                    "redirect_uris JSON NOT NULL, grant_types JSON NOT NULL, response_types JSON NOT NULL, "
                    "token_endpoint_auth_method VARCHAR(20) NOT NULL, client_uri VARCHAR(500) NOT NULL, "
                    "created_at DATETIME NOT NULL)"
                )

            run_migrations(engine)
            columns = {column["name"] for column in inspect(engine).get_columns("agent_oauth_clients")}
            self.assertIn("client_id_url", columns)
            self.assertTrue(inspect(engine).get_columns("agent_oauth_clients")[-1]["nullable"])
            self.assertEqual(run_migrations(engine)["created_tables"], [])
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()

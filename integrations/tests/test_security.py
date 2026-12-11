import base64
import hashlib
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

try:
    import flask  # noqa: F401
except ImportError:  # pragma: no cover - exercised in the full Flask environment
    flask = None

if flask is not None:
    from integrations.config import IntegrationSettings
    from integrations.security import pkce_s256_matches, validate_redirect_uri, redirect_uri_matches

try:
    import httpx as _httpx
    import httpx2 as _httpx2
    from mcp.client.session import ClientSession as _MCPClientSession
    from mcp.client.streamable_http import streamable_http_client as _streamable_http_client
except ImportError:  # pragma: no cover - exercised only in the MCP service environment
    _MCP_AVAILABLE = False
else:
    _MCP_AVAILABLE = True


@unittest.skipIf(flask is None, "Requires Flask app dependencies; unavailable in this minimal test environment")
class OAuthSecurityTests(unittest.TestCase):
    def test_provider_grouping_uses_only_exact_persisted_client_domains(self):
        from integrations.routes import _agent_provider_key

        self.assertEqual(_agent_provider_key("ChatGPT", "cimd_hash", "https://chatgpt.com/oauth/client.json"), "chatgpt")
        self.assertEqual(_agent_provider_key("Claude", "cimd_hash", "https://api.anthropic.com/oauth/client.json"), "claude")
        self.assertEqual(_agent_provider_key("Cursor", "cimd_hash", "https://cursor.com/.well-known/oauth-client"), "cursor")
        self.assertEqual(_agent_provider_key("ChatGPT", "cimd_hash", "https://chatgpt.com.attacker.example/client.json"), "other")
        self.assertEqual(_agent_provider_key("ChatGPT", "ordinary-client-id", ""), "other")

    def test_configured_scopes_do_not_implicitly_enable_offline_access(self):
        with patch.dict(os.environ, {
            "KNOWME_AGENT_SCOPES": "projects:read",
        }, clear=True):
            configured = IntegrationSettings.from_env()

        self.assertEqual(configured.allowed_scopes, ("projects:read",))

    def test_internal_api_rejects_public_plain_http(self):
        with patch.dict(os.environ, {
            "KNOWME_INTERNAL_API_BASE_URL": "http://api.example.com",
        }, clear=True):
            with self.assertRaisesRegex(RuntimeError, "must use HTTPS"):
                IntegrationSettings.from_env()

    def test_internal_api_allows_private_service_http(self):
        with patch.dict(os.environ, {
            "KNOWME_INTERNAL_API_BASE_URL": "http://knowme-flask:5000",
        }, clear=True):
            configured = IntegrationSettings.from_env()

        self.assertEqual(configured.internal_api_base_url, "http://knowme-flask:5000")

    def test_https_redirect_is_allowed(self):
        self.assertTrue(validate_redirect_uri("https://agent.example/callback"))

    def test_loopback_http_redirect_is_allowed(self):
        self.assertTrue(validate_redirect_uri("http://127.0.0.1:8765/callback"))

    def test_non_loopback_http_redirect_is_rejected(self):
        self.assertFalse(validate_redirect_uri("http://agent.example/callback"))

    def test_loopback_native_client_may_select_an_ephemeral_port(self):
        self.assertTrue(redirect_uri_matches(
            ["http://127.0.0.1:8400/oauth/callback"],
            "http://127.0.0.1:52941/oauth/callback",
        ))
        self.assertTrue(redirect_uri_matches(
            ["http://[::1]:8400/oauth/callback"],
            "http://[::1]:52941/oauth/callback",
        ))

    def test_loopback_port_exception_does_not_change_path_or_host(self):
        registered = ["http://127.0.0.1:8400/oauth/callback"]
        self.assertFalse(redirect_uri_matches(registered, "http://127.0.0.1:52941/other"))
        self.assertFalse(redirect_uri_matches(registered, "http://localhost:52941/oauth/callback"))
        self.assertFalse(redirect_uri_matches(registered, "https://127.0.0.1/oauth/callback"))

    def test_redirect_with_fragment_or_userinfo_is_rejected(self):
        self.assertFalse(validate_redirect_uri("https://agent.example/callback#fragment"))
        self.assertFalse(validate_redirect_uri("https://user:pass@agent.example/callback"))

    def test_pkce_s256(self):
        verifier = "a" * 64
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        self.assertTrue(pkce_s256_matches(verifier, challenge))
        self.assertFalse(pkce_s256_matches(verifier, "b" * 43))

    def test_ai_provider_recipient_notice_is_present_in_chat_and_builder_copy(self):
        repository_root = Path(__file__).resolve().parents[2]
        base_template = (repository_root / "templates" / "base.html").read_text(encoding="utf-8")
        home_template = (repository_root / "templates" / "home.html").read_text(encoding="utf-8")
        chat_translations = (repository_root / "static" / "script.js").read_text(encoding="utf-8")
        builder_translations = (repository_root / "static" / "js" / "start_project_3d.js").read_text(encoding="utf-8")

        self.assertIn("chat.providerNotice", base_template)
        self.assertIn("chat.providerNotice", home_template)
        self.assertEqual(chat_translations.count("providerNotice:"), 3)
        self.assertEqual(builder_translations.count("privacyNote:"), 3)
        self.assertGreaterEqual(chat_translations.count("OpenRouter"), 1)
        self.assertGreaterEqual(builder_translations.count("OpenRouter"), 1)


@unittest.skipIf(flask is None, "Requires Flask app dependencies; unavailable in this minimal test environment")
class OAuthEndToEndTests(unittest.TestCase):
    """Exercise OAuth and internal Flask routes against an isolated SQLite DB."""

    @classmethod
    def setUpClass(cls):
        from flask import Flask
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        from sqlalchemy.pool import StaticPool

        from database import Base
        from integrations import claims, oauth, routes
        from integrations.config import settings
        from integrations.services import project_service, token_service
        # Import the app header hook with synthetic local-only configuration;
        # importing it must not consult a developer or production dotenv file.
        with patch.dict(os.environ, {
            "APP_ENV": "test",
            "RENDER": "false",
            "SECRET_KEY": "synthetic-security-test-session-key",
            "ADMIN_USERNAME": "synthetic-test-admin",
            "ADMIN_PASSWORD_HASH": "synthetic-test-password-hash",
            "AI_QUOTA_HMAC_SECRET": "synthetic-security-test-quota-key",
            "RATELIMIT_STORAGE_URI": "memory://",
            "AI_TRUSTED_PROXY_COUNT": "0",
        }, clear=False):
            from app import add_security_headers
        import models as knowme_models

        cls.Flask = Flask
        cls.Base = Base
        cls.oauth = oauth
        cls.routes = routes
        cls.add_security_headers = add_security_headers
        cls.claims = claims
        cls.settings = settings
        cls.project_service = project_service
        cls.token_service = token_service
        cls.ProjectRequest = knowme_models.ProjectRequest
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.session_factory = sessionmaker(bind=cls.engine, expire_on_commit=False)
        cls.previous_settings = settings._value
        scopes = (
            "projects:read", "sites:read", "sites:write", "assets:read",
            "assets:write", "publish:request", "offline_access",
        )
        settings._value = SimpleNamespace(
            site_url="https://knowme.example.test",
            mcp_resource_url="http://127.0.0.1:8000/mcp",
            internal_api_secret="test-internal-shared-secret-with-over-32-chars",
            token_pepper="test-token-pepper-independent-and-over-32-chars",
            access_token_seconds=3600,
            refresh_token_days=30,
            claim_token_minutes=15,
            login_token_minutes=15,
            oauth_code_seconds=180,
            allowed_scopes=scopes,
            asset_catalog=({
                "id": "test-model", "title": "Test model", "category": "space",
                "description": "Test asset", "license": "CC0", "file": "models/test.glb",
                "format": "glb", "source_url": "https://example.test/model",
            },),
        )
        cls.patches = [
            patch.object(oauth, "SessionLocal", cls.session_factory),
            patch.object(routes, "SessionLocal", cls.session_factory),
            patch.object(claims, "SessionLocal", cls.session_factory),
            patch.object(project_service, "SessionLocal", cls.session_factory),
            patch.object(token_service, "SessionLocal", cls.session_factory),
        ]
        for item in cls.patches:
            item.start()

    @classmethod
    def tearDownClass(cls):
        for item in cls.patches:
            item.stop()
        cls.settings._value = cls.previous_settings
        cls.engine.dispose()

    def setUp(self):
        self.Base.metadata.drop_all(self.engine)
        self.Base.metadata.create_all(self.engine)
        self.app = self.Flask("knowme_oauth_e2e_test")
        self.app.config.update(TESTING=True, SECRET_KEY="test-session-secret-not-for-production")
        self.app.config["KNOWME_AGENT_MODELS"] = [{"id": "test/tool-model", "label": "Test tool model"}]
        self.app.jinja_env.globals["csrf_token"] = lambda: "test-csrf-token"
        self.app.after_request(type(self).add_security_headers)
        self.app.register_blueprint(self.oauth.bp)
        self.client = self.app.test_client()
        self.scopes = list(self.settings.allowed_scopes)
        self.identity_id, self.project_id = self._create_owner("owner@example.test", "Owner project")

    def _create_owner(self, email, description):
        from integrations.models import AgentIdentity, AgentProjectGrant

        with self.session_factory() as db:
            project = self.ProjectRequest(
                full_name="Test Owner", email=email, website_type="portfolio",
                website_goal="promote", design_style="modern", pages_scope="single",
                budget="test", deadline="test", description=description,
            )
            identity = AgentIdentity(
                email=email, email_normalized=email, email_verified_at=datetime.now(timezone.utc),
            )
            db.add_all([project, identity])
            db.flush()
            db.add(AgentProjectGrant(
                identity_id=identity.id, project_request_id=project.id,
                allowed_scopes=self.scopes if hasattr(self, "scopes") else list(self.settings.allowed_scopes),
            ))
            db.commit()
            return identity.id, project.id


    def test_internal_agent_runtime_permission_recheck_observes_scope_reduction(self):
        from app import _internal_agent_permissions_live
        from integrations.models import AgentProjectGrant, InternalAgentProfile
        from sqlalchemy import select

        with self.session_factory() as db:
            grant = db.scalar(select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == self.identity_id,
                AgentProjectGrant.project_request_id == self.project_id,
            ))
            profile = InternalAgentProfile(
                owner_identity_id=self.identity_id,
                name="Permission recheck fixture",
                tool_permissions=["get_project"],
                execution_policy={},
                context_policy={},
                project_ids=[self.project_id],
                is_active=True,
            )
            db.add(profile)
            db.commit()
            profile_id = profile.id
            initial_scopes = set(grant.allowed_scopes)
            self.assertTrue(_internal_agent_permissions_live(
                db, identity_id=self.identity_id, project_id=self.project_id,
                agent_id=profile_id, initial_scopes=initial_scopes,
                tool_names=["get_project"],
            ))

            grant.allowed_scopes = [scope for scope in initial_scopes if scope != "sites:write"]
            db.commit()
            self.assertFalse(_internal_agent_permissions_live(
                db, identity_id=self.identity_id, project_id=self.project_id,
                agent_id=profile_id, initial_scopes=initial_scopes,
                tool_names=["get_project"],
            ))


    def test_project_revocation_cancels_internal_jobs_and_erases_approval_context(self):
        from integrations.models import AgentJob

        identity_b, project_b = self._create_owner("revocation-owner-b@example.test", "Second project")
        with self.session_factory() as db:
            active_task = AgentJob(
                project_request_id=self.project_id, identity_id=self.identity_id,
                client_id="internal:test-agent", job_type="internal_task",
                status="running", result={"stage": "thinking", "operations": []},
            )
            waiting_approval = AgentJob(
                project_request_id=self.project_id, identity_id=self.identity_id,
                client_id="internal:test-agent", job_type="internal_tool_approval",
                status="waiting_approval",
                result={"history_tail": [{"content": "synthetic prompt"}], "pending_calls": [{"name": "write"}]},
            )
            other_owner_task = AgentJob(
                project_request_id=project_b, identity_id=identity_b,
                client_id="internal:other-agent", job_type="internal_task",
                status="running", result={"stage": "thinking", "operations": []},
            )
            db.add_all([active_task, waiting_approval, other_owner_task])
            db.flush()
            active_task_id = active_task.id
            approval_job_id = waiting_approval.id
            other_owner_task_id = other_owner_task.id
            db.commit()

        with self.client.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = self.identity_id
        response = self.client.post(f"/integrations/projects/{self.project_id}/revoke")
        self.assertEqual(response.status_code, 302)

        with self.session_factory() as db:
            stopped_task = db.get(AgentJob, active_task_id)
            stopped_approval = db.get(AgentJob, approval_job_id)
            untouched_task = db.get(AgentJob, other_owner_task_id)
            self.assertEqual(stopped_task.status, "cancelled")
            self.assertEqual(stopped_task.error_code, "PERMISSION_REVOKED")
            self.assertTrue(stopped_task.result["cancel_requested"])
            self.assertEqual(stopped_approval.status, "revoked")
            self.assertEqual(stopped_approval.result, {})
            self.assertEqual(untouched_task.status, "running")


    def test_agent_preview_document_is_csp_sandboxed_even_when_opened_directly(self):
        from integrations.models import AgentWebsiteDraft

        with self.session_factory() as db:
            draft = AgentWebsiteDraft(
                project_request_id=self.project_id,
                created_by_identity_id=self.identity_id,
                revision=1,
                html="<main><h1>Private preview</h1></main>",
                css="",
                js="document.title = 'synthetic preview';",
                checksum="a" * 64,
            )
            db.add(draft)
            db.commit()
            draft_id = draft.id
        with self.client.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = self.identity_id

        response = self.client.get(
            f"/integrations/projects/{self.project_id}/drafts/{draft_id}/preview"
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        policy = response.headers.get("Content-Security-Policy", "")
        self.assertIn("sandbox allow-scripts", policy)
        self.assertNotIn("allow-same-origin", policy)
        self.assertIn(b"document.title", response.data)


    def test_project_claim_creates_agent_identity_from_user_selected_email(self):
        from integrations.models import AgentIdentity, AgentProjectGrant, ProjectEmailClaim
        from integrations.security import token_digest
        from sqlalchemy import select

        project_contact_email = "project-contact@example.test"
        selected_agent_email = "agent-login@example.test"
        raw_token = "independent-agent-email-claim-token-123456789"
        with self.session_factory() as db:
            project = self.ProjectRequest(
                full_name="Project Owner", email=project_contact_email,
                website_type="portfolio", website_goal="promote",
                design_style="modern", pages_scope="single",
                budget="test", deadline="test", description="Separate account email test",
            )
            db.add(project)
            db.flush()
            project_id = project.id
            db.add(ProjectEmailClaim(
                project_request_id=project_id,
                email_normalized=selected_agent_email,
                token_hash=token_digest(raw_token),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
            ))
            db.commit()

        identity = self.claims.consume_project_claim(raw_token)
        self.assertEqual(identity.email, selected_agent_email)
        self.assertNotEqual(identity.email, project_contact_email)
        with self.session_factory() as db:
            persisted_identity = db.get(AgentIdentity, identity.id)
            grant = db.scalar(select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == identity.id,
                AgentProjectGrant.project_request_id == project_id,
            ))
            self.assertEqual(persisted_identity.email_normalized, selected_agent_email)
            self.assertIsNotNone(grant)

    def test_new_project_claim_sends_to_user_selected_agent_email(self):
        """A same-browser project owner may choose an Agent email unrelated to the brief email."""
        import os
        import time
        from unittest.mock import patch

        project_contact_email = "project-contact@example.test"
        selected_agent_email = "agent-selected@example.test"
        with self.session_factory() as db:
            project = self.ProjectRequest(
                full_name="Project Owner", email=project_contact_email,
                website_type="portfolio", website_goal="promote",
                design_style="modern", pages_scope="single",
                budget="test", deadline="test", description="Independent Agent address",
            )
            db.add(project)
            db.commit()
            project_id = project.id

        with self.client.session_transaction() as browser_session:
            browser_session["agent_claimable_project_ids"] = {str(project_id): int(time.time())}

        with patch.dict(os.environ, {"KNOWME_EXTERNAL_AGENTS_ENABLED": "true"}), \
             patch.object(self.claims, "send_project_claim_email") as send_email:
            response = self.client.post(
                "/integrations/request-project-claim",
                data={
                    "project_request_id": str(project_id),
                    "email": selected_agent_email,
                    "language": "en",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(send_email.call_args)
        self.assertEqual(send_email.call_args.args[0], selected_agent_email)
        self.assertNotEqual(send_email.call_args.args[0], project_contact_email)

    def _internal_agent_payload(self, name, project_id):
        return {
            "name": name,
            "description": "Isolated internal agent",
            "role": "Website development assistant",
            "instructions": "Use only the assigned project.",
            "model_id": "test/tool-model",
            "default_language": "en",
            "temperature": 0.7,
            "max_output_tokens": 2048,
            "tool_permissions": ["get_project", "inspect_css"],
            "project_ids": [project_id],
            "execution_policy": {
                "approval_required_for_writes": True,
                "max_tool_calls": 4,
                "max_execution_seconds": 60,
                "max_concurrent_tasks": 1,
                "daily_token_limit": 12000,
            },
            "project_context": True,
            "conversation_context": True,
            "memory_enabled": True,
            "memory_text": "Prefer a calm blue palette.",
            "previous_tasks": True,
            "is_active": True,
        }

    def test_internal_agent_settings_tasks_and_cancellation_are_user_scoped(self):
        from integrations.models import AgentJob, InternalAgentProfile

        identity_b, project_b = self._create_owner("second-owner@example.test", "Second owner project")
        client_b = self.app.test_client()
        with self.client.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = self.identity_id
        with client_b.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = identity_b

        created_a = self.client.post("/integrations/api/agents", json=self._internal_agent_payload("Owner A agent", self.project_id))
        created_b = client_b.post("/integrations/api/agents", json=self._internal_agent_payload("Owner B agent", project_b))
        self.assertEqual(created_a.status_code, 201, created_a.get_data(as_text=True))
        self.assertEqual(created_b.status_code, 201, created_b.get_data(as_text=True))
        agent_a = created_a.get_json()["agent"]
        agent_b = created_b.get_json()["agent"]
        self.assertNotEqual(agent_a["id"], agent_b["id"])

        list_a = self.client.get("/integrations/api/agents").get_json()["agents"]
        list_b = client_b.get("/integrations/api/agents").get_json()["agents"]
        self.assertEqual([item["id"] for item in list_a], [agent_a["id"]])
        self.assertEqual([item["id"] for item in list_b], [agent_b["id"]])
        self.assertEqual(list_a[0]["context_policy"]["memory_text"], "Prefer a calm blue palette.")
        self.assertTrue(list_a[0]["context_policy"]["memory_enabled"])
        self.assertTrue(list_a[0]["context_policy"]["previous_tasks"])

        changed_a = self._internal_agent_payload("Owner A agent", self.project_id)
        changed_a["temperature"] = 0.4
        changed_a["max_output_tokens"] = 3072
        changed_a["execution_policy"]["max_concurrent_tasks"] = 3
        changed_a["memory_text"] = "Keep the navigation simple."
        updated_a = self.client.post(f"/integrations/api/agents/{agent_a['id']}", json=changed_a)
        self.assertEqual(updated_a.status_code, 200, updated_a.get_data(as_text=True))
        persisted_a = updated_a.get_json()["agent"]
        self.assertEqual(persisted_a["temperature"], 0.4)
        self.assertEqual(persisted_a["max_output_tokens"], 3072)
        self.assertEqual(persisted_a["execution_policy"]["concurrent_limit"], 3)
        self.assertEqual(persisted_a["context_policy"]["memory_text"], "Keep the navigation simple.")
        reloaded_a = self.client.get("/integrations/api/agents").get_json()["agents"][0]
        self.assertEqual(reloaded_a["temperature"], 0.4)
        self.assertEqual(reloaded_a["max_output_tokens"], 3072)
        self.assertEqual(reloaded_a["execution_policy"]["concurrent_limit"], 3)
        with self.session_factory() as db:
            saved_profile = db.get(InternalAgentProfile, agent_a["id"])
            self.assertEqual(saved_profile.temperature, 0.4)
            self.assertEqual(saved_profile.max_output_tokens, 3072)
            self.assertEqual(saved_profile.execution_policy["concurrent_limit"], 3)
        self.assertEqual(saved_profile.context_policy["memory_text"], "Keep the navigation simple.")
        reset_a = self.client.post(
            f"/integrations/api/agents/{agent_a['id']}", json={**changed_a, "memory_reset": True},
        ).get_json()["agent"]["context_policy"]
        self.assertFalse(reset_a["memory_enabled"])
        self.assertEqual(reset_a["memory_text"], "")
        self.assertEqual(client_b.post(f"/integrations/api/agents/{agent_a['id']}", json=changed_a).status_code, 404)
        self.assertEqual(client_b.post(f"/integrations/api/agents/{agent_a['id']}/delete").status_code, 404)
        foreign_project_payload = self._internal_agent_payload("Cross-project attempt", self.project_id)
        self.assertEqual(client_b.post("/integrations/api/agents", json=foreign_project_payload).status_code, 400)

        with self.session_factory() as db:
            task_a = AgentJob(
                project_request_id=self.project_id, identity_id=self.identity_id,
                client_id=f"internal:{agent_a['id']}", job_type="internal_task",
                status="running", result={"stage": "thinking", "operations": []},
            )
            task_b = AgentJob(
                project_request_id=project_b, identity_id=identity_b,
                client_id=f"internal:{agent_b['id']}", job_type="internal_task",
                status="running", result={"stage": "thinking", "operations": []},
            )
            db.add_all([task_a, task_b])
            db.flush()
            task_a_id, task_b_id = task_a.id, task_b.id
            db.commit()

        self.assertEqual(client_b.get(f"/integrations/api/agents/tasks/{task_a_id}").status_code, 404)
        self.assertEqual(client_b.post(
            f"/integrations/api/agents/tasks/{task_a_id}/cancel",
            json={"agent_id": agent_a["id"], "project_id": self.project_id},
        ).status_code, 404)

        def get_task_as(identity_id, owned_task_id):
            isolated_client = self.app.test_client()
            with isolated_client.session_transaction() as browser_session:
                browser_session["agent_identity_id"] = identity_id
            return isolated_client.get(f"/integrations/api/agents/tasks/{owned_task_id}")

        # The OAuth suite's SQLite fixture deliberately uses one in-memory
        # StaticPool connection; the parallel execution test lives in the
        # application suite, which uses independent request contexts.
        status_a = get_task_as(self.identity_id, task_a_id)
        status_b = get_task_as(identity_b, task_b_id)
        self.assertEqual(status_a.status_code, 200)
        self.assertEqual(status_b.status_code, 200)
        self.assertEqual(status_a.get_json()["task_id"], task_a_id)
        self.assertEqual(status_b.get_json()["task_id"], task_b_id)

        cancelled = self.client.post(
            f"/integrations/api/agents/tasks/{task_a_id}/cancel",
            json={"agent_id": agent_a["id"], "project_id": self.project_id},
        )
        self.assertEqual(cancelled.status_code, 200, cancelled.get_data(as_text=True))
        self.assertEqual(self.client.get(f"/integrations/api/agents/tasks/{task_a_id}").get_json()["status"], "cancelled")
        self.assertEqual(client_b.get(f"/integrations/api/agents/tasks/{task_b_id}").get_json()["status"], "running")

    def _register_client(self):
        invalid = self.client.post("/oauth/register", json={
            "client_name": "Invalid client metadata",
            "redirect_uris": ["http://127.0.0.1:48765/callback"],
            "grant_types": ["authorization_code"],
            "response_types": ["code", "token"],
            "token_endpoint_auth_method": "none",
        })
        self.assertEqual(invalid.status_code, 400)
        response = self.client.post("/oauth/register", json={
            "client_name": "Test MCP client",
            "redirect_uris": ["http://127.0.0.1:48765/callback"],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        })
        self.assertEqual(response.status_code, 201, response.get_data(as_text=True))
        return response.get_json()["client_id"]

    def _authorization_code(self, client_id, identity_id, project_id, scopes=None):
        verifier = "test-verifier-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
        scope_list = list(scopes or self.scopes)
        with self.client.session_transaction() as session:
            session["agent_identity_id"] = identity_id
        params = {
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://127.0.0.1:48765/callback",
            "state": "state-from-client-123", "code_challenge": challenge,
            "code_challenge_method": "S256", "resource": self.settings.mcp_resource_url,
            "scope": " ".join(scope_list),
        }
        consent = self.client.get("/oauth/authorize", query_string=params)
        self.assertEqual(consent.status_code, 200, consent.get_data(as_text=True))
        self.assertIn(b"Authorize Test MCP client", consent.data)
        decision = self.client.post("/oauth/authorize/decision", data={
            "project_id": str(project_id), "scope": scope_list,
        })
        self.assertEqual(decision.status_code, 302, decision.get_data(as_text=True))
        callback = urlsplit(decision.headers["Location"])
        values = parse_qs(callback.query)
        self.assertEqual(callback.scheme, "http")
        self.assertEqual(callback.hostname, "127.0.0.1")
        self.assertEqual(values.get("state"), [params["state"]])
        self.assertIn("code", values)
        return values["code"][0], verifier

    def _exchange(self, client_id, code, verifier, redirect_uri="http://127.0.0.1:48765/callback"):
        return self.client.post("/oauth/token", data={
            "grant_type": "authorization_code", "client_id": client_id,
            "code": code, "redirect_uri": redirect_uri,
            "code_verifier": verifier, "resource": self.settings.mcp_resource_url,
        })

    def test_oauth_consent_defaults_to_minimum_and_denial_creates_no_grant(self):
        from integrations.models import OAuthAccessToken, OAuthAuthorizationCode, OAuthRefreshToken

        client_id = self._register_client()
        verifier = "consent-test-verifier-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
        with self.client.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = self.identity_id
        params = {
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://127.0.0.1:48765/callback",
            "state": "consent-denial-state", "code_challenge": challenge,
            "code_challenge_method": "S256", "resource": self.settings.mcp_resource_url,
            "scope": "projects:read sites:read sites:write assets:read assets:write publish:request",
        }
        consent = self.client.get("/oauth/authorize", query_string=params)
        self.assertEqual(consent.status_code, 200, consent.get_data(as_text=True))
        self.assertIn(b'name="decision" value="deny"', consent.data)
        self.assertIn(b'name="decision" value="approve"', consent.data)
        self.assertNotIn(b'value="sites:read" checked', consent.data)
        self.assertNotIn(b'value="sites:write" checked', consent.data)
        self.assertIn(b"get_website_draft", consent.data)
        denied = self.client.post("/oauth/authorize/decision", data={"decision": "deny"})
        self.assertEqual(denied.status_code, 302)
        callback = parse_qs(urlsplit(denied.headers["Location"]).query)
        self.assertEqual(callback.get("error"), ["access_denied"])
        self.assertEqual(callback.get("state"), ["consent-denial-state"])
        with self.session_factory() as db:
            self.assertEqual(db.query(OAuthAuthorizationCode).count(), 0)
            self.assertEqual(db.query(OAuthAccessToken).count(), 0)
            self.assertEqual(db.query(OAuthRefreshToken).count(), 0)

    def test_connection_status_is_owner_scoped_and_requires_live_success(self):
        from integrations.models import OAuthClient
        from integrations.services.project_service import audit_tool

        identity_b, project_b = self._create_owner("status-owner-b@example.test", "Private status project")
        client_id = self._register_client()
        with self.session_factory() as db:
            db.get(OAuthClient, client_id).client_id_url = "https://cursor.com/.well-known/oauth-client"
            db.commit()
        code_a, verifier_a = self._authorization_code(client_id, self.identity_id, self.project_id, scopes=["projects:read"])
        token_a = self._exchange(client_id, code_a, verifier_a).get_json()["access_token"]
        self.assertTrue(token_a)

        client_a = self.app.test_client()
        client_b = self.app.test_client()
        with client_a.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = self.identity_id
        with client_b.session_transaction() as browser_session:
            browser_session["agent_identity_id"] = identity_b

        authorized_a = client_a.get("/integrations/api/agents/connections/status").get_json()
        self.assertEqual(authorized_a["providers"]["cursor"], "authorized")
        headers_a = {
            "Authorization": f"Bearer {token_a}",
            "X-KNOWME-INTERNAL-KEY": self.settings.internal_api_secret,
        }
        successful = client_a.get("/integrations/internal/agent/project", headers=headers_a)
        self.assertEqual(successful.status_code, 200)
        connected_a = client_a.get("/integrations/api/agents/connections/status").get_json()
        self.assertEqual(connected_a["providers"]["cursor"], "connected")
        audit_tool(self.identity_id, self.project_id, client_id, "get_project", "failure", {"reason": "test"})
        failed_a = client_a.get("/integrations/api/agents/connections/status").get_json()
        self.assertEqual(failed_a["providers"]["cursor"], "connection_error")

        code_b, verifier_b = self._authorization_code(client_id, identity_b, project_b, scopes=["projects:read"])
        self.assertEqual(self._exchange(client_id, code_b, verifier_b).status_code, 200)
        status_b = client_b.get("/integrations/api/agents/connections/status").get_json()
        self.assertEqual(status_b["providers"]["cursor"], "authorized")
        self.assertNotEqual(status_b["providers"]["cursor"], "connection_error")
        self.assertNotIn("connected", status_b["providers"].values())
        cross_user_edit = client_a.post(
            f"/integrations/connections/{client_id}/{project_b}/permissions",
            data={"scope": ["projects:read"]},
        )
        self.assertEqual(cross_user_edit.status_code, 404)

    def test_connection_permission_reduction_is_immediate_and_survives_refresh(self):
        from integrations.models import OAuthAccessToken, OAuthRefreshToken

        client_id = self._register_client()
        code, verifier = self._authorization_code(
            client_id, self.identity_id, self.project_id,
            scopes=["projects:read", "sites:read", "offline_access"],
        )
        tokens = self._exchange(client_id, code, verifier).get_json()
        self.assertIn("refresh_token", tokens)

        response = self.client.post(
            f"/integrations/connections/{client_id}/{self.project_id}/permissions",
            data={"scope": ["projects:read", "offline_access"]},
        )
        self.assertEqual(response.status_code, 302)
        principal = self.token_service.validate_access_token(
            tokens["access_token"], expected_resource=self.settings.mcp_resource_url,
        )
        self.assertEqual(set(principal.scopes), {"projects:read", "offline_access"})

        with self.session_factory() as db:
            access = db.query(OAuthAccessToken).filter_by(token_hash=self.oauth.token_digest(tokens["access_token"])).one()
            refresh = db.query(OAuthRefreshToken).filter_by(token_hash=self.oauth.token_digest(tokens["refresh_token"])).one()
            self.assertNotIn("sites:read", access.scopes)
            self.assertNotIn("sites:read", refresh.scopes)

        renewed = self.client.post("/oauth/token", data={
            "grant_type": "refresh_token", "client_id": client_id,
            "refresh_token": tokens["refresh_token"], "resource": self.settings.mcp_resource_url,
        })
        self.assertEqual(renewed.status_code, 200, renewed.get_data(as_text=True))
        self.assertNotIn("sites:read", renewed.get_json()["scope"])
        renewed_principal = self.token_service.validate_access_token(
            renewed.get_json()["access_token"], expected_resource=self.settings.mcp_resource_url,
        )
        self.assertEqual(set(renewed_principal.scopes), {"projects:read", "offline_access"})

    def test_authorization_code_pkce_refresh_rotation_and_revocation(self):
        from integrations.models import OAuthAccessToken, OAuthRefreshToken
        from integrations.services.token_service import validate_access_token

        client_id = self._register_client()
        challenge = base64.urlsafe_b64encode(hashlib.sha256(b"x" * 64).digest()).rstrip(b"=").decode()
        invalid_state = self.client.get("/oauth/authorize", query_string={
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://127.0.0.1:48765/callback",
            "state": "", "code_challenge": challenge,
            "code_challenge_method": "S256", "resource": self.settings.mcp_resource_url,
            "scope": "projects:read",
        })
        self.assertEqual(invalid_state.status_code, 400)
        bad_redirect = self.client.get("/oauth/authorize", query_string={
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://127.0.0.1:48765/attacker",
            "state": "test-state", "code_challenge": challenge,
            "code_challenge_method": "S256", "resource": self.settings.mcp_resource_url,
            "scope": "projects:read",
        })
        self.assertEqual(bad_redirect.status_code, 400)
        bad_scope = self.client.get("/oauth/authorize", query_string={
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://127.0.0.1:48765/callback",
            "state": "test-state", "code_challenge": challenge,
            "code_challenge_method": "S256", "resource": self.settings.mcp_resource_url,
            "scope": "projects:read admin:all",
        })
        self.assertEqual(bad_scope.status_code, 400)

        code, verifier = self._authorization_code(client_id, self.identity_id, self.project_id)
        failed = self._exchange(client_id, code, "z" * 64)
        self.assertEqual(failed.status_code, 400)
        self.assertEqual(failed.get_json()["error"], "invalid_grant")
        issued = self._exchange(client_id, code, verifier)
        self.assertEqual(issued.status_code, 200, issued.get_data(as_text=True))
        token_pair = issued.get_json()
        access_token = token_pair["access_token"]
        refresh_token = token_pair["refresh_token"]
        principal = validate_access_token(access_token, expected_resource=self.settings.mcp_resource_url)
        self.assertIsNotNone(principal)
        self.assertEqual(principal.project_request_id, self.project_id)
        self.assertIn("publish:request", principal.scopes)
        replay = self._exchange(client_id, code, verifier)
        self.assertEqual(replay.get_json()["error"], "invalid_grant")

        rotated = self.client.post("/oauth/token", data={
            "grant_type": "refresh_token", "client_id": client_id,
            "refresh_token": refresh_token, "resource": self.settings.mcp_resource_url,
        })
        self.assertEqual(rotated.status_code, 200, rotated.get_data(as_text=True))
        rotated_pair = rotated.get_json()
        self.assertNotEqual(rotated_pair["refresh_token"], refresh_token)
        replay_refresh = self.client.post("/oauth/token", data={
            "grant_type": "refresh_token", "client_id": client_id,
            "refresh_token": refresh_token, "resource": self.settings.mcp_resource_url,
        })
        self.assertEqual(replay_refresh.get_json()["error"], "invalid_grant")
        self.assertIsNone(validate_access_token(rotated_pair["access_token"]))
        with self.session_factory() as db:
            expired_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.get(OAuthAccessToken, self.oauth.token_digest(access_token)).expires_at = expired_at
            db.get(OAuthAccessToken, self.oauth.token_digest(rotated_pair["access_token"])).expires_at = expired_at
            db.commit()
        with patch.dict(self.app.jinja_env.globals, url_for=lambda *_args, **_kwargs: "#"):
            refresh_only_page = self.client.get("/integrations")
        self.assertEqual(refresh_only_page.status_code, 200, refresh_only_page.get_data(as_text=True))
        self.assertIn(b"Authorized", refresh_only_page.data)

        code2, verifier2 = self._authorization_code(client_id, self.identity_id, self.project_id)
        issued2 = self._exchange(client_id, code2, verifier2).get_json()
        secret = self.settings.internal_api_secret
        headers = {"Authorization": f"Bearer {issued2['access_token']}", "X-KNOWME-INTERNAL-KEY": secret}
        accepted = self.client.post("/integrations/internal/agent/validate", headers=headers)
        self.assertEqual(accepted.status_code, 200)
        self.assertIs(accepted.get_json()["active"], True)
        self.assertEqual(accepted.get_json()["project_request_id"], self.project_id)
        for invalid_secret in ("wrong-internal-secret-with-over-32-characters", ""):
            invalid_headers = {"Authorization": f"Bearer {issued2['access_token']}"}
            if invalid_secret:
                invalid_headers["X-KNOWME-INTERNAL-KEY"] = invalid_secret
            denied = self.client.post("/integrations/internal/agent/validate", headers=invalid_headers)
            self.assertEqual(denied.status_code, 403)
        invalid_token = self.client.post("/integrations/internal/agent/validate", headers={
            "Authorization": "Bearer not-a-valid-token",
            "X-KNOWME-INTERNAL-KEY": secret,
        })
        self.assertEqual(invalid_token.status_code, 401)

        revoked = self.client.post("/oauth/revoke", data={
            "token": issued2["access_token"], "token_type_hint": "access_token",
        })
        self.assertEqual(revoked.status_code, 200)
        self.assertIsNone(validate_access_token(issued2["access_token"]))
        with self.session_factory() as db:
            self.assertIsNotNone(db.get(OAuthAccessToken, self.oauth.token_digest(issued2["access_token"])))
            self.assertIsNotNone(db.get(OAuthRefreshToken, self.oauth.token_digest(issued2["refresh_token"])))

        code3, verifier3 = self._authorization_code(client_id, self.identity_id, self.project_id)
        issued3 = self._exchange(client_id, code3, verifier3).get_json()
        revoke_family = self.client.post("/oauth/revoke", data={"token": issued3["refresh_token"]})
        self.assertEqual(revoke_family.status_code, 200)
        self.assertIsNone(validate_access_token(issued3["access_token"]))

    def test_project_binding_scopes_and_publish_approval_are_enforced(self):
        from integrations.models import AgentApproval, AgentClientConnection, AgentProjectAsset, AgentSketchfabAsset, AgentToolAudit

        client_id = self._register_client()
        code, verifier = self._authorization_code(client_id, self.identity_id, self.project_id)
        token_one = self._exchange(client_id, code, verifier).get_json()["access_token"]
        with patch.dict(self.app.jinja_env.globals, url_for=lambda *_args, **_kwargs: "#"):
            authorized_page = self.client.get("/integrations")
        self.assertEqual(authorized_page.status_code, 200, authorized_page.get_data(as_text=True))
        self.assertIn(b"Authorized", authorized_page.data)
        secret_headers = {
            "Authorization": f"Bearer {token_one}",
            "X-KNOWME-INTERNAL-KEY": self.settings.internal_api_secret,
        }
        with self.session_factory() as db:
            self.assertEqual(db.query(AgentClientConnection).filter_by(
                identity_id=self.identity_id, client_id=client_id, project_request_id=self.project_id,
            ).count(), 0)
        project_response = self.client.get("/integrations/internal/agent/project", headers=secret_headers)
        self.assertEqual(project_response.status_code, 200)
        self.assertEqual(project_response.get_json()["project_request_id"], self.project_id)
        self.assertNotIn("email", project_response.get_json())
        with self.session_factory() as db:
            successful_connection = db.query(AgentClientConnection).filter_by(
                identity_id=self.identity_id, client_id=client_id, project_request_id=self.project_id,
            ).one()
            self.assertIsNotNone(successful_connection.last_successful_at)
            self.assertIsNone(successful_connection.revoked_at)
        with patch.dict(self.app.jinja_env.globals, url_for=lambda *_args, **_kwargs: "#"):
            connected_page = self.client.get("/integrations")
        self.assertEqual(connected_page.status_code, 200, connected_page.get_data(as_text=True))
        self.assertIn(b"Connected", connected_page.data)
        self.assertIn(b"Granted permissions:", connected_page.data)

        draft_response = self.client.post("/integrations/internal/agent/draft", headers=secret_headers, json={
            "html": '<main><h1>Owner draft</h1></main>',
            "css": "main { color: #123456; }", "js": "",
        })
        self.assertEqual(draft_response.status_code, 201, draft_response.get_data(as_text=True))
        draft = self.client.get("/integrations/internal/agent/draft", headers=secret_headers)
        self.assertEqual(draft.status_code, 200)
        self.assertEqual(draft.get_json()["html"], '<main><h1>Owner draft</h1></main>')
        assets = self.client.get("/integrations/internal/agent/assets?q=test", headers=secret_headers)
        self.assertEqual(assets.status_code, 200)
        self.assertEqual(assets.get_json()["count"], 1)
        attached = self.client.post("/integrations/internal/agent/assets/test-model", headers=secret_headers)
        self.assertEqual(attached.status_code, 200)
        self.assertEqual(attached.get_json()["status"], "attached")
        publication = self.client.post("/integrations/internal/agent/publish-request", headers=secret_headers, json={})
        self.assertEqual(publication.status_code, 202)
        approval_id = publication.get_json()["approval_id"]
        self.assertEqual(publication.get_json()["status"], "pending_user_approval")
        self.assertIs(publication.get_json()["deployment_performed"], False)
        approval = self.client.get(f"/integrations/internal/agent/approvals/{approval_id}", headers=secret_headers)
        self.assertEqual(approval.status_code, 200)
        self.assertEqual(approval.get_json()["status"], "pending")
        self.assertIs(approval.get_json()["deployment_performed"], False)

        identity_two, project_two = self._create_owner("other@example.test", "Other private project")
        code_two, verifier_two = self._authorization_code(client_id, identity_two, project_two)
        token_two = self._exchange(client_id, code_two, verifier_two).get_json()["access_token"]
        headers_two = {
            "Authorization": f"Bearer {token_two}",
            "X-KNOWME-INTERNAL-KEY": self.settings.internal_api_secret,
        }
        other_project = self.client.get("/integrations/internal/agent/project", headers=headers_two)
        self.assertEqual(other_project.status_code, 200)
        self.assertEqual(other_project.get_json()["project_request_id"], project_two)
        self.assertNotEqual(other_project.get_json()["project_request_id"], self.project_id)
        foreign_approval = self.client.get(f"/integrations/internal/agent/approvals/{approval_id}", headers=headers_two)
        self.assertEqual(foreign_approval.status_code, 400)
        private_asset_id = "sketchfab-private-test"
        with self.session_factory() as db:
            db.add(AgentSketchfabAsset(
                id=private_asset_id, project_request_id=self.project_id,
                model_uid="a" * 32, title="Owner-only model", author_name="Owner",
                license_name="CC BY 4.0", source_url="https://sketchfab.com/3d-models/test",
                storage_relpath="project-assets/private-test", entry_file="scene/model.glb",
                imported_by_identity_id=self.identity_id,
            ))
            db.commit()
        foreign_asset = self.client.post(
            f"/integrations/internal/agent/assets/{private_asset_id}", headers=headers_two,
        )
        self.assertEqual(foreign_asset.status_code, 400)
        with self.session_factory() as db:
            self.assertEqual(db.query(AgentProjectAsset).filter_by(project_request_id=project_two).count(), 0)

        code_readonly, verifier_readonly = self._authorization_code(
            client_id, identity_two, project_two, scopes=["projects:read"],
        )
        readonly_pair = self._exchange(client_id, code_readonly, verifier_readonly).get_json()
        self.assertNotIn("refresh_token", readonly_pair)
        readonly_token = readonly_pair["access_token"]
        readonly_headers = {
            "Authorization": f"Bearer {readonly_token}",
            "X-KNOWME-INTERNAL-KEY": self.settings.internal_api_secret,
        }
        forbidden = self.client.get("/integrations/internal/agent/draft", headers=readonly_headers)
        self.assertEqual(forbidden.status_code, 403)
        with self.session_factory() as db:
            self.assertGreaterEqual(db.query(AgentApproval).count(), 1)
            self.assertTrue(db.query(AgentToolAudit).filter_by(tool_name="knowme_request_publish", status="pending_approval").count())


@unittest.skipUnless(_MCP_AVAILABLE, "Requires the separate KNOWME MCP service environment")
class MCPGatewayEndToEndTests(unittest.TestCase):
    """Exercise the real /mcp route and tools with a controlled Flask HTTP peer."""

    @classmethod
    def setUpClass(cls):
        from knowme_mcp import server
        from knowme_mcp.security import bearer_middleware
        from knowme_mcp.services import knowme_api

        cls.server = server
        cls.bearer_middleware = bearer_middleware
        cls.knowme_api = knowme_api

    def setUp(self):
        self.secret = "gateway-test-secret-not-used-outside-this-test-0123456789"
        self.access_token = "test-access-token-never-used-outside-this-test"
        self.principal = {
            "active": True,
            "identity_id": "identity-test-1",
            "project_request_id": 714,
            "client_id": "client-test-1",
            "scopes": [
                "projects:read", "sites:read", "sites:write", "assets:read",
                "assets:write", "publish:request",
            ],
            "resource": self.server.KNOWME_MCP_RESOURCE_URL,
        }
        self.validation_mode = "active"
        self.tool_status = 200
        self.internal_requests = []
        self._original_async_client = _httpx.AsyncClient

        self._patches = [
            patch.object(self.bearer_middleware, "KNOWME_INTERNAL_API_BASE_URL", "http://flask-test"),
            patch.object(self.bearer_middleware, "KNOWME_INTERNAL_API_SECRET", self.secret),
            patch.object(self.knowme_api, "KNOWME_INTERNAL_API_BASE_URL", "http://flask-test"),
            patch.object(self.knowme_api, "KNOWME_INTERNAL_API_SECRET", self.secret),
            patch.object(_httpx, "AsyncClient", self._async_client_factory),
        ]
        for item in self._patches:
            item.start()

    def tearDown(self):
        for item in reversed(self._patches):
            item.stop()

    def _mock_flask(self, request):
        path = request.url.path
        self.internal_requests.append(request)
        if request.headers.get("x-knowme-internal-key") != self.secret:
            return _httpx.Response(403, json={"error": "denied"})
        if request.headers.get("authorization") != f"Bearer {self.access_token}":
            return _httpx.Response(401, json={"error": "invalid token"})
        if path.endswith("/validate"):
            if self.validation_mode == "inactive":
                return _httpx.Response(200, json={**self.principal, "active": False})
            if self.validation_mode == "invalid_json":
                return _httpx.Response(200, content=b"not-json", headers={"content-type": "application/json"})
            if self.validation_mode == "invalid_payload":
                return _httpx.Response(200, json={"active": True, "scopes": "projects:read"})
            return _httpx.Response(200, json=self.principal)
        if self.tool_status != 200:
            return _httpx.Response(self.tool_status, json={"error": "authorization denied"})
        if path.endswith("/project"):
            data = {"project_request_id": 714, "website_type": "portfolio", "description": "Private test brief"}
        elif path.endswith("/draft") and request.method == "POST":
            data = {"draft_id": "draft-test-1", "project_request_id": 714, "revision": 1, "status": "draft_saved"}
        elif path.endswith("/draft"):
            data = {"draft_id": "draft-test-1", "project_request_id": 714, "revision": 1, "html": "<main>Test</main>", "css": "", "js": ""}
        elif "/assets/" in path and request.method == "POST":
            data = {"asset_id": "test-model", "status": "attached", "selected_count": 1}
        elif path.endswith("/assets"):
            data = {"assets": [{"id": "test-model", "title": "Test model", "category": "space"}], "count": 1}
        elif path.endswith("/publish-request"):
            data = {"approval_id": "11111111-1111-4111-8111-111111111111", "status": "pending_user_approval", "deployment_performed": False}
        elif "/approvals/" in path:
            data = {"approval_id": path.rsplit("/", 1)[-1], "status": "pending", "deployment_performed": False}
        else:
            return _httpx.Response(404, json={"error": "unknown mock route"})
        return _httpx.Response(202 if path.endswith("/publish-request") else 200, json=data)

    def _async_client_factory(self, *args, **kwargs):
        kwargs["transport"] = _httpx.MockTransport(self._mock_flask)
        return self._original_async_client(*args, **kwargs)

    def _run(self, awaitable):
        import asyncio
        return asyncio.run(awaitable)

    async def _mcp_client(self):
        host = "127.0.0.1:8000"
        transport = _httpx2.ASGITransport(app=self.server.app)
        http_client = _httpx2.AsyncClient(
            transport=transport,
            base_url=f"http://{host}",
            headers={"Authorization": f"Bearer {self.access_token}"},
        )
        return host, http_client

    def test_authenticated_mcp_tools_and_secret_not_logged(self):
        import io
        import logging

        log_buffer = io.StringIO()
        log_handler = logging.StreamHandler(log_buffer)
        root_logger = logging.getLogger()
        root_logger.addHandler(log_handler)
        try:
            self._run(self._call_all_tools())
        finally:
            root_logger.removeHandler(log_handler)
            log_handler.close()

        self.assertTrue(self.internal_requests)
        observed_secrets = [request.headers.get("x-knowme-internal-key") for request in self.internal_requests]
        self.assertIn(self.secret, observed_secrets)
        self.assertIn("wrong-gateway-secret-for-test-only-0123456789", observed_secrets)
        self.assertNotIn(self.secret, log_buffer.getvalue())

    async def _call_all_tools(self):
        from knowme_mcp import config as mcp_config

        with patch.dict(os.environ, {"KNOWME_INTERNAL_API_BASE_URL": "http://api.example.test"}, clear=False):
            with self.assertRaisesRegex(RuntimeError, "must use HTTPS"):
                mcp_config._internal_http_url("KNOWME_INTERNAL_API_BASE_URL", "https://knowme.test")
        with patch.dict(os.environ, {"KNOWME_INTERNAL_API_BASE_URL": "http://knowme-flask:5000"}, clear=False):
            self.assertEqual(
                mcp_config._internal_http_url("KNOWME_INTERNAL_API_BASE_URL", "https://knowme.test"),
                "http://knowme-flask:5000",
            )

        async with self.server.host_app.router.lifespan_context(self.server.host_app):
            host, http_client = await self._mcp_client()
            async with http_client:
                initialize_payload = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}
                denied_host = await http_client.post(
                    "/mcp", headers={"host": "unapproved.example.test"}, json=initialize_payload,
                )
                self.assertEqual(denied_host.status_code, 400)
                self.validation_mode = "inactive"
                inactive = await http_client.post("/mcp", json=initialize_payload)
                self.assertEqual(inactive.status_code, 503)
                self.validation_mode = "invalid_json"
                invalid_json = await http_client.post("/mcp", json=initialize_payload)
                self.assertEqual(invalid_json.status_code, 503)
                self.validation_mode = "invalid_payload"
                invalid_payload = await http_client.post("/mcp", json=initialize_payload)
                self.assertEqual(invalid_payload.status_code, 503)

                self.bearer_middleware.KNOWME_INTERNAL_API_SECRET = "wrong-gateway-secret-for-test-only-0123456789"
                bad_secret = await http_client.post("/mcp", json=initialize_payload)
                self.assertEqual(bad_secret.status_code, 401)
                self.bearer_middleware.KNOWME_INTERNAL_API_SECRET = ""
                missing_secret = await http_client.post("/mcp", json=initialize_payload)
                self.assertEqual(missing_secret.status_code, 503)
                self.bearer_middleware.KNOWME_INTERNAL_API_SECRET = self.secret
                self.validation_mode = "active"

                async with _streamable_http_client(f"http://{host}/mcp", http_client=http_client) as (read, write):
                    async with _MCPClientSession(read, write) as session:
                        await session.initialize()
                        listing = await session.list_tools()
                        names = {tool.name for tool in listing.tools}
                        expected = {
                            "list_projects", "get_project", "create_website_draft",
                            "get_website_draft", "search_3d_assets", "add_3d_asset",
                            "request_publish", "get_publish_approval",
                        }
                        self.assertTrue(expected.issubset(names))
                        results = [
                            await session.call_tool("list_projects"),
                            await session.call_tool("get_project"),
                            await session.call_tool("create_website_draft", {
                                "html": "<main><h1>Test</h1></main>", "css": "", "js": "",
                            }),
                            await session.call_tool("get_website_draft"),
                            await session.call_tool("search_3d_assets", {"query": "space", "category": "space"}),
                            await session.call_tool("add_3d_asset", {"asset_id": "test-model"}),
                            await session.call_tool("request_publish"),
                            await session.call_tool("get_publish_approval", {
                                "approval_id": "11111111-1111-4111-8111-111111111111",
                            }),
                        ]
                        self.assertTrue(all(result.is_error is False for result in results))
                        publish_result = results[6].structured_content
                        if publish_result is None:
                            publish_result = json.loads(results[6].content[0].text)
                        self.assertEqual(publish_result["status"], "pending_user_approval")
                        self.assertIs(publish_result["deployment_performed"], False)
                        self.tool_status = 403
                        denied = await session.call_tool("get_project")
                        self.assertTrue(denied.is_error)


if __name__ == "__main__":
    unittest.main()

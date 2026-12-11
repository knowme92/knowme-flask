"""Database models for email-verified, project-scoped external AI access.

Import this module after the project's root ``models`` module so that the
``project_requests`` table is registered in the shared SQLAlchemy metadata.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean, DateTime, ForeignKey, Index, Integer, JSON, String, Text,
    UniqueConstraint, text,
)
from sqlalchemy.orm import Mapped, mapped_column

from database import Base
import models as _knowme_models  # noqa: F401 - registers ProjectRequest first


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AgentIdentity(Base):
    """Verified sign-in identity for KNOWME Agent; separate from project contact email."""
    __tablename__ = "agent_identities"
    __table_args__ = (UniqueConstraint("email_normalized", name="uq_agent_identity_email"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    email_normalized: Mapped[str] = mapped_column(String(254), nullable=False)
    email_verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class InternalAgentProfile(Base):
    """User-owned internal KNOWME agent configuration; no credentials are stored here."""
    __tablename__ = "agent_internal_profiles"
    __table_args__ = (
        UniqueConstraint("owner_identity_id", "name", name="uq_agent_profile_owner_name"),
        Index("ix_agent_profile_owner_active", "owner_identity_id", "is_active"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    role: Mapped[str] = mapped_column(String(80), nullable=False, default="Website development assistant")
    instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    model_id: Mapped[str] = mapped_column(String(160), nullable=False, default="recursive/flint-v1.1:free")
    default_language: Mapped[str] = mapped_column(String(8), nullable=False, default="en")
    temperature: Mapped[float] = mapped_column(nullable=False, default=0.2)
    max_output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=4096)
    # Tool names are selected from the server-owned registry; unknown names are rejected.
    tool_permissions: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    # Contains limits and approval switches only. Backend policy remains authoritative.
    execution_policy: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    context_policy: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    project_ids: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class AgentClientConnection(Base):
    """Per-user and per-project external client health, updated after a successful MCP tool call."""
    __tablename__ = "agent_client_connections"
    __table_args__ = (
        UniqueConstraint("identity_id", "client_id", "project_request_id", name="uq_agent_client_connection_scope"),
        Index("ix_agent_client_connection_identity", "identity_id", "last_successful_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[str] = mapped_column(ForeignKey("agent_oauth_clients.client_id", ondelete="CASCADE"), nullable=False)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    last_successful_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class ProjectEmailClaim(Base):
    """One-time proof that the selected Agent account email is controlled by its user.

    ``email_normalized`` is the destination entered in AI Connections and does
    not have to equal ``ProjectRequest.email``.
    """
    __tablename__ = "agent_project_email_claims"
    __table_args__ = (
        Index("ix_agent_project_claim_email_expiry", "email_normalized", "expires_at"),
        Index("ix_agent_project_claim_project_created", "project_request_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    email_normalized: Mapped[str] = mapped_column(String(254), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentLoginToken(Base):
    __tablename__ = "agent_login_tokens"
    __table_args__ = (Index("ix_agent_login_token_expiry", "expires_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentProjectGrant(Base):
    __tablename__ = "agent_project_grants"
    __table_args__ = (
        UniqueConstraint("identity_id", "project_request_id", name="uq_agent_project_grant"),
        Index("ix_agent_project_grant_project_active", "project_request_id", "revoked_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    allowed_scopes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OAuthClient(Base):
    __tablename__ = "agent_oauth_clients"

    client_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    # Persist the public CIMD URL (never credentials) so provider grouping is
    # evidence-based across workers, restarts and connection-status requests.
    client_id_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    client_name: Mapped[str] = mapped_column(String(120), nullable=False)
    redirect_uris: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    grant_types: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: ["authorization_code", "refresh_token"])
    response_types: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: ["code"])
    token_endpoint_auth_method: Mapped[str] = mapped_column(String(20), nullable=False, default="none")
    client_uri: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class OAuthAuthorizationCode(Base):
    __tablename__ = "agent_oauth_authorization_codes"
    __table_args__ = (Index("ix_agent_oauth_code_expiry", "expires_at", "consumed_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    client_id: Mapped[str] = mapped_column(ForeignKey("agent_oauth_clients.client_id", ondelete="CASCADE"), nullable=False)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    redirect_uri: Mapped[str] = mapped_column(String(1000), nullable=False)
    scopes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    code_challenge: Mapped[str] = mapped_column(String(128), nullable=False)
    resource: Mapped[str] = mapped_column(String(1000), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class OAuthAccessToken(Base):
    __tablename__ = "agent_oauth_access_tokens"
    __table_args__ = (
        Index("ix_agent_oauth_access_expiry", "expires_at", "revoked_at"),
        Index("ix_agent_oauth_access_project", "project_request_id"),
        Index("ix_agent_oauth_access_family", "family_id"),
    )

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(ForeignKey("agent_oauth_clients.client_id", ondelete="CASCADE"), nullable=False)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    family_id: Mapped[str] = mapped_column(String(36), nullable=False)
    scopes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    resource: Mapped[str] = mapped_column(String(1000), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class OAuthRefreshToken(Base):
    __tablename__ = "agent_oauth_refresh_tokens"
    __table_args__ = (
        Index("ix_agent_oauth_refresh_family", "family_id"),
        Index("ix_agent_oauth_refresh_expiry", "expires_at", "revoked_at"),
    )

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    family_id: Mapped[str] = mapped_column(String(36), nullable=False)
    client_id: Mapped[str] = mapped_column(ForeignKey("agent_oauth_clients.client_id", ondelete="CASCADE"), nullable=False)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    scopes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    resource: Mapped[str] = mapped_column(String(1000), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentProjectAsset(Base):
    __tablename__ = "agent_project_assets"
    __table_args__ = (
        UniqueConstraint("project_request_id", "asset_id", name="uq_agent_project_asset"),
        Index("ix_agent_project_asset_project", "project_request_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    asset_id: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="other")
    license_name: Mapped[str] = mapped_column(String(180), nullable=False)
    added_by_identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentWebsiteDraft(Base):
    __tablename__ = "agent_website_drafts"
    __table_args__ = (
        UniqueConstraint("project_request_id", "revision", name="uq_agent_draft_project_revision"),
        Index("ix_agent_draft_project_created", "project_request_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    created_by_identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="RESTRICT"), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    html: Mapped[str] = mapped_column(Text, nullable=False)
    css: Mapped[str] = mapped_column(Text, nullable=False)
    js: Mapped[str] = mapped_column(Text, nullable=False, default="")
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="draft")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentApproval(Base):
    __tablename__ = "agent_approvals"
    __table_args__ = (Index("ix_agent_approval_project_status", "project_request_id", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    draft_id: Mapped[str | None] = mapped_column(ForeignKey("agent_website_drafts.id", ondelete="SET NULL"), nullable=True)
    requested_by_identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="RESTRICT"), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    payload: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str] = mapped_column(String(500), nullable=False, default="")


class AgentToolAudit(Base):
    __tablename__ = "agent_tool_audits"
    __table_args__ = (
        Index("ix_agent_tool_audit_project_created", "project_request_id", "created_at"),
        Index("ix_agent_tool_audit_identity_created", "identity_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    identity_id: Mapped[str | None] = mapped_column(ForeignKey("agent_identities.id", ondelete="SET NULL"), nullable=True)
    project_request_id: Mapped[int | None] = mapped_column(ForeignKey("project_requests.id", ondelete="SET NULL"), nullable=True)
    client_id: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    tool_name: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    details: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentJob(Base):
    __tablename__ = "agent_jobs"
    __table_args__ = (Index("ix_agent_job_project_status", "project_request_id", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    job_type: Mapped[str] = mapped_column(String(60), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="queued")
    result: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    error_code: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class AgentSketchfabConnection(Base):
    """Encrypted user-authorized Sketchfab access, isolated per KNOWME project."""
    __tablename__ = "agent_sketchfab_connections"
    __table_args__ = (
        UniqueConstraint("project_request_id", "identity_id", name="uq_agent_sketchfab_connection_project_identity"),
        Index("ix_agent_sketchfab_connection_project", "project_request_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="CASCADE"), nullable=False)
    sketchfab_username: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    access_token_ciphertext: Mapped[str] = mapped_column(Text, nullable=False)
    refresh_token_ciphertext: Mapped[str] = mapped_column(Text, nullable=False, default="")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class AgentSketchfabAsset(Base):
    """A Sketchfab model imported by the project owner under its original license."""
    __tablename__ = "agent_sketchfab_assets"
    __table_args__ = (
        UniqueConstraint("project_request_id", "model_uid", name="uq_agent_sketchfab_asset_project_uid"),
        Index("ix_agent_sketchfab_asset_project", "project_request_id"),
    )

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    model_uid: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    author_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    license_name: Mapped[str] = mapped_column(String(120), nullable=False)
    license_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    source_url: Mapped[str] = mapped_column(String(500), nullable=False)
    thumbnail_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    storage_relpath: Mapped[str] = mapped_column(String(500), nullable=False)
    entry_file: Mapped[str] = mapped_column(String(300), nullable=False)
    imported_by_identity_id: Mapped[str] = mapped_column(ForeignKey("agent_identities.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)


class AgentDeployment(Base):
    """Production deployment history for validated, owner-approved project drafts."""
    __tablename__ = "agent_deployments"
    __table_args__ = (
        UniqueConstraint("project_request_id", "draft_id", name="uq_agent_deployment_project_draft"),
        Index("ix_agent_deployment_project_created", "project_request_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_request_id: Mapped[int] = mapped_column(ForeignKey("project_requests.id", ondelete="CASCADE"), nullable=False)
    draft_id: Mapped[str] = mapped_column(ForeignKey("agent_website_drafts.id", ondelete="CASCADE"), nullable=False)
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="cloudflare_workers")
    deployment_name: Mapped[str] = mapped_column(String(64), nullable=False)
    public_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="queued")
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    error_code: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now)
    deployed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

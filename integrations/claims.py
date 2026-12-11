"""Email verification and project ownership claims for Start Project requests."""

from __future__ import annotations

from datetime import timedelta
import os

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from database import SessionLocal
from models import ProjectRequest

from .config import settings
from .email_service import send_login_link, send_project_claim_email
from .models import AgentIdentity, AgentLoginToken, AgentProjectGrant, ProjectEmailClaim
from .security import as_utc, normalize_email, random_token, token_digest, utcnow


DEFAULT_PROJECT_SCOPES = [
    "projects:read", "sites:read", "sites:write", "assets:read", "assets:write",
    "publish:request", "offline_access",
]


class ClaimError(ValueError):
    pass


def send_project_claim_invitation(
    project_request_id: int,
    recipient_email: str,
    language: str = "en",
) -> bool:
    """Send a project-scoped Agent verification link to the email the user entered.

    The destination address is deliberately independent of ``ProjectRequest.email``.
    The caller must prove project ownership either with the signed browser-session
    proof issued immediately after a successful Start Project submission, or by
    matching the legacy project's original contact email.
    """
    if os.getenv("KNOWME_EXTERNAL_AGENTS_ENABLED", "false").strip().lower() not in {"1", "true", "yes", "on"}:
        return False
    try:
        email = normalize_email(recipient_email)
        project_id = int(project_request_id)
    except (TypeError, ValueError):
        raise ClaimError("A valid project and Agent email address are required") from None
    if project_id < 1:
        raise ClaimError("A valid project and Agent email address are required")

    raw_token = random_token(40)
    now = utcnow()
    with SessionLocal() as db:
        project = db.get(ProjectRequest, project_id)
        if project is None:
            raise ClaimError("Project request was not found")
        claim = ProjectEmailClaim(
            project_request_id=project.id,
            email_normalized=email,
            token_hash=token_digest(raw_token),
            expires_at=now + timedelta(minutes=settings.claim_token_minutes),
        )
        db.add(claim)
        db.commit()

    try:
        send_project_claim_email(email, raw_token, project_id, language=language)
    except Exception:
        with SessionLocal() as db:
            row = db.scalar(select(ProjectEmailClaim).where(ProjectEmailClaim.token_hash == token_digest(raw_token)))
            if row is not None and row.consumed_at is None:
                db.delete(row)
                db.commit()
        raise
    return True


def consume_project_claim(raw_token: str) -> AgentIdentity:
    if not isinstance(raw_token, str) or not 30 <= len(raw_token) <= 256:
        raise ClaimError("The verification link is invalid or expired")
    digest = token_digest(raw_token)
    now = utcnow()
    with SessionLocal() as db:
        claim = db.scalar(
            select(ProjectEmailClaim)
            .where(ProjectEmailClaim.token_hash == digest)
            .with_for_update()
        )
        if claim is None or claim.consumed_at is not None or as_utc(claim.expires_at) <= now:
            raise ClaimError("The verification link is invalid or expired")
        project = db.get(ProjectRequest, claim.project_request_id)
        if project is None:
            raise ClaimError("The linked project is no longer available")

        # ``claim.email_normalized`` is the separately verified Agent account
        # address chosen by the user. It is intentionally not compared with
        # ProjectRequest.email, which remains only the project's contact email.
        identity = db.scalar(
            select(AgentIdentity).where(AgentIdentity.email_normalized == claim.email_normalized)
        )
        if identity is None:
            identity = AgentIdentity(
                email=claim.email_normalized,
                email_normalized=claim.email_normalized,
                email_verified_at=now,
            )
            db.add(identity)
            db.flush()
        elif identity.disabled_at is not None:
            raise ClaimError("This KNOWME identity is disabled")

        grant = db.scalar(
            select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == identity.id,
                AgentProjectGrant.project_request_id == project.id,
            )
        )
        if grant is None:
            db.add(AgentProjectGrant(
                identity_id=identity.id,
                project_request_id=project.id,
                allowed_scopes=[scope for scope in DEFAULT_PROJECT_SCOPES if scope in settings.allowed_scopes],
            ))
        elif grant.revoked_at is not None:
            grant.revoked_at = None
            grant.allowed_scopes = [scope for scope in DEFAULT_PROJECT_SCOPES if scope in settings.allowed_scopes]
        elif "offline_access" in settings.allowed_scopes and "offline_access" not in (grant.allowed_scopes or []):
            grant.allowed_scopes = [*(grant.allowed_scopes or []), "offline_access"]

        claim.consumed_at = now
        identity.last_login_at = now
        db.commit()
        db.refresh(identity)
        return identity


def issue_login_link(email_input: str, language: str = "en") -> bool:
    """Send a magic login link only for a previously email-verified identity."""
    try:
        email = normalize_email(email_input)
    except ValueError:
        return False
    raw_token = random_token(40)
    now = utcnow()
    with SessionLocal() as db:
        identity = db.scalar(
            select(AgentIdentity).where(
                AgentIdentity.email_normalized == email,
                AgentIdentity.disabled_at.is_(None),
            )
        )
        if identity is None:
            return False
        identity_email = identity.email
        identity_id = identity.id
        db.add(AgentLoginToken(
            identity_id=identity_id,
            token_hash=token_digest(raw_token),
            expires_at=now + timedelta(minutes=settings.login_token_minutes),
        ))
        db.commit()
    send_login_link(identity_email, raw_token, language=language)
    return True


def consume_login_link(raw_token: str) -> AgentIdentity:
    if not isinstance(raw_token, str) or not 30 <= len(raw_token) <= 256:
        raise ClaimError("The sign-in link is invalid or expired")
    now = utcnow()
    with SessionLocal() as db:
        row = db.scalar(
            select(AgentLoginToken)
            .where(AgentLoginToken.token_hash == token_digest(raw_token))
            .with_for_update()
        )
        if row is None or row.consumed_at is not None or as_utc(row.expires_at) <= now:
            raise ClaimError("The sign-in link is invalid or expired")
        identity = db.get(AgentIdentity, row.identity_id)
        if identity is None or identity.disabled_at is not None:
            raise ClaimError("This KNOWME identity is unavailable")
        row.consumed_at = now
        identity.last_login_at = now
        db.commit()
        db.refresh(identity)
        return identity

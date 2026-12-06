"""Project-bound OAuth access-token validation for internal Agent APIs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from sqlalchemy import select

from database import SessionLocal
from ..config import settings
from ..models import AgentIdentity, AgentProjectGrant, OAuthAccessToken, OAuthClient
from ..security import as_utc, token_digest, utcnow


@dataclass(frozen=True, slots=True)
class AgentPrincipal:
    identity_id: str
    project_request_id: int
    client_id: str
    scopes: tuple[str, ...]
    resource: str


def validate_access_token(raw_token: str | None, *, expected_resource: str | None = None) -> AgentPrincipal | None:
    """Return a principal only while token, identity, client and project grant are active.

    The raw bearer value is never persisted. The access token is looked up by
    its keyed digest and every request rechecks the live project grant, so
    revocation takes effect immediately rather than at token expiry.
    """
    if not isinstance(raw_token, str) or not 24 <= len(raw_token) <= 4096:
        return None
    try:
        digest = token_digest(raw_token)
    except (RuntimeError, ValueError):
        return None

    now = utcnow()
    with SessionLocal() as db:
        token = db.get(OAuthAccessToken, digest)
        if token is None or token.revoked_at is not None or as_utc(token.expires_at) <= now:
            return None
        if expected_resource and token.resource != expected_resource:
            return None
        if not token.resource or not token.scopes or not isinstance(token.scopes, list):
            return None
        if any(not isinstance(scope, str) or not scope for scope in token.scopes):
            return None

        identity = db.get(AgentIdentity, token.identity_id)
        client = db.get(OAuthClient, token.client_id)
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == token.identity_id,
            AgentProjectGrant.project_request_id == token.project_request_id,
        ))
        if identity is None or identity.disabled_at is not None or client is None:
            return None
        if grant is None or grant.revoked_at is not None:
            return None
        granted_scopes = set(grant.allowed_scopes or [])
        token_scopes = tuple(dict.fromkeys(token.scopes))
        if (
            not set(token_scopes).issubset(granted_scopes)
            or not set(token_scopes).issubset(set(settings.allowed_scopes))
        ):
            return None

        return AgentPrincipal(
            identity_id=identity.id,
            project_request_id=int(token.project_request_id),
            client_id=token.client_id,
            scopes=token_scopes,
            resource=token.resource,
        )


def require_scope(principal: AgentPrincipal | None, required_scope: str | Iterable[str]) -> bool:
    if principal is None:
        return False
    required = {required_scope} if isinstance(required_scope, str) else set(required_scope)
    if not required or any(not isinstance(scope, str) or not scope for scope in required):
        return False
    return required.issubset(set(principal.scopes))

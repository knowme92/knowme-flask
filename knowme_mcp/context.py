"""Per-request principal context populated by the MCP bearer middleware."""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class AgentRequestContext:
    access_token: str
    identity_id: str
    project_request_id: int
    client_id: str
    scopes: tuple[str, ...]


current_agent_context: ContextVar[AgentRequestContext | None] = ContextVar(
    "knowme_current_agent_context", default=None
)


def get_current_agent_context() -> AgentRequestContext:
    context = current_agent_context.get()
    if context is None:
        raise PermissionError("This MCP tool requires an authenticated KNOWME project connection")
    return context

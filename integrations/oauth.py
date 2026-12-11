"""OAuth authorization server endpoints used by KNOWME's remote MCP resource.

Public clients use Authorization Code + PKCE (S256). Access and refresh
credentials are opaque, stored only as keyed hashes, and bound to one project.
"""

from __future__ import annotations

import hashlib
import http.client
import ipaddress
import json
import secrets
import socket
import ssl
import threading
import time
from datetime import timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from flask import Blueprint, current_app, jsonify, redirect, render_template_string, request, session, url_for
from sqlalchemy import select, update

from database import SessionLocal

from .claims import ClaimError, issue_login_link
from .config import settings
from .email_service import EmailDeliveryUnavailable
from .models import (
    AgentClientConnection, AgentIdentity, AgentProjectGrant, OAuthAccessToken, OAuthAuthorizationCode,
    OAuthClient, OAuthRefreshToken,
)
from .security import (
    as_utc, normalize_email, pkce_s256_matches, random_token, safe_client_name,
    token_digest, utcnow, valid_scope_list, validate_redirect_uri, redirect_uri_matches,
)
from knowme_mcp.tools import MCP_TOOL_CATALOG

bp = Blueprint("integrations", __name__)
_CIMD_CACHE: dict[str, tuple[float, dict]] = {}
_CIMD_CACHE_LOCK = threading.Lock()

LOGIN_TEMPLATE = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title data-i18n="aiConnections.oauthLoginTitle">Connect your AI to KNOWME</title>
  <style>
    body{font-family:Arial,sans-serif;background:#0b1220;color:#eaf1fb;display:grid;min-height:100vh;place-items:center;margin:0;padding:24px;box-sizing:border-box}
    .card{width:min(94vw,620px);background:#151f30;border:1px solid #30415a;border-radius:18px;padding:28px;box-sizing:border-box}
    input,button,select{width:100%;box-sizing:border-box;padding:13px;border-radius:9px;margin-top:12px}
    input,select{background:#0d1727;border:1px solid #40536d;color:white}
    button{border:0;background:#367fd0;color:white;font-weight:700;cursor:pointer}
    .muted{color:#adbdcf;font-size:13px;line-height:1.6}.error{color:#ffb5b5}
    .section{border-top:1px solid #30415a;margin-top:24px;padding-top:20px}
    .language-switcher{position:fixed;top:16px;right:16px;display:flex;gap:6px}
    .lang-btn{width:auto;margin:0;padding:8px 10px;background:#24364f}
  </style>
</head>
<body>
  <nav class="language-switcher" aria-label="Language selection" data-i18n-aria-label="aiConnections.languageSelection">
    <button type="button" class="lang-btn" data-lang="en">EN</button>
    <button type="button" class="lang-btn" data-lang="ru">RU</button>
    <button type="button" class="lang-btn" data-lang="hy">HY</button>
  </nav>
  <main class="card">
    <h1 data-i18n="aiConnections.oauthLoginTitle">Connect your AI to KNOWME</h1>
    {% if message %}<p class="error" data-i18n="{{ message_key }}">{{ message }}</p>{% endif %}

    {% if claimable_projects %}
    <section class="section">
      <h2 data-i18n="aiConnections.newProjectClaimHeading">Connect a project with a separate Agent email</h2>
      <p class="muted" data-i18n="aiConnections.newProjectClaimLead">Choose the project you just submitted and enter the email where you want to receive the verification link. This can be different from the project's contact email.</p>
      <form method="post" action="{{ url_for('integrations.request_project_claim') }}">
        <input type="hidden" name="csrf_token" value="{{ csrf_token() }}">
        <input type="hidden" name="language" value="en" data-language-field>
        <label for="claim-project" data-i18n="aiConnections.claimProjectLabel">Project</label>
        <select id="claim-project" name="project_request_id" required>
          {% for item in claimable_projects %}
            <option value="{{ item.id }}">Project #{{ item.id }} — {{ item.website_type }} / {{ item.design_style }}</option>
          {% endfor %}
        </select>
        <label for="agent-email" data-i18n="aiConnections.agentAccountEmail">Agent account email</label>
        <input id="agent-email" name="email" type="email" maxlength="254" autocomplete="email" required placeholder="you@example.com" data-i18n-placeholder="aiConnections.emailPlaceholder" data-ai-validation="email">
        <button type="submit" data-i18n="aiConnections.sendAgentVerification">Send verification to this email</button>
      </form>
    </section>
    {% endif %}

    <section class="section">
      <h2 data-i18n="aiConnections.existingAgentHeading">Already have a KNOWME Agent account?</h2>
      <p class="muted" data-i18n="aiConnections.oauthLoginLead">Enter the email address for your KNOWME Agent account. It can be different from your project's contact email.</p>
      <form method="post" action="{{ url_for('integrations.oauth_login_link') }}">
        <input type="hidden" name="csrf_token" value="{{ csrf_token() }}">
        <input type="hidden" name="language" value="en" data-language-field>
        <label for="login-email" data-i18n="aiConnections.agentAccountEmail">Agent account email</label>
        <input id="login-email" name="email" type="email" maxlength="254" autocomplete="email" required placeholder="you@example.com" data-i18n-placeholder="aiConnections.emailPlaceholder" data-ai-validation="email">
        <button type="submit" data-i18n="aiConnections.oauthSendLogin">Send sign-in link</button>
      </form>
    </section>

    <section class="section">
      <h2 data-i18n="aiConnections.legacyClaimHeading">Already submitted a project earlier?</h2>
      <p class="muted" data-i18n="aiConnections.legacyClaimLead">For older project requests that were not submitted in this browser session, enter the original project contact email. After ownership is verified, you can use that email as your Agent account address.</p>
      <form method="post" action="{{ url_for('integrations.request_project_claims_by_email') }}">
        <input type="hidden" name="csrf_token" value="{{ csrf_token() }}">
        <input type="hidden" name="language" value="en" data-language-field>
        <label for="legacy-project-email" data-i18n="aiConnections.claimEmailLabel">Original project contact email</label>
        <input id="legacy-project-email" name="email" type="email" maxlength="254" autocomplete="email" required placeholder="you@example.com" data-i18n-placeholder="aiConnections.emailPlaceholder" data-ai-validation="email">
        <button type="submit" data-i18n="aiConnections.sendClaimLink">Send project verification link</button>
      </form>
    </section>
  </main>
  <script src="{{ url_for('static', filename='script.js') }}?v=20261210-agent-email-decoupled-1"></script>
</body>
</html>"""

LOGIN_VERIFY_TEMPLATE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title data-i18n="aiConnections.oauthVerifyTitle">Confirm KNOWME sign-in</title><style>body{font-family:Arial;background:#0b1220;color:#eaf1fb;padding:40px;line-height:1.6}.card{max-width:620px;margin:auto;background:#151f30;padding:28px;border-radius:16px;border:1px solid #30415a}button{padding:12px 18px;background:#367fd0;color:#fff;border:0;border-radius:8px;font-weight:700;cursor:pointer}.language-switcher{position:fixed;top:16px;right:16px;display:flex;gap:6px}.lang-btn{width:auto;margin:0;padding:8px 10px;background:#24364f}</style></head><body><nav class="language-switcher" aria-label="Language selection" data-i18n-aria-label="aiConnections.languageSelection"><button type="button" class="lang-btn" data-lang="en">EN</button><button type="button" class="lang-btn" data-lang="ru">RU</button><button type="button" class="lang-btn" data-lang="hy">HY</button></nav><main class="card"><h1 data-i18n="aiConnections.oauthVerifyTitle">Confirm sign-in</h1><p data-i18n="aiConnections.oauthVerifyLead">Click below to finish signing in to KNOWME Studio. This step prevents link scanners from consuming your one-time sign-in link.</p><form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token() }}"><button type="submit" data-i18n="aiConnections.continueKnowme">Continue to KNOWME</button></form></main><script src="{{ url_for('static', filename='script.js') }}?v=20261210-agent-email-decoupled-2"></script></body></html>"""

CONSENT_TEMPLATE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title data-i18n="aiConnections.oauthConsentTitle">Authorize AI Agent — KNOWME</title><style>body{font-family:Arial,sans-serif;background:#0b1220;color:#eaf1fb;display:grid;min-height:100vh;place-items:center;margin:0}.card{width:min(94vw,640px);background:#151f30;border:1px solid #30415a;border-radius:18px;padding:28px;box-sizing:border-box}select,button{width:100%;box-sizing:border-box;padding:12px;border-radius:9px;margin:8px 0 16px}select{background:#0d1727;color:white;border:1px solid #40536d}button{border:0;background:#367fd0;color:white;font-weight:700;cursor:pointer}.scope{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid #29394f}.muted{color:#adbdcf;font-size:13px;line-height:1.6}.warning{color:#fbd38d}.language-switcher{position:fixed;top:16px;right:16px;display:flex;gap:6px}.lang-btn{width:auto;margin:0;padding:8px 10px;background:#24364f}</style></head><body><nav class="language-switcher" aria-label="Language selection" data-i18n-aria-label="aiConnections.languageSelection"><button type="button" class="lang-btn" data-lang="en">EN</button><button type="button" class="lang-btn" data-lang="ru">RU</button><button type="button" class="lang-btn" data-lang="hy">HY</button></nav><main class="card"><h1 data-i18n="aiConnections.authorizeClient" data-i18n-params='{ "client": "{{ client.client_name }}" }'>Authorize {{ client.client_name }}</h1><p class="muted" data-i18n="aiConnections.authorizeLead">This external AI client is requesting access to one KNOWME project. Choose the project and approve only the permissions you want to grant.</p><form method="post" action="{{ url_for('integrations.oauth_authorize_decision') }}"><input type="hidden" name="csrf_token" value="{{ csrf_token() }}"><label for="project_id" data-i18n="aiConnections.chooseProject">Project</label><select name="project_id" id="project_id" required>{% for item in projects %}<option value="{{ item.project_request_id }}" data-i18n="aiConnections.projectOption" data-i18n-params='{ "id": {{ item.project_request_id }}, "type": "{{ item.website_type }}", "style": "{{ item.design_style }}" }'>Project request #{{ item.project_request_id }} — {{ item.website_type }} / {{ item.design_style }}</option>{% endfor %}</select><h3 data-i18n="aiConnections.requestedPermissions">Requested permissions</h3>{% for scope in requested_scopes %}<label class="scope"><input type="checkbox" name="scope" value="{{ scope }}" checked> <span><strong>{{ scope }}</strong> <span data-i18n="aiConnections.scopes.{{ scope }}"></span></span></label>{% endfor %}<p class="muted warning" data-i18n="aiConnections.permissionWarning">Do not approve permissions you do not understand. You can revoke the connection later from KNOWME Integrations.</p><button type="submit" data-i18n="aiConnections.approvePermissions">Approve selected permissions</button></form></main><script src="{{ url_for('static', filename='script.js') }}?v=20261210-agent-email-decoupled-2"></script></body></html>"""


OAUTH_MESSAGE_TEMPLATE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title data-i18n="{{ title_key }}">{{ title }}</title><style>body{font-family:Arial,sans-serif;background:#0b1220;color:#eaf1fb;display:grid;min-height:100vh;place-items:center;margin:0}.card{width:min(92vw,620px);background:#151f30;border:1px solid #30415a;border-radius:18px;padding:28px;box-sizing:border-box}.muted{color:#adbdcf;font-size:15px;line-height:1.6}.language-switcher{position:fixed;top:16px;right:16px;display:flex;gap:6px}.lang-btn{width:auto;margin:0;padding:8px 10px;background:#24364f;color:white;border:0;border-radius:8px}</style></head><body><nav class="language-switcher" aria-label="Language selection" data-i18n-aria-label="aiConnections.languageSelection"><button type="button" class="lang-btn" data-lang="en">EN</button><button type="button" class="lang-btn" data-lang="ru">RU</button><button type="button" class="lang-btn" data-lang="hy">HY</button></nav><main class="card"><h1 data-i18n="{{ title_key }}">{{ title }}</h1><p class="muted" data-i18n="{{ message_key }}">{{ message }}</p>{% if detail_key %}<p class="muted" data-i18n="{{ detail_key }}">{{ detail }}</p>{% endif %}{% if link_url %}<a href="{{ link_url }}" data-i18n="{{ link_key }}">{{ link_label }}</a>{% endif %}</main><script src="{{ url_for('static', filename='script.js') }}?v=20261210-agent-email-decoupled-2"></script></body></html>"""


CONSENT_TEMPLATE = CONSENT_TEMPLATE.replace(
    "</title><style>",
    "</title><link rel=\"stylesheet\" href=\"{{ url_for('static', filename='start-project-ai-builder.css') }}?v=20261210-agent-email-decoupled-2\"><style>",
    1,
).replace('<main class="card">', '<main class="card kn-oauth-consent">', 1)
CONSENT_TEMPLATE = CONSENT_TEMPLATE.replace(
    '<h3 data-i18n="aiConnections.requestedPermissions">',
    '<section class="kn-oauth-account"><span data-i18n="aiConnections.oauthAccountLabel">KNOWME account</span><strong>{{ identity.email }}</strong></section><p class="muted" data-i18n="aiConnections.oauthPrivacy">The selected client can only access one project and the service groups approved below. Retrieved project content is shared with that AI provider when it invokes a tool.</p><p class="muted" data-i18n="aiConnections.oauthClientIdentity">The client name below comes from external OAuth metadata and may not prove the brand identity. Confirm you started authorization from the intended application.</p><p class="muted" data-i18n="aiConnections.oauthTokenLifetime" data-i18n-params=\'{ "minutes": {{ access_token_minutes }}, "days": {{ refresh_token_days }} }\'>Access tokens expire after {{ access_token_minutes }} minutes. Refresh tokens expire after {{ refresh_token_days }} days and rotate when renewed.</p><h3 data-i18n="aiConnections.requestedPermissions">',
    1,
).replace(
    '<p class="muted warning"',
    '<section class="kn-oauth-tool-review"><h3 data-i18n="aiConnections.oauthToolReview">Tools this connection can use</h3><p class="muted" data-i18n="aiConnections.oauthToolHint">Uncheck a service permission to disable every listed tool in that group. Project read is required to bind the connection safely.</p>{% for tool in requested_tools %}<article class="kn-oauth-tool-row"><div><strong>{{ tool.name }}</strong><small>{{ tool.description }}</small></div><span class="kn-oauth-access {% if tool.write %}is-write{% else %}is-read{% endif %}" data-i18n="{% if tool.write %}aiConnections.oauthWriteAccess{% else %}aiConnections.oauthReadAccess{% endif %}">{% if tool.write %}Write{% else %}Read only{% endif %}</span><code>{{ tool.scope }}</code></article>{% endfor %}</section><p class="muted warning"',
    1,
).replace(
    '<input type="checkbox" name="scope" value="{{ scope }}" checked>',
    '{% if scope == "projects:read" %}<input type="checkbox" checked disabled aria-label="Project read is required"><input type="hidden" name="scope" value="{{ scope }}">{% else %}<input type="checkbox" name="scope" value="{{ scope }}">{% endif %}',
    1,
).replace(
    '<button type="submit" data-i18n="aiConnections.approvePermissions">Approve selected permissions</button>',
    '<div class="kn-oauth-actions"><button type="submit" name="decision" value="deny" class="kn-oauth-deny" data-i18n="aiConnections.denyPermissions">Deny request</button><button type="submit" name="decision" value="approve" data-i18n="aiConnections.approvePermissions">Approve selected permissions</button></div>',
    1,
).replace('?v=20261210-agent-email-decoupled-2', '?v=20261210-agent-email-decoupled-2', 1)


def _oauth_error(error: str, description: str = "", status: int = 400):
    body = {"error": error}
    if description:
        body["error_description"] = description[:240]
    response = jsonify(body)
    response.status_code = status
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def _localized_oauth_message(*, title_key: str, title: str, message_key: str, message: str,
                             status: int = 200, detail_key: str = "", detail: str = "",
                             link_url: str = "", link_key: str = "", link_label: str = ""):
    response = current_app.make_response(render_template_string(
        OAUTH_MESSAGE_TEMPLATE,
        title_key=title_key,
        title=title,
        message_key=message_key,
        message=message,
        detail_key=detail_key,
        detail=detail,
        link_url=link_url,
        link_key=link_key,
        link_label=link_label,
    ))
    response.status_code = status
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response



def _session_claimable_project_ids() -> list[int]:
    """Return unexpired project IDs signed into the current browser session."""
    raw_projects = session.get("agent_claimable_project_ids", {})
    if not isinstance(raw_projects, dict):
        return []
    now_epoch = int(time.time())
    result = []
    for raw_id, raw_issued_at in raw_projects.items():
        try:
            project_id = int(raw_id)
            issued_at = int(raw_issued_at)
        except (TypeError, ValueError):
            continue
        age_seconds = now_epoch - issued_at
        if project_id > 0 and 0 <= age_seconds <= 24 * 60 * 60 and project_id not in result:
            result.append(project_id)
    return result[-10:]


def _session_claimable_projects() -> list[dict]:
    """Load minimal display details for projects owned by this browser session."""
    project_ids = _session_claimable_project_ids()
    if not project_ids:
        return []
    from models import ProjectRequest

    with SessionLocal() as db:
        rows = db.scalars(
            select(ProjectRequest).where(ProjectRequest.id.in_(project_ids))
        ).all()
    by_id = {row.id: row for row in rows}
    return [
        {
            "id": project_id,
            "website_type": by_id[project_id].website_type,
            "design_style": by_id[project_id].design_style,
        }
        for project_id in project_ids if project_id in by_id
    ]


def _get_identity():
    identity_id = session.get("agent_identity_id")
    if not isinstance(identity_id, str):
        return None
    with SessionLocal() as db:
        identity = db.get(AgentIdentity, identity_id)
        if identity is None or identity.disabled_at is not None:
            return None
        return {"id": identity.id, "email": identity.email}


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    """HTTPS connection pinned to a previously validated public DNS address."""

    def __init__(self, host: str, address: str, *, timeout: float = 3.0):
        super().__init__(host, port=443, timeout=timeout, context=ssl.create_default_context())
        self._pinned_address = address

    def connect(self):
        raw = socket.create_connection((self._pinned_address, self.port), self.timeout)
        self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def _resolve_public_host(host: str) -> str:
    """Resolve a CIMD host and reject private, local, reserved, or mixed DNS answers."""
    try:
        answers = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise ValueError("The client metadata host could not be resolved") from exc
    addresses = list(dict.fromkeys(item[4][0] for item in answers))
    if not addresses or len(addresses) > 16:
        raise ValueError("The client metadata host has an invalid DNS response")
    parsed = []
    for value in addresses:
        try:
            address = ipaddress.ip_address(value.split("%", 1)[0])
        except ValueError as exc:
            raise ValueError("The client metadata host returned an invalid address") from exc
        if not address.is_global:
            raise ValueError("The client metadata host must resolve only to public IP addresses")
        parsed.append(value)
    return parsed[0]


def _client_id_storage_key(client_id: str) -> str:
    """Map long CIMD HTTPS URLs to the existing 80-character OAuthClient key."""
    if client_id.startswith("https://"):
        return "cimd_" + hashlib.sha256(client_id.encode("utf-8")).hexdigest()
    return client_id


def _fetch_cimd_metadata(client_id_url: str) -> dict:
    """Fetch and validate a small OAuth Client ID Metadata Document without redirects."""
    if not isinstance(client_id_url, str) or len(client_id_url) > 2048:
        raise ValueError("The client_id must be a valid HTTPS metadata URL")
    with _CIMD_CACHE_LOCK:
        cached = _CIMD_CACHE.get(client_id_url)
        if cached and cached[0] > time.monotonic():
            return dict(cached[1])
        if cached:
            _CIMD_CACHE.pop(client_id_url, None)
    parsed = urlsplit(client_id_url)
    if (
        parsed.scheme != "https" or not parsed.hostname or not parsed.path or parsed.path == "/"
        or parsed.username or parsed.password or parsed.fragment or parsed.query
        or (parsed.port not in (None, 443))
        or any(character.isspace() for character in client_id_url)
    ):
        raise ValueError("CIMD client_id must be an HTTPS URL on port 443 without query or fragment")
    host = parsed.hostname.encode("idna").decode("ascii").lower()
    pinned_ip = _resolve_public_host(host)
    path = parsed.path or "/"
    connection = _PinnedHTTPSConnection(host, pinned_ip, timeout=3.0)
    try:
        connection.request(
            "GET", path, headers={
                "Accept": "application/json",
                "User-Agent": "KNOWME-OAuth-CIMD/1.0",
                "Connection": "close",
            },
        )
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("The client metadata document must return HTTP 200 without redirects")
        content_type = (response.getheader("Content-Type") or "").split(";", 1)[0].strip().lower()
        if content_type != "application/json":
            raise ValueError("The client metadata document must use a JSON content type")
        cache_control = (response.getheader("Cache-Control") or "").lower()
        body = response.read(5121)
        if len(body) > 5120:
            raise ValueError("The client metadata document exceeds the 5 KB limit")
    except (OSError, ssl.SSLError, http.client.HTTPException) as exc:
        raise ValueError("The client metadata document could not be fetched securely") from exc
    finally:
        connection.close()
    try:
        metadata = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("The client metadata document is not valid UTF-8 JSON") from exc
    if not isinstance(metadata, dict) or metadata.get("client_id") != client_id_url:
        raise ValueError("The metadata document client_id must exactly match the requested URL")
    if not isinstance(metadata.get("client_name"), str) or not metadata["client_name"].strip():
        raise ValueError("CIMD must include a non-empty client_name")
    if metadata.get("token_endpoint_auth_method", "none") != "none":
        raise ValueError("Only public OAuth clients using token_endpoint_auth_method=none are supported")
    if "client_secret" in metadata or "client_secret_expires_at" in metadata:
        raise ValueError("A public CIMD client must not publish a client secret")
    redirect_uris = metadata.get("redirect_uris")
    if (
        not isinstance(redirect_uris, list) or not 1 <= len(redirect_uris) <= 8
        or any(not isinstance(uri, str) for uri in redirect_uris)
        or len(set(uri for uri in redirect_uris if isinstance(uri, str))) != len(redirect_uris)
        or any(not validate_redirect_uri(uri) for uri in redirect_uris)
    ):
        raise ValueError("CIMD must list one to eight valid exact redirect_uris")
    grant_types = metadata.get("grant_types", ["authorization_code"])
    response_types = metadata.get("response_types", ["code"])
    if (
        not isinstance(grant_types, list)
        or any(not isinstance(value, str) for value in grant_types)
        or "authorization_code" not in grant_types
    ):
        raise ValueError("CIMD must support the authorization_code grant")
    if any(value not in {"authorization_code", "refresh_token"} for value in grant_types):
        raise ValueError("The requested OAuth grant type is not supported")
    if (
        not isinstance(response_types, list)
        or any(not isinstance(value, str) for value in response_types)
        or "code" not in response_types
        or any(value != "code" for value in response_types)
    ):
        raise ValueError("CIMD must support the code response type")
    client_uri = str(metadata.get("client_uri", ""))[:500]
    if client_uri:
        uri = urlsplit(client_uri)
        if uri.scheme != "https" or not uri.hostname or uri.username or uri.password:
            raise ValueError("client_uri must be an absolute HTTPS URL")
    name = safe_client_name(metadata["client_name"])
    validated = {
        "client_id": _client_id_storage_key(client_id_url),
        "client_id_url": client_id_url,
        "client_name": name,
        "client_uri": client_uri,
        "redirect_uris": redirect_uris,
        "grant_types": list(dict.fromkeys(grant_types)),
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }
    directives = [part.strip() for part in cache_control.split(",") if part.strip()]
    max_age = None
    for directive in directives:
        key, separator, value = directive.partition("=")
        if separator and key.strip() == "max-age":
            try:
                max_age = max(0, min(86400, int(value.strip().strip('"'))))
            except ValueError:
                max_age = 0
            break
    if max_age and not any(item in cache_control for item in ("no-store", "no-cache", "private")):
        with _CIMD_CACHE_LOCK:
            _CIMD_CACHE[client_id_url] = (time.monotonic() + max_age, dict(validated))
    return validated


def _resolve_oauth_client(client_id: str) -> dict:
    if not isinstance(client_id, str) or not client_id or len(client_id) > 2048:
        raise ValueError("A valid OAuth client_id is required")
    if client_id.startswith("https://"):
        metadata = _fetch_cimd_metadata(client_id)
        client_key = metadata["client_id"]
        with SessionLocal() as db:
            client = db.get(OAuthClient, client_key)
            if client is None:
                client = OAuthClient(
                    client_id=client_key,
                    client_id_url=metadata["client_id_url"],
                    client_name=metadata["client_name"],
                    redirect_uris=metadata["redirect_uris"],
                    client_uri=metadata["client_uri"],
                    grant_types=metadata["grant_types"],
                    response_types=metadata["response_types"],
                    token_endpoint_auth_method="none",
                )
                db.add(client)
            else:
                # The HTTPS metadata document is the source of truth for public
                # client metadata; redirect URIs are refreshed on each authorize.
                client.client_name = metadata["client_name"]
                client.client_id_url = metadata["client_id_url"]
                client.redirect_uris = metadata["redirect_uris"]
                client.client_uri = metadata["client_uri"]
                client.grant_types = metadata["grant_types"]
                client.response_types = metadata["response_types"]
            db.commit()
        return metadata
    with SessionLocal() as db:
        client = db.get(OAuthClient, client_id)
        if client is None:
            raise ValueError("Unknown OAuth client")
        return {
            "client_id": client.client_id,
            "client_id_url": client.client_id_url or "",
            "client_name": client.client_name,
            "client_uri": client.client_uri or "",
            "redirect_uris": list(client.redirect_uris or []),
            "grant_types": list(client.grant_types or []),
            "response_types": list(client.response_types or []),
            "token_endpoint_auth_method": client.token_endpoint_auth_method,
        }


def _validate_authorize_request(args: dict) -> tuple[dict, list[str]]:
    if args.get("response_type") != "code":
        raise ValueError("Only the authorization_code response type is supported")
    external_client_id = str(args.get("client_id", ""))
    redirect_uri = str(args.get("redirect_uri", ""))
    state = str(args.get("state", ""))
    challenge = str(args.get("code_challenge", ""))
    method = args.get("code_challenge_method")
    resource = str(args.get("resource", ""))
    if not state or len(state) > 512:
        raise ValueError("A state parameter is required")
    if method != "S256" or len(challenge) != 43:
        raise ValueError("PKCE S256 is required")
    if resource != settings.mcp_resource_url:
        raise ValueError("The resource parameter does not match the KNOWME MCP server")
    if not __import__("re").fullmatch(r"[A-Za-z0-9_-]{43}", challenge):
        raise ValueError("Invalid PKCE challenge")
    client_data = _resolve_oauth_client(external_client_id)
    if not redirect_uri_matches(client_data["redirect_uris"], redirect_uri):
        raise ValueError("Unknown client or redirect URI mismatch")
    raw_scopes = str(args.get("scope", "projects:read")).split()
    scopes = list(dict.fromkeys(raw_scopes))
    if not valid_scope_list(scopes) or "projects:read" not in scopes:
        raise ValueError("Requested scopes are invalid or omit projects:read")
    if "offline_access" in scopes and "refresh_token" not in client_data["grant_types"]:
        raise ValueError("This client does not support refresh tokens required by offline_access")
    return client_data, scopes


def _pending_oauth_args() -> dict | None:
    pending = session.get("agent_pending_oauth")
    return pending if isinstance(pending, dict) else None


def _append_code_to_redirect(uri: str, code: str, state: str) -> str:
    parsed = urlsplit(uri)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    query.extend([("code", code), ("state", state), ("iss", settings.site_url)])
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query), ""))


def _append_authorization_error(uri: str, state: str) -> str:
    parsed = urlsplit(uri)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    query.extend([
        ("error", "access_denied"),
        ("error_description", "The KNOWME user denied this authorization request."),
        ("state", state),
        ("iss", settings.site_url),
    ])
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query), ""))


@bp.get("/.well-known/oauth-authorization-server")
def oauth_authorization_server_metadata():
    issuer = settings.site_url
    return jsonify({
        "issuer": issuer,
        "authorization_endpoint": f"{issuer}/oauth/authorize",
        "token_endpoint": f"{issuer}/oauth/token",
        "registration_endpoint": f"{issuer}/oauth/register",
        "revocation_endpoint": f"{issuer}/oauth/revoke",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": True,
        "client_id_metadata_document_supported": True,
        "scopes_supported": list(settings.allowed_scopes),
        "resource_parameter_supported": True,
    })


@bp.post("/oauth/register")
def oauth_register():
    """OAuth Dynamic Client Registration for public MCP clients."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _oauth_error("invalid_client_metadata", "A JSON object is required")
    redirect_uris = data.get("redirect_uris")
    if not isinstance(redirect_uris, list) or not 1 <= len(redirect_uris) <= 8:
        return _oauth_error("invalid_client_metadata", "Provide between one and eight redirect_uris")
    if any(not isinstance(uri, str) for uri in redirect_uris) or any(not validate_redirect_uri(uri) for uri in redirect_uris) or len(set(uri for uri in redirect_uris if isinstance(uri, str))) != len(redirect_uris):
        return _oauth_error("invalid_redirect_uri", "Only exact HTTPS or loopback HTTP redirect URIs are accepted")
    grant_types = data.get("grant_types", ["authorization_code", "refresh_token"])
    response_types = data.get("response_types", ["code"])
    auth_method = data.get("token_endpoint_auth_method", "none")
    if not isinstance(grant_types, list) or any(not isinstance(x, str) for x in grant_types) or "authorization_code" not in grant_types or any(x not in {"authorization_code", "refresh_token"} for x in grant_types):
        return _oauth_error("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported")
    if (
        not isinstance(response_types, list)
        or any(not isinstance(value, str) for value in response_types)
        or "code" not in response_types
        or any(value != "code" for value in response_types)
    ):
        return _oauth_error("invalid_client_metadata", "Only the code response type is supported")
    if auth_method != "none" or "client_secret" in data:
        return _oauth_error("invalid_client_metadata", "Only public clients using token_endpoint_auth_method=none are supported")

    client_id = "knm_" + secrets.token_urlsafe(28)
    name = safe_client_name(data.get("client_name", "External AI Client"))
    client_uri = str(data.get("client_uri", ""))[:500]
    if client_uri:
        parsed_client_uri = urlsplit(client_uri)
        if parsed_client_uri.scheme != "https" or not parsed_client_uri.hostname or parsed_client_uri.username or parsed_client_uri.password:
            return _oauth_error("invalid_client_metadata", "client_uri must be an absolute HTTPS URL")
    with SessionLocal() as db:
        db.add(OAuthClient(
            client_id=client_id,
            client_name=name,
            redirect_uris=redirect_uris,
            client_uri=client_uri,
            grant_types=list(dict.fromkeys(grant_types)),
            response_types=["code"],
            token_endpoint_auth_method="none",
        ))
        db.commit()
    response = jsonify({
        "client_id": client_id,
        "client_name": name,
        "redirect_uris": redirect_uris,
        "grant_types": list(dict.fromkeys(grant_types)),
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
        "client_id_issued_at": int(utcnow().timestamp()),
    })
    response.status_code = 201
    response.headers["Cache-Control"] = "no-store"
    return response


@bp.get("/oauth/authorize")
def oauth_authorize():
    args = request.args.to_dict(flat=True)
    try:
        client, requested_scopes = _validate_authorize_request(args)
    except ValueError as exc:
        return _oauth_error("invalid_request", str(exc))
    pending = {
        "client_id": client["client_id"],
        "redirect_uri": args["redirect_uri"],
        "response_type": "code",
        "state": args["state"],
        "code_challenge": args["code_challenge"],
        "code_challenge_method": "S256",
        "resource": settings.mcp_resource_url,
        "scope": " ".join(requested_scopes),
    }
    session["agent_pending_oauth"] = pending
    identity = _get_identity()
    if identity is None:
        return render_template_string(
            LOGIN_TEMPLATE,
            message=None,
            message_key="",
            claimable_projects=_session_claimable_projects(),
        )

    with SessionLocal() as db:
        grants = db.scalars(
            select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == identity["id"],
                AgentProjectGrant.revoked_at.is_(None),
            ).order_by(AgentProjectGrant.granted_at.desc())
        ).all()
        project_rows = []
        for grant in grants:
            project = db.get(_knowme_project_model(), grant.project_request_id)
            if project is not None:
                project_rows.append({
                    "project_request_id": grant.project_request_id,
                    "website_type": project.website_type,
                    "design_style": project.design_style,
                    "allowed_scopes": grant.allowed_scopes or [],
                })
    if not project_rows:
        return _localized_oauth_message(
            title_key="aiConnections.noVerifiedProject",
            title="No KNOWME project is connected to this Agent account.",
            message_key="aiConnections.verifyThenStart",
            message="Submit a Start Project request, then verify the Agent email you want to use for that project.",
            status=403,
            link_url=f"{settings.site_url}/start-project",
            link_key="aiConnections.startProject",
            link_label="Start a website project",
        )
    return render_template_string(
        CONSENT_TEMPLATE,
        client=client,
        projects=project_rows,
        requested_scopes=requested_scopes,
        requested_tools=[tool for tool in MCP_TOOL_CATALOG if tool["scope"] in requested_scopes],
        identity=identity,
        access_token_minutes=max(1, round(settings.access_token_seconds / 60)),
        refresh_token_days=settings.refresh_token_days,
    )


def _knowme_project_model():
    # Resolve the host application's model lazily to avoid a root app.py import.
    from models import ProjectRequest
    return ProjectRequest


@bp.post("/oauth/login-link")
def oauth_login_link():
    pending = _pending_oauth_args()
    if pending is None:
        return _oauth_error("invalid_request", "There is no pending authorization request")
    email = request.form.get("email", "")
    language = request.form.get("language", "en").strip().lower()
    if language not in {"en", "hy", "ru"}:
        language = "en"
    try:
        issue_login_link(email, language=language)
    except EmailDeliveryUnavailable:
        current_app.logger.warning("Could not deliver external-agent sign-in link")
        return render_template_string(
            LOGIN_TEMPLATE,
            message="Email delivery is temporarily unavailable. Please try again later.",
            message_key="aiConnections.oauthLoginDeliveryError",
            claimable_projects=_session_claimable_projects(),
        ), 503
    # Generic response prevents account/email enumeration.
    return _localized_oauth_message(
        title_key="aiConnections.emailSentTitle",
        title="Check your email",
        message_key="aiConnections.emailSentBody",
        message="If this email belongs to a verified KNOWME Agent account, a one-time sign-in link has been sent.",
    )


@bp.route("/integrations/login/<token>", methods=["GET", "POST"])
def oauth_magic_login(token: str):
    from .models import AgentLoginToken
    from .security import token_digest
    if request.method == "GET":
        with SessionLocal() as db:
            row = db.scalar(select(AgentLoginToken).where(AgentLoginToken.token_hash == token_digest(token)))
            if row is None or row.consumed_at is not None or as_utc(row.expires_at) <= utcnow():
                return _localized_oauth_message(
                    title_key="aiConnections.oauthVerifyTitle", title="Confirm sign-in",
                    message_key="aiConnections.invalidLoginLink",
                    message="This sign-in link is invalid, expired or already used.", status=400,
                )
        response = current_app.make_response(render_template_string(LOGIN_VERIFY_TEMPLATE))
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response
    from .claims import consume_login_link
    try:
        identity = consume_login_link(token)
    except ClaimError:
        return _localized_oauth_message(
            title_key="aiConnections.oauthVerifyTitle", title="Confirm sign-in",
            message_key="aiConnections.invalidLoginLink",
            message="This sign-in link is invalid, expired or already used.", status=400,
        )
    session["agent_identity_id"] = identity.id
    session.permanent = True
    pending = _pending_oauth_args()
    if not pending:
        return redirect("/integrations")
    response = redirect(url_for("integrations.oauth_authorize", **pending))
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@bp.post("/oauth/authorize/decision")
def oauth_authorize_decision():
    pending = _pending_oauth_args()
    identity = _get_identity()
    if pending is None or identity is None:
        return _oauth_error("access_denied", "Please verify your KNOWME Agent account again", 403)
    try:
        client, requested_scopes = _validate_authorize_request(pending)
    except ValueError as exc:
        return _oauth_error("invalid_request", str(exc))
    decision = request.form.get("decision", "approve")
    if decision == "deny":
        session.pop("agent_pending_oauth", None)
        response = redirect(_append_authorization_error(pending["redirect_uri"], pending["state"]))
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response
    if decision != "approve":
        return _oauth_error("invalid_request", "Choose approve or deny")
    try:
        project_id = int(request.form.get("project_id", "0"))
    except ValueError:
        return _oauth_error("invalid_request", "Invalid project selection")
    selected_scopes = list(dict.fromkeys(request.form.getlist("scope")))
    if not selected_scopes or any(scope not in requested_scopes for scope in selected_scopes):
        return _oauth_error("invalid_scope", "Select only scopes requested by this client")
    if not valid_scope_list(selected_scopes) or "projects:read" not in selected_scopes:
        return _oauth_error("invalid_scope", "projects:read is required")

    now = utcnow()
    code = random_token(40)
    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        grant_scopes = set(grant.allowed_scopes or []) if grant is not None else set()
        if grant is None or not set(selected_scopes).issubset(grant_scopes):
            return _oauth_error("access_denied", "This project does not allow the selected permissions", 403)
        db.add(OAuthAuthorizationCode(
            code_hash=token_digest(code),
            client_id=client["client_id"],
            identity_id=identity["id"],
            project_request_id=project_id,
            redirect_uri=pending["redirect_uri"],
            scopes=selected_scopes,
            code_challenge=pending["code_challenge"],
            resource=settings.mcp_resource_url,
            expires_at=now + timedelta(seconds=settings.oauth_code_seconds),
        ))
        db.commit()
    session.pop("agent_pending_oauth", None)
    return redirect(_append_code_to_redirect(pending["redirect_uri"], code, pending["state"]))


def _create_token_pair(db, *, client_id: str, identity_id: str, project_id: int, scopes: list[str], resource: str, allow_refresh: bool, family_id: str | None = None) -> dict:
    now = utcnow()
    access = random_token(48)
    token_family_id = family_id or secrets.token_hex(18)
    db.add(OAuthAccessToken(
        token_hash=token_digest(access), client_id=client_id, identity_id=identity_id,
        project_request_id=project_id, family_id=token_family_id, scopes=scopes, resource=resource,
        expires_at=now + timedelta(seconds=settings.access_token_seconds),
    ))
    response = {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": settings.access_token_seconds,
        "scope": " ".join(scopes),
    }
    if allow_refresh and "offline_access" in scopes:
        refresh = random_token(48)
        db.add(OAuthRefreshToken(
            token_hash=token_digest(refresh), family_id=token_family_id,
            client_id=client_id, identity_id=identity_id, project_request_id=project_id,
            scopes=scopes, resource=resource,
            expires_at=now + timedelta(days=settings.refresh_token_days),
        ))
        response["refresh_token"] = refresh
    return response


@bp.post("/oauth/token")
def oauth_token():
    if request.mimetype != "application/x-www-form-urlencoded":
        return _oauth_error("invalid_request", "Token requests must use application/x-www-form-urlencoded")
    data = request.form
    external_client_id = data.get("client_id", "")
    if not external_client_id or len(external_client_id) > 2048 or data.get("client_secret"):
        return _oauth_error("invalid_client", "Only public clients with token_endpoint_auth_method=none are supported", 401)
    client_id = _client_id_storage_key(external_client_id)
    grant_type = data.get("grant_type", "")
    now = utcnow()
    with SessionLocal() as db:
        client = db.get(OAuthClient, client_id)
        if client is None or client.token_endpoint_auth_method != "none":
            return _oauth_error("invalid_client", "Unknown public client", 401)

        if grant_type == "authorization_code":
            code = data.get("code", "")
            redirect_uri = data.get("redirect_uri", "")
            verifier = data.get("code_verifier", "")
            resource = data.get("resource", "")
            row = db.scalar(select(OAuthAuthorizationCode).where(
                OAuthAuthorizationCode.code_hash == token_digest(code)
            ).with_for_update()) if code else None
            if row is None or row.client_id != client_id or row.consumed_at is not None or as_utc(row.expires_at) <= now:
                return _oauth_error("invalid_grant", "Authorization code is invalid, expired or already used")
            if redirect_uri != row.redirect_uri or resource != row.resource or resource != settings.mcp_resource_url:
                return _oauth_error("invalid_grant", "redirect_uri or resource mismatch")
            if not pkce_s256_matches(verifier, row.code_challenge):
                return _oauth_error("invalid_grant", "PKCE verification failed")
            grant = db.scalar(select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == row.identity_id,
                AgentProjectGrant.project_request_id == row.project_request_id,
                AgentProjectGrant.revoked_at.is_(None),
            ))
            if (
                grant is None
                or not set(row.scopes or []).issubset(set(grant.allowed_scopes or []))
                or not set(row.scopes or []).issubset(set(settings.allowed_scopes))
            ):
                return _oauth_error("invalid_grant", "Project permission was revoked")
            row.consumed_at = now
            token_pair = _create_token_pair(
                db, client_id=client_id, identity_id=row.identity_id,
                project_id=row.project_request_id, scopes=row.scopes,
                resource=row.resource,
                allow_refresh=("refresh_token" in (client.grant_types or [])),
            )
            db.commit()
            response = jsonify(token_pair)
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
            return response

        if grant_type == "refresh_token":
            if "refresh_token" not in (client.grant_types or []):
                return _oauth_error("unauthorized_client", "This client was not registered for refresh tokens", 400)
            refresh_value = data.get("refresh_token", "")
            resource = data.get("resource", "")
            row = db.scalar(select(OAuthRefreshToken).where(
                OAuthRefreshToken.token_hash == token_digest(refresh_value)
            ).with_for_update()) if refresh_value else None
            if row is None or row.client_id != client_id or row.revoked_at is not None or as_utc(row.expires_at) <= now:
                return _oauth_error("invalid_grant", "Refresh token is invalid or expired")
            if row.used_at is not None:
                # Reuse of a rotated refresh token: revoke the complete refresh family.
                db.execute(update(OAuthRefreshToken).where(OAuthRefreshToken.family_id == row.family_id).values(revoked_at=now))
                db.execute(update(OAuthAccessToken).where(OAuthAccessToken.family_id == row.family_id).values(revoked_at=now))
                db.commit()
                return _oauth_error("invalid_grant", "Refresh token reuse detected; reconnect the agent")
            if resource != row.resource or resource != settings.mcp_resource_url:
                return _oauth_error("invalid_grant", "Resource mismatch")
            grant = db.scalar(select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == row.identity_id,
                AgentProjectGrant.project_request_id == row.project_request_id,
                AgentProjectGrant.revoked_at.is_(None),
            ))
            if (
                grant is None
                or not set(row.scopes or []).issubset(set(grant.allowed_scopes or []))
                or not set(row.scopes or []).issubset(set(settings.allowed_scopes))
            ):
                row.revoked_at = now
                db.commit()
                return _oauth_error("invalid_grant", "Project permission was revoked")
            row.used_at = now
            token_pair = _create_token_pair(
                db, client_id=client_id, identity_id=row.identity_id,
                project_id=row.project_request_id, scopes=row.scopes,
                resource=row.resource, allow_refresh=True, family_id=row.family_id,
            )
            db.commit()
            response = jsonify(token_pair)
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
            return response

    return _oauth_error("unsupported_grant_type", "Only authorization_code and refresh_token are supported")


@bp.post("/oauth/revoke")
def oauth_revoke():
    if request.mimetype != "application/x-www-form-urlencoded":
        return _oauth_error("invalid_request", "Use application/x-www-form-urlencoded")
    raw = request.form.get("token", "")
    if not raw:
        return ("", 200)
    digest = token_digest(raw)
    now = utcnow()
    with SessionLocal() as db:
        access = db.get(OAuthAccessToken, digest)
        connection_scope = None
        if access is not None:
            access.revoked_at = now
            connection_scope = (access.identity_id, access.client_id, access.project_request_id)
        refresh = db.get(OAuthRefreshToken, digest)
        if refresh is not None:
            db.execute(update(OAuthRefreshToken).where(OAuthRefreshToken.family_id == refresh.family_id).values(revoked_at=now))
            db.execute(update(OAuthAccessToken).where(OAuthAccessToken.family_id == refresh.family_id).values(revoked_at=now))
            connection_scope = (refresh.identity_id, refresh.client_id, refresh.project_request_id)
        if connection_scope:
            identity_id, client_id, project_id = connection_scope
            still_active = db.scalar(select(OAuthAccessToken.token_hash).where(
                OAuthAccessToken.identity_id == identity_id,
                OAuthAccessToken.client_id == client_id,
                OAuthAccessToken.project_request_id == project_id,
                OAuthAccessToken.revoked_at.is_(None),
                OAuthAccessToken.expires_at > now,
            ).limit(1))
            if still_active is None:
                db.execute(update(AgentClientConnection).where(
                    AgentClientConnection.identity_id == identity_id,
                    AgentClientConnection.client_id == client_id,
                    AgentClientConnection.project_request_id == project_id,
                    AgentClientConnection.revoked_at.is_(None),
                ).values(revoked_at=now))
        db.commit()
    return ("", 200)

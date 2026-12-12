"""Flask routes for project claiming, OAuth, approvals and MCP internal API."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from html import escape as html_escape
from pathlib import Path, PurePosixPath
import base64
import io
import json
import hashlib
import hmac
import mimetypes
import os
import re
import shutil
import secrets
import stat
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

from flask import Response, abort, current_app, flash, g, jsonify, redirect, render_template, render_template_string, request, send_file, session, url_for
from sqlalchemy import func, select, update
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from cryptography.fernet import Fernet, InvalidToken

from database import SessionLocal
from models import ProjectRequest

from .claims import ClaimError, consume_project_claim, issue_login_link, send_project_claim_invitation
from .config import settings
from .email_service import EmailDeliveryUnavailable
from .models import (
    AgentApproval, AgentClientConnection, AgentDeployment, AgentIdentity, AgentProjectAsset, AgentProjectGrant,
    AgentJob, AgentSketchfabAsset, AgentSketchfabConnection, AgentToolAudit, AgentWebsiteDraft, InternalAgentProfile,
    OAuthAccessToken, OAuthAuthorizationCode, OAuthClient, OAuthRefreshToken,
)
from .oauth import (
    bp,
    _localized_oauth_message,
    _session_claimable_project_ids,
    _session_claimable_projects,
)
from .security import as_utc, get_bearer_token, normalize_email, require_internal_secret, token_digest, utcnow
from .services.project_service import (
    AgentOperationError, add_3d_asset, audit_tool, get_approval,
    get_authorized_project, get_latest_draft, list_3d_assets,
    request_publish_approval, save_website_draft,
)
from .services.website_validator import validate_website_files
from .services.token_service import AgentPrincipal, require_scope, validate_access_token
from knowme_mcp.tools import AGENT_TOOL_REGISTRY, MCP_TOOL_CATALOG



# --------------------------- Sketchfab integration ---------------------------
# Search is public metadata only. Download always requires the end user's own
# Sketchfab OAuth grant and a model license that permits commercial adaptation.
SKETCHFAB_API = "https://api.sketchfab.com/v3"
SKETCHFAB_REDIRECT_PATH = "/integrations/sketchfab/callback"
SKETCHFAB_ALLOWED_LICENSES = {
    "cc0", "cc0-1.0", "by", "cc-by", "cc-by-3.0", "cc-by-4.0",
}
SKETCHFAB_FILE_EXTENSIONS = {".glb", ".gltf", ".bin", ".png", ".jpg", ".jpeg", ".webp"}
SKETCHFAB_MAX_ARCHIVE_BYTES = 70 * 1024 * 1024
SKETCHFAB_MAX_EXTRACTED_BYTES = 75 * 1024 * 1024
SKETCHFAB_PROJECT_STORAGE_BYTES = 80 * 1024 * 1024
SKETCHFAB_MAX_FILES = 180


def _flash_ai_connections(key: str, fallback: str, category: str = "success") -> None:
    flash({"key": f"aiConnections.{key}", "fallback": fallback}, category)


def _cancel_internal_agent_jobs(db, *, identity_id: str, project_id: int | None = None,
                                client_id: str | None = None,
                                reason: str = "PERMISSION_REVOKED") -> None:
    """Stop active internal work and erase any approval prompt context."""
    statement = select(AgentJob).where(
        AgentJob.identity_id == identity_id,
        AgentJob.job_type.in_(("internal_task", "internal_tool_approval")),
        AgentJob.status.in_(("queued", "running", "waiting_approval")),
    )
    if project_id is not None:
        statement = statement.where(AgentJob.project_request_id == project_id)
    if client_id is not None:
        statement = statement.where(AgentJob.client_id == client_id)
    for job in db.scalars(statement).all():
        job.error_code = reason
        if job.job_type == "internal_tool_approval":
            job.status = "revoked"
            job.result = {}
            continue
        result = dict(job.result or {})
        result.update({"stage": "cancelled", "cancel_requested": True})
        job.result = result
        job.status = "cancelled"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _sketchfab_request(url: str, *, method: str = "GET", data: bytes | None = None,
                       headers: dict | None = None, max_bytes: int = 2 * 1024 * 1024,
                       allowed_hosts: set[str] | None = None) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    hosts = allowed_hosts or {"api.sketchfab.com"}
    if parsed.scheme != "https" or parsed.hostname not in hosts or parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValueError("Sketchfab returned an unexpected HTTPS endpoint")
    request_obj = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    opener = urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(request_obj, timeout=12) as response:
            if response.status < 200 or response.status >= 300:
                raise ValueError(f"Sketchfab request returned HTTP {response.status}")
            final = urllib.parse.urlsplit(response.geturl())
            if final.scheme != "https" or final.hostname not in hosts:
                raise ValueError("Sketchfab request redirected outside its trusted host")
            length = response.headers.get("Content-Length")
            if length and int(length) > max_bytes:
                raise ValueError("Sketchfab response exceeds the allowed size")
            body = response.read(max_bytes + 1)
            if len(body) > max_bytes:
                raise ValueError("Sketchfab response exceeds the allowed size")
            return body
    except urllib.error.HTTPError as exc:
        raise ValueError(f"Sketchfab request failed with HTTP {exc.code}") from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise ValueError("Sketchfab is temporarily unreachable") from exc


def _sketchfab_json(url: str, *, bearer: str = "", method: str = "GET", form: dict | None = None, allowed_hosts: set[str] | None = None) -> dict:
    body = urllib.parse.urlencode(form).encode("utf-8") if form is not None else None
    headers = {"Accept": "application/json", "User-Agent": "KNOWME-Studio/1.0"}
    if body is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    raw = _sketchfab_request(url, method=method, data=body, headers=headers, max_bytes=2 * 1024 * 1024, allowed_hosts=allowed_hosts)
    try:
        result = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ValueError("Sketchfab returned invalid JSON") from None
    if not isinstance(result, dict):
        raise ValueError("Sketchfab returned an unexpected response")
    return result


def _sketchfab_license(model: dict) -> tuple[str, str, str]:
    raw = model.get("license") or {}
    if isinstance(raw, str):
        slug, label, license_url = raw, raw, ""
    elif isinstance(raw, dict):
        slug = str(raw.get("slug") or raw.get("name") or "")
        label = str(raw.get("label") or raw.get("fullName") or slug)
        license_url = str(raw.get("url") or raw.get("uri") or "")
    else:
        slug, label, license_url = "", "", ""
    normalized = slug.strip().lower().replace("_", "-").replace(" ", "-")
    if normalized in {"cc-by-4.0", "cc-by-3.0", "cc0-1.0"}:
        pass
    elif normalized == "cc0":
        pass
    elif normalized in {"by", "cc-by"}:
        pass
    else:
        raise ValueError("This Sketchfab model license is not approved for commercial website use")
    if license_url:
        parsed = urllib.parse.urlsplit(license_url)
        if parsed.scheme != "https" or parsed.hostname not in {"creativecommons.org", "sketchfab.com"}:
            license_url = ""
    return label[:120], license_url[:500], normalized


def _sketchfab_model_summary(model: dict) -> dict:
    uid = str(model.get("uid") or "").lower()
    if not re.fullmatch(r"[a-f0-9]{32}", uid):
        raise ValueError("Sketchfab returned a model with an invalid UID")
    downloadable = bool(model.get("isDownloadable", model.get("downloadable", False)))
    license_name, license_url, license_slug = _sketchfab_license(model)
    user = model.get("user") if isinstance(model.get("user"), dict) else {}
    thumbnails = model.get("thumbnails") if isinstance(model.get("thumbnails"), dict) else {}
    images = thumbnails.get("images") if isinstance(thumbnails.get("images"), list) else []
    thumbnail = ""
    for image_item in sorted((item for item in images if isinstance(item, dict)), key=lambda item: int(item.get("width") or 0), reverse=True):
        candidate = str(image_item.get("url") or "")
        parsed_thumb = urllib.parse.urlsplit(candidate)
        if parsed_thumb.scheme == "https" and parsed_thumb.hostname and (parsed_thumb.hostname == "sketchfab.com" or parsed_thumb.hostname.endswith(".sketchfab.com")):
            thumbnail = candidate[:500]
            break
    source_url = str(model.get("url") or model.get("viewerUrl") or "")
    parsed_source = urllib.parse.urlsplit(source_url)
    if parsed_source.scheme != "https" or parsed_source.hostname not in {"sketchfab.com", "www.sketchfab.com"}:
        source_url = f"https://sketchfab.com/3d-models/{uid}"
    return {
        "uid": uid,
        "title": str(model.get("name") or "Sketchfab 3D model")[:180],
        "author": str(user.get("username") or user.get("displayName") or "Sketchfab creator")[:120],
        "license": license_name,
        "license_url": license_url,
        "license_slug": license_slug,
        "source_url": source_url[:500],
        "thumbnail_url": thumbnail,
        "downloadable": downloadable,
    }


def _sketchfab_fernet() -> Fernet:
    key = os.getenv("SKETCHFAB_TOKEN_ENCRYPTION_KEY", "").strip().encode("ascii", "ignore")
    if not key:
        raise RuntimeError("Sketchfab token encryption is not configured")
    try:
        return Fernet(key)
    except (ValueError, TypeError):
        raise RuntimeError("SKETCHFAB_TOKEN_ENCRYPTION_KEY is invalid") from None


def _asset_storage_root() -> Path:
    configured = os.getenv("KNOWME_AGENT_ASSET_STORAGE_DIR", "").strip()
    root = Path(configured).expanduser() if configured else Path(current_app.instance_path) / "agent-assets"
    root.mkdir(parents=True, exist_ok=True)
    resolved = root.resolve()
    static_root = (Path(current_app.root_path) / "static").resolve()
    if resolved == static_root or static_root in resolved.parents:
        raise RuntimeError("Private 3D asset storage must not be inside the public static folder")
    try:
        resolved.chmod(0o700)
    except OSError:
        pass
    return resolved


def _asset_preview_signer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.secret_key, salt="knowme-sketchfab-preview-v1")


def _project_identity_grant(identity_id: str, project_id: int) -> bool:
    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity_id,
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        return grant is not None


def _decrypt_sketchfab_token(ciphertext: str) -> str:
    try:
        return _sketchfab_fernet().decrypt(ciphertext.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeError, ValueError):
        raise RuntimeError("Stored Sketchfab authorization cannot be decrypted; reconnect Sketchfab") from None


def _refresh_sketchfab_access_token(project_id: int, identity_id: str) -> str:
    with SessionLocal() as db:
        row = db.scalar(select(AgentSketchfabConnection).where(
            AgentSketchfabConnection.project_request_id == project_id,
            AgentSketchfabConnection.identity_id == identity_id,
        ))
        if row is None:
            raise RuntimeError("Connect your Sketchfab account before importing models")
        fernet = _sketchfab_fernet()
        expires_at = row.expires_at
        if expires_at is None or as_utc(expires_at) > datetime.now(timezone.utc) + timedelta(minutes=5):
            return _decrypt_sketchfab_token(row.access_token_ciphertext)
        refresh_token = _decrypt_sketchfab_token(row.refresh_token_ciphertext) if row.refresh_token_ciphertext else ""
        if not refresh_token:
            raise RuntimeError("Your Sketchfab session expired. Reconnect your Sketchfab account")
        client_id = os.getenv("SKETCHFAB_CLIENT_ID", "").strip()
        client_secret = os.getenv("SKETCHFAB_CLIENT_SECRET", "").strip()
        if not client_id or not client_secret:
            raise RuntimeError("Sketchfab OAuth is not configured")
        refreshed = _sketchfab_json(
            "https://sketchfab.com/oauth2/token/", method="POST",
            form={"grant_type": "refresh_token", "client_id": client_id,
                  "client_secret": client_secret, "refresh_token": refresh_token},
            allowed_hosts={"sketchfab.com"},
        )
        access_token = str(refreshed.get("access_token") or "")
        next_refresh = str(refreshed.get("refresh_token") or refresh_token)
        if not access_token:
            raise RuntimeError("Sketchfab did not return a renewed access token")
        row.access_token_ciphertext = fernet.encrypt(access_token.encode("utf-8")).decode("ascii")
        row.refresh_token_ciphertext = fernet.encrypt(next_refresh.encode("utf-8")).decode("ascii")
        expires_in = max(60, min(int(refreshed.get("expires_in", 30 * 24 * 3600)), 90 * 24 * 3600))
        row.expires_at = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
        db.commit()
        return access_token


def _safe_extract_sketchfab_archive(archive_bytes: bytes, target_dir: Path) -> tuple[str, int]:
    if len(archive_bytes) > SKETCHFAB_MAX_ARCHIVE_BYTES:
        raise ValueError("The Sketchfab model archive is too large")
    target_dir.mkdir(parents=True, exist_ok=True)
    extracted: dict[str, Path] = {}
    total_bytes = 0
    try:
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            infos = [item for item in archive.infolist() if not item.is_dir()]
            if not infos or len(infos) > SKETCHFAB_MAX_FILES:
                raise ValueError("The Sketchfab archive contains an invalid number of files")
            for info in infos:
                path = PurePosixPath(info.filename)
                mode = (info.external_attr >> 16) & 0xFFFF
                if (path.is_absolute() or not path.parts or any(part in {"", ".", ".."} for part in path.parts)
                        or "\\" in info.filename or stat.S_ISLNK(mode)):
                    raise ValueError("The Sketchfab archive contains an unsafe file path")
                suffix = Path(path.name).suffix.lower()
                if suffix not in SKETCHFAB_FILE_EXTENSIONS:
                    continue
                if info.file_size < 0 or info.file_size > 25 * 1024 * 1024:
                    raise ValueError("A Sketchfab model resource exceeds the per-file size limit")
                total_bytes += info.file_size
                if total_bytes > SKETCHFAB_MAX_EXTRACTED_BYTES:
                    raise ValueError("The extracted Sketchfab model exceeds the size limit")
                relative = PurePosixPath(*path.parts).as_posix()
                if relative in extracted:
                    raise ValueError("The Sketchfab archive contains duplicate file paths")
                destination = (target_dir / Path(*path.parts)).resolve()
                if target_dir.resolve() not in destination.parents:
                    raise ValueError("The Sketchfab archive contains a path traversal")
                destination.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(info) as stream:
                    data = stream.read(25 * 1024 * 1024 + 1)
                if len(data) != info.file_size or len(data) > 25 * 1024 * 1024:
                    raise ValueError("The Sketchfab archive contains an invalid file size")
                destination.write_bytes(data)
                try:
                    destination.chmod(0o600)
                except OSError:
                    pass
                extracted[relative] = destination
    except (zipfile.BadZipFile, OSError, RuntimeError) as exc:
        if isinstance(exc, ValueError):
            raise
        raise ValueError("Sketchfab returned an invalid model archive") from None

    entries = sorted((name for name in extracted if name.lower().endswith(".glb")))
    if not entries:
        entries = sorted((name for name in extracted if name.lower().endswith(".gltf")))
    if not entries:
        raise ValueError("The Sketchfab archive has no supported GLB/glTF model")
    entry = entries[0]

    def validate_gltf_document(document: dict, base_path: PurePosixPath) -> None:
        for group in (document.get("buffers", []), document.get("images", [])):
            if isinstance(group, list):
                for record in group:
                    if isinstance(record, dict) and isinstance(record.get("uri"), str):
                        uri = record["uri"]
                        if uri.startswith("data:"):
                            if not uri.startswith("data:image/") and group is document.get("images"):
                                raise ValueError("The Sketchfab model contains an unsupported embedded resource")
                            continue
                        parsed_uri = urllib.parse.urlsplit(uri)
                        if parsed_uri.scheme or parsed_uri.netloc or "\\" in uri or PurePosixPath(uri).is_absolute():
                            raise ValueError("External resources are not permitted in imported Sketchfab models")
                        combined = (base_path.parent / PurePosixPath(uri))
                        normalized = PurePosixPath(*[part for part in combined.parts if part not in {"", "."}])
                        if any(part == ".." for part in combined.parts) or normalized.as_posix() not in extracted:
                            raise ValueError("The Sketchfab model references a missing or unsafe resource")
        if not isinstance(document.get("asset"), dict):
            raise ValueError("The Sketchfab glTF asset metadata is invalid")
        extensions_used = document.get("extensionsUsed", [])
        extensions_required = document.get("extensionsRequired", [])
        if not isinstance(extensions_used, list) or not isinstance(extensions_required, list):
            raise ValueError("The Sketchfab glTF extension metadata is invalid")
        unsupported = {"KHR_draco_mesh_compression", "KHR_texture_basisu", "EXT_meshopt_compression"}
        if unsupported.intersection(str(item) for item in extensions_used + extensions_required):
            raise ValueError("This model uses a compressed glTF feature that KNOWME's current Three.js runtime does not support yet. Choose a standard GLB/glTF download instead.")

    entry_path = extracted[entry]
    if entry.lower().endswith(".gltf"):
        try:
            document = json.loads(entry_path.read_text(encoding="utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("The Sketchfab glTF file is invalid") from None
        if not isinstance(document, dict):
            raise ValueError("The Sketchfab glTF file is invalid")
        validate_gltf_document(document, PurePosixPath(entry))
    else:
        blob = entry_path.read_bytes()
        if len(blob) < 20 or blob[:4] != b"glTF":
            raise ValueError("The downloaded GLB file has an invalid signature")
        json_length = int.from_bytes(blob[12:16], "little")
        if blob[16:20] != b"JSON" or json_length > 2 * 1024 * 1024 or 20 + json_length > len(blob):
            raise ValueError("The GLB JSON chunk is invalid")
        try:
            document = json.loads(blob[20:20 + json_length].decode("utf-8").rstrip(" \x00"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("The GLB JSON metadata is invalid") from None
        if not isinstance(document, dict):
            raise ValueError("The GLB JSON metadata is invalid")
        validate_gltf_document(document, PurePosixPath(entry))
    return entry, total_bytes


def _sketchfab_import(project_id: int, identity_id: str, uid: str) -> dict:
    if not re.fullmatch(r"[a-f0-9]{32}", uid):
        raise ValueError("Invalid Sketchfab model UID")
    token = _refresh_sketchfab_access_token(project_id, identity_id)
    model = _sketchfab_json(f"{SKETCHFAB_API}/models/{uid}")
    summary = _sketchfab_model_summary(model)
    if not summary["downloadable"]:
        raise ValueError("This Sketchfab model cannot be downloaded through the Download API")
    # Refresh actual license metadata on the server; browser form fields are never trusted.
    download = _sketchfab_json(f"{SKETCHFAB_API}/models/{uid}/download", bearer=token)
    gltf = download.get("gltf") if isinstance(download.get("gltf"), dict) else None
    if not gltf or not isinstance(gltf.get("url"), str):
        raise ValueError("Sketchfab did not provide a downloadable glTF archive for this model")
    archive_url = gltf["url"]
    archive_bytes = _sketchfab_request(
        archive_url, headers={"Accept": "application/zip", "User-Agent": "KNOWME-Studio/1.0"},
        max_bytes=SKETCHFAB_MAX_ARCHIVE_BYTES,
        allowed_hosts={"sketchfab-prod-media.s3.amazonaws.com"},
    )
    asset_id = f"sketchfab-{uid}"
    root = _asset_storage_root()
    project_root = (root / f"project-{project_id}").resolve()
    relative_dir = f"project-{project_id}/{asset_id}"
    target_dir = (root / relative_dir).resolve()
    if root not in project_root.parents or root not in target_dir.parents:
        raise ValueError("Invalid private Sketchfab storage path")
    project_root.mkdir(parents=True, exist_ok=True)
    staging_dir = (project_root / f".staging-{uid}-{secrets.token_hex(8)}").resolve()
    backup_dir = (project_root / f".backup-{uid}-{secrets.token_hex(8)}").resolve()
    if project_root not in staging_dir.parents or project_root not in backup_dir.parents:
        raise ValueError("Invalid temporary Sketchfab storage path")
    moved_old = False
    installed_new = False
    try:
        entry, imported_bytes = _safe_extract_sketchfab_archive(archive_bytes, staging_dir)
        existing_project_bytes = 0
        for stored_path in project_root.rglob("*"):
            if not stored_path.is_file() or staging_dir in stored_path.parents:
                continue
            if target_dir == stored_path or target_dir in stored_path.parents:
                continue
            existing_project_bytes += stored_path.stat().st_size
        if existing_project_bytes + imported_bytes > SKETCHFAB_PROJECT_STORAGE_BYTES:
            raise ValueError("This project has reached the 80 MiB imported 3D asset storage limit")

        with SessionLocal() as db:
            existing = db.scalar(select(AgentSketchfabAsset).where(
                AgentSketchfabAsset.project_request_id == project_id,
                AgentSketchfabAsset.model_uid == uid,
            ))
            if target_dir.exists():
                target_dir.rename(backup_dir)
                moved_old = True
            staging_dir.rename(target_dir)
            installed_new = True
            if existing is None:
                existing = AgentSketchfabAsset(
                    id=asset_id,
                    project_request_id=project_id,
                    model_uid=uid,
                    title=summary["title"],
                    author_name=summary["author"],
                    license_name=summary["license"],
                    license_url=summary["license_url"],
                    source_url=summary["source_url"],
                    thumbnail_url=summary["thumbnail_url"],
                    storage_relpath=relative_dir,
                    entry_file=entry,
                    imported_by_identity_id=identity_id,
                )
                db.add(existing)
            else:
                existing.title = summary["title"]
                existing.author_name = summary["author"]
                existing.license_name = summary["license"]
                existing.license_url = summary["license_url"]
                existing.source_url = summary["source_url"]
                existing.thumbnail_url = summary["thumbnail_url"]
                existing.storage_relpath = relative_dir
                existing.entry_file = entry
            db.commit()
        if moved_old:
            shutil.rmtree(backup_dir, ignore_errors=True)
    except Exception:
        shutil.rmtree(staging_dir, ignore_errors=True)
        if target_dir.exists() and installed_new:
            shutil.rmtree(target_dir, ignore_errors=True)
        if moved_old and backup_dir.exists():
            backup_dir.rename(target_dir)
        raise
    return {"asset_id": asset_id, "title": summary["title"], "author": summary["author"],
            "license": summary["license"], "source_url": summary["source_url"], "status": "imported"}


# --------------------------- Production static deployment ---------------------------
# Customers' untrusted generated source is deployed as an isolated user Worker
# in one Cloudflare Workers for Platforms dispatch namespace. This release path
# deliberately supports static HTML/CSS/JS only; it never executes user Python,
# server-side code, or arbitrary backend processes.
CF_API_BASE = "https://api.cloudflare.com/client/v4"
CF_MAX_ASSET_BYTES = 25 * 1024 * 1024
CF_MAX_SITE_BYTES = 95 * 1024 * 1024
CF_MAX_SITE_FILES = 2000


class DeploymentConfigurationError(RuntimeError):
    pass


def _cloudflare_request(path: str, *, method: str = "GET", body: bytes | None = None,
                        content_type: str = "application/json", token: str | None = None,
                        max_bytes: int = 3 * 1024 * 1024) -> dict:
    api_token = token or os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
    if not api_token:
        raise DeploymentConfigurationError("Cloudflare deployment credentials are not configured")
    if not path.startswith("/") or ".." in path.split("/"):
        raise ValueError("Invalid Cloudflare API path")
    req = urllib.request.Request(
        CF_API_BASE + path,
        data=body,
        headers={"Authorization": f"Bearer {api_token}", "Accept": "application/json", "Content-Type": content_type},
        method=method,
    )
    try:
        opener = urllib.request.build_opener(_NoRedirect())
        with opener.open(req, timeout=35) as response:
            final = urllib.parse.urlsplit(response.geturl())
            if final.scheme != "https" or final.hostname != "api.cloudflare.com":
                raise RuntimeError("Cloudflare API returned an unexpected endpoint")
            raw = response.read(max_bytes + 1)
            if len(raw) > max_bytes:
                raise RuntimeError("Cloudflare API response was too large")
            result = json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Do not expose provider response bodies, which may include identifiers.
        raise RuntimeError(f"Cloudflare API returned HTTP {exc.code}") from None
    except (urllib.error.URLError, TimeoutError, OSError, UnicodeDecodeError, json.JSONDecodeError):
        raise RuntimeError("Cloudflare API is temporarily unavailable") from None
    if not isinstance(result, dict) or not result.get("success"):
        raise RuntimeError("Cloudflare rejected the deployment request")
    return result


def _multipart_form(fields: list[tuple[str, str, str | None, bytes]]) -> tuple[bytes, str]:
    boundary = "----KNOWME" + uuid.uuid4().hex
    chunks: list[bytes] = []
    for name, value, filename, content in fields:
        chunks.append(f"--{boundary}\r\n".encode("ascii"))
        disposition = f'Content-Disposition: form-data; name="{name}"'
        if filename:
            safe_filename = re.sub(r"[^A-Za-z0-9_.-]", "_", filename)
            disposition += f'; filename="{safe_filename}"'
        chunks.append((disposition + "\r\n").encode("ascii"))
        if value:
            chunks.append((f"Content-Type: {value}\r\n").encode("ascii"))
        chunks.append(b"\r\n")
        chunks.append(content)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("ascii"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _safe_worker_name(project_id: int, checksum: str = "") -> str:
    # Stable opaque tenant URL: new approved revisions replace the same site.
    secret = str(current_app.secret_key or "").encode("utf-8")
    digest = hmac.new(secret, f"knowme-site:{project_id}".encode("utf-8"), hashlib.sha256).hexdigest()[:28]
    return f"site-{digest}"


def _mime_for_asset(path: str) -> str:
    mime, _ = mimetypes.guess_type(path)
    if path.lower().endswith(".glb"):
        return "model/gltf-binary"
    if path.lower().endswith(".gltf"):
        return "model/gltf+json"
    if path.lower().endswith(".ktx2"):
        return "image/ktx2"
    return mime or "application/octet-stream"


def _build_knowme_3d_runtime(asset_map: dict) -> str:
    # All URLs are same-origin and point only to files included in the deployment.
    safe_json = json.dumps(asset_map, separators=(",", ":")).replace("<", "\\u003c")
    return f'''import * as THREE from "/vendor/three.module.js";
import {{ GLTFLoader }} from "/vendor/GLTFLoader.js";
const assetMap = {safe_json};
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
for (const element of document.querySelectorAll("[data-knowme-3d-asset]")) {{
  const id = String(element.dataset.knowme3dAsset || "").trim();
  const url = assetMap[id];
  if (!url) {{ element.textContent = "3D model is not part of this published project."; continue; }}
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100000);
  const renderer = new THREE.WebGLRenderer({{ antialias: true, alpha: true, powerPreference: "low-power" }});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  element.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xc7dcff, 0x18243c, 2));
  const key = new THREE.DirectionalLight(0xffffff, 2); key.position.set(4, 7, 8); scene.add(key);
  const loader = new GLTFLoader();
  const resize = () => {{ const w = Math.max(1, element.clientWidth); const h = Math.max(180, element.clientHeight || w * .56); camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); }};
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(element); else window.addEventListener("resize", resize, {{ passive: true }});
  resize();
  loader.load(url, (gltf) => {{
    const model = gltf.scene; const bounds = new THREE.Box3().setFromObject(model); const center = bounds.getCenter(new THREE.Vector3()); const size = bounds.getSize(new THREE.Vector3());
    model.position.sub(center); model.scale.setScalar(3.2 / Math.max(size.x, size.y, size.z, .01)); scene.add(model); camera.position.set(0, .28, 5.6); camera.lookAt(0, 0, 0);
    const render = () => {{ renderer.render(scene, camera); if (!reducedMotion && !document.hidden) model.rotation.y += .0018; requestAnimationFrame(render); }}; render();
  }}, undefined, () => {{ element.textContent = "This 3D model could not be loaded."; }});
}}
'''


def _collect_deployment_files(project_id: int, draft: AgentWebsiteDraft) -> dict[str, bytes]:
    validated = validate_website_files({"html": draft.html, "css": draft.css, "js": draft.js})
    if validated is None:
        raise RuntimeError("The saved website draft no longer passes KNOWME validation")
    with SessionLocal() as db:
        project = db.get(ProjectRequest, project_id)
        if project is None:
            raise RuntimeError("The project no longer exists")
        attached_ids = set(db.scalars(select(AgentProjectAsset.asset_id).where(
            AgentProjectAsset.project_request_id == project_id,
        )).all())
        owner_ids = {
            str(item.get("id")) if isinstance(item, dict) else str(item)
            for item in (project.selected_3d_models or [])
            if (isinstance(item, dict) and item.get("id")) or isinstance(item, str)
        }
        permitted_ids = attached_ids | owner_ids
        sketchfab_rows = db.scalars(select(AgentSketchfabAsset).where(
            AgentSketchfabAsset.project_request_id == project_id,
            AgentSketchfabAsset.id.in_(permitted_ids) if permitted_ids else AgentSketchfabAsset.id == "__none__",
        )).all()

    files: dict[str, bytes] = {}
    asset_map: dict[str, str] = {}
    attribution: list[dict] = []
    static_root = Path(current_app.root_path) / "static"
    for item in settings.asset_catalog:
        if item.get("id") not in permitted_ids:
            continue
        source = (static_root / item["file"]).resolve()
        if static_root.resolve() not in source.parents or not source.is_file():
            raise RuntimeError("An approved KNOWME 3D asset is missing")
        relative = f"models/{item['id']}/{source.name}"
        data = source.read_bytes()
        if len(data) > CF_MAX_ASSET_BYTES:
            raise RuntimeError("A selected 3D model exceeds Cloudflare's 25 MiB per-file limit")
        files[relative] = data
        asset_map[item["id"]] = "/" + relative
        if item.get("source_url"):
            source_url = str(item["source_url"])
            source_uid = re.search(r"([a-f0-9]{32})(?:$|[/?#])", source_url, re.I)
            if source_uid and urllib.parse.urlsplit(source_url).hostname in {"sketchfab.com", "www.sketchfab.com"}:
                # Do not publish a Sketchfab asset with a guessed creator name.
                # Fetch its current public attribution and license metadata.
                remote_model = _sketchfab_json(f"{SKETCHFAB_API}/models/{source_uid.group(1).lower()}")
                remote_summary = _sketchfab_model_summary(remote_model)
                if not remote_summary["author"] or remote_summary["author"] == "Sketchfab creator":
                    raise RuntimeError("The original creator of a selected Sketchfab model could not be verified")
                attribution.append({"title": remote_summary["title"], "author": remote_summary["author"],
                                    "license": remote_summary["license"], "license_url": remote_summary["license_url"],
                                    "source": remote_summary["source_url"]})
            else:
                attribution.append({"title": item.get("title", item["id"]),
                                    "author": item.get("author", "KNOWME Studio"),
                                    "license": item.get("license", ""), "source": source_url})

    asset_root = _asset_storage_root()
    for asset in sketchfab_rows:
        base_dir = (asset_root / asset.storage_relpath).resolve()
        if asset_root not in base_dir.parents or not base_dir.is_dir():
            raise RuntimeError("An imported Sketchfab asset is missing; reconnect and import it again")
        entry_rel = PurePosixPath(asset.entry_file)
        if entry_rel.is_absolute() or any(x in {"", ".", ".."} for x in entry_rel.parts):
            raise RuntimeError("An imported Sketchfab asset has an unsafe entry path")
        entry_path = (base_dir / Path(*entry_rel.parts)).resolve()
        if base_dir not in entry_path.parents or not entry_path.is_file():
            raise RuntimeError("An imported Sketchfab model entry file is missing")
        prefix = f"models/{asset.id}"
        for path in base_dir.rglob("*"):
            if not path.is_file():
                continue
            resolved = path.resolve()
            if base_dir not in resolved.parents:
                raise RuntimeError("An imported Sketchfab asset contains an unsafe file path")
            suffix = path.suffix.lower()
            if suffix not in SKETCHFAB_FILE_EXTENSIONS:
                continue
            rel = path.relative_to(base_dir).as_posix()
            target = f"{prefix}/{rel}"
            data = path.read_bytes()
            if len(data) > CF_MAX_ASSET_BYTES:
                raise RuntimeError("A Sketchfab model file exceeds Cloudflare's 25 MiB per-file limit")
            files[target] = data
        asset_map[asset.id] = "/" + f"{prefix}/{entry_rel.as_posix()}"
        attribution.append({"title": asset.title, "author": asset.author_name, "license": asset.license_name,
                            "license_url": asset.license_url, "source": asset.source_url})

    # A selected Sketchfab model must be imported by the owner before publishing.
    for selected_id in permitted_ids:
        if selected_id.startswith("sketchfab-") and selected_id not in asset_map:
            raise RuntimeError("A selected Sketchfab model has not been imported by the project owner yet")

    three_module = Path(current_app.root_path) / "static/js/vendor/three.module.js"
    gltf_loader = Path(current_app.root_path) / "static/js/vendor/GLTFLoader.js"
    buffer_utils = Path(current_app.root_path) / "static/js/utils/BufferGeometryUtils.js"
    if asset_map:
        for path, target in ((three_module, "vendor/three.module.js"), (gltf_loader, "vendor/GLTFLoader.js"), (buffer_utils, "utils/BufferGeometryUtils.js")):
            if not path.is_file():
                raise RuntimeError("KNOWME's local Three.js runtime is incomplete")
            files[target] = path.read_bytes()
        files["knowme-3d.js"] = _build_knowme_3d_runtime(asset_map).encode("utf-8")

    attribution_html = ""
    if attribution:
        items = []
        for item in attribution:
            title = html_escape(str(item.get("title", "3D asset")))
            author = html_escape(str(item.get("author", "Creator")))
            license_text = html_escape(str(item.get("license", "")))
            source_url = str(item.get("source", ""))
            license_url = str(item.get("license_url", ""))
            safe_source = source_url if urllib.parse.urlsplit(source_url).scheme == "https" and urllib.parse.urlsplit(source_url).hostname in {"sketchfab.com", "www.sketchfab.com"} else ""
            safe_license = license_url if urllib.parse.urlsplit(license_url).scheme == "https" and urllib.parse.urlsplit(license_url).hostname == "creativecommons.org" else ""
            title_html = f'<a href="{html_escape(safe_source, quote=True)}" rel="noopener noreferrer">{title}</a>' if safe_source else title
            license_html = f'<a href="{html_escape(safe_license, quote=True)}" rel="noopener noreferrer">{license_text}</a>' if safe_license else license_text
            items.append(f"<li>{title_html} — {author} — {license_html} — Source: Sketchfab</li>")
        attribution_html = '<footer class="knowme-asset-credits"><h2>3D model credits</h2><ul>' + "".join(items) + "</ul></footer>"

    title = html_escape(str(project.website_type or "KNOWME Website")[:120])
    html_doc = (
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        f"<title>{title}</title><link rel=\"stylesheet\" href=\"/style.css\"></head><body>"
        + validated["html"] + attribution_html
        + '<script src="/site.js" defer></script>'
        + ('<script type="module" src="/knowme-3d.js"></script>' if asset_map else "")
        + "</body></html>"
    )
    css = validated["css"] + "\n[data-knowme-3d-asset]{position:relative;display:block;min-height:240px;aspect-ratio:16/9;overflow:hidden;border-radius:16px;background:radial-gradient(ellipse at 50% 35%,#263858,#080d17 72%)}[data-knowme-3d-asset] canvas{display:block;width:100%;height:100%}.knowme-asset-credits{padding:24px;font:13px/1.6 system-ui,sans-serif;color:#566}.knowme-asset-credits a{color:inherit}\n"
    files["index.html"] = html_doc.encode("utf-8")
    files["style.css"] = css.encode("utf-8")
    files["site.js"] = validated["js"].encode("utf-8")

    if len(files) > CF_MAX_SITE_FILES:
        raise RuntimeError("This website contains more files than the hosting limit permits")
    total = 0
    for name, data in files.items():
        if not re.fullmatch(r"[A-Za-z0-9_./-]{1,240}", name) or name.startswith("/") or ".." in name.split("/"):
            raise RuntimeError("The website bundle contains an unsafe file path")
        if len(data) > CF_MAX_ASSET_BYTES:
            raise RuntimeError(f"Website asset '{name}' exceeds the 25 MiB per-file hosting limit")
        total += len(data)
    if total > CF_MAX_SITE_BYTES:
        raise RuntimeError("The complete website exceeds KNOWME's configured 95 MiB deployment limit")
    return files


def _deploy_cloudflare_worker(project_id: int, draft: AgentWebsiteDraft) -> tuple[str, str]:
    account_id = os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    namespace = os.getenv("CLOUDFLARE_DISPATCH_NAMESPACE", "").strip()
    dispatch_base = os.getenv("CLOUDFLARE_DISPATCH_BASE_URL", "").strip().rstrip("/")
    if not account_id or not namespace or not dispatch_base:
        raise DeploymentConfigurationError("Configure Cloudflare account, Workers for Platforms namespace and dispatch URL")
    parsed_dispatch = urllib.parse.urlsplit(dispatch_base)
    dispatch_hostname = (parsed_dispatch.hostname or "").lower().rstrip(".")
    hostname_labels = dispatch_hostname.split(".") if dispatch_hostname else []
    valid_dns_name = (
        len(hostname_labels) >= 2
        and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in hostname_labels)
    )
    if (parsed_dispatch.scheme != "https" or not valid_dns_name
            or parsed_dispatch.username or parsed_dispatch.password
            or parsed_dispatch.port is not None or parsed_dispatch.query or parsed_dispatch.fragment):
        raise DeploymentConfigurationError("CLOUDFLARE_DISPATCH_BASE_URL must be a DNS hostname on HTTPS without a port or path")
    if (not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", namespace)
            or not re.fullmatch(r"[a-fA-F0-9]{32}", account_id)
            or parsed_dispatch.path not in {"", "/"}):
        raise DeploymentConfigurationError("Cloudflare account, namespace or dispatch base URL configuration is invalid")
    account_id = account_id.lower()
    worker_name = _safe_worker_name(project_id, draft.checksum)
    files = _collect_deployment_files(project_id, draft)
    base_path = f"/accounts/{account_id}/workers/dispatch/namespaces/{urllib.parse.quote(namespace, safe='')}/scripts/{worker_name}"

    manifest = {}
    by_hash: dict[str, tuple[str, bytes]] = {}
    for path, content in files.items():
        extension = path.rsplit(".", 1)[-1].lower() if "." in path else ""
        # Cloudflare stores dispatch-namespace assets by hash across user Workers.
        # Salt each asset with this project Worker name to prevent cross-tenant
        # deduplication from making one customer's asset identity visible to another.
        digest = hashlib.sha256(
            worker_name.encode("ascii") + b"\0" + content + b"\0" + extension.encode("ascii")
        ).hexdigest()[:32]
        manifest["/" + path] = {"hash": digest, "size": len(content)}
        by_hash[digest] = (path, content)

    created = _cloudflare_request(base_path + "/assets-upload-session", method="POST", body=json.dumps({"manifest": manifest}).encode("utf-8"))
    upload_info = created.get("result") or {}
    upload_jwt = str(upload_info.get("jwt") or "")
    buckets = upload_info.get("buckets") if isinstance(upload_info.get("buckets"), list) else []
    if not upload_jwt:
        raise RuntimeError("Cloudflare did not create an asset upload session")
    # The session JWT is only an upload token when Cloudflare requests buckets.
    # The final bucket upload must return a distinct completion JWT; if there
    # are no buckets, Cloudflare's session JWT is already the completion token.
    completion_jwt = upload_jwt if not buckets else ""
    for bucket in buckets:
        if not isinstance(bucket, list):
            raise RuntimeError("Cloudflare returned an invalid upload manifest")
        upload_parts = []
        for digest in bucket:
            if digest not in by_hash:
                raise RuntimeError("Cloudflare requested an unknown website asset")
            _, asset_bytes = by_hash[digest]
            # Cloudflare's static asset endpoint expects one multipart field per
            # manifest hash; each value is base64 when base64=true is specified.
            upload_parts.append((digest, "text/plain; charset=utf-8", None, base64.b64encode(asset_bytes)))
        if not upload_parts:
            continue
        multipart, multipart_type = _multipart_form(upload_parts)
        uploaded = _cloudflare_request(
            f"/accounts/{account_id}/workers/assets/upload?base64=true", method="POST",
            body=multipart, content_type=multipart_type, token=upload_jwt, max_bytes=2 * 1024 * 1024,
        )
        upload_result = uploaded.get("result") or {}
        candidate_jwt = str(upload_result.get("jwt") or uploaded.get("jwt") or "")
        if candidate_jwt:
            completion_jwt = candidate_jwt
    if not completion_jwt:
        raise RuntimeError("Cloudflare did not return the final static-asset completion token")

    worker_script = '''export default { async fetch(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "public, max-age=300");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
} };'''
    metadata = {
        "main_module": "worker.mjs",
        "compatibility_date": datetime.now(timezone.utc).date().isoformat(),
        "assets": {"jwt": completion_jwt, "config": {"html_handling": "auto-trailing-slash", "not_found_handling": "single-page-application"}},
    }
    multipart, multipart_type = _multipart_form([
        ("metadata", "application/json", None, json.dumps(metadata, separators=(",", ":")).encode("utf-8")),
        ("worker.mjs", "application/javascript+module", "worker.mjs", worker_script.encode("utf-8")),
    ])
    _cloudflare_request(base_path, method="PUT", body=multipart, content_type=multipart_type, max_bytes=4 * 1024 * 1024)
    # User Worker assets are served at the origin root. Route each customer
    # through a dedicated subdomain so absolute URLs such as /style.css and
    # /models/... continue to resolve without a path-prefix rewrite.
    public_url = f"https://{worker_name}.{dispatch_hostname}/"
    return worker_name, public_url


def _deploy_approved_draft(project_id: int, approval_id: str, identity_id: str) -> dict:
    with SessionLocal() as db:
        approval = db.get(AgentApproval, approval_id)
        if (approval is None or approval.project_request_id != project_id
                or approval.status not in {"approved_pending_deployment", "approved_waiting_configuration", "deployment_failed"}
                or as_utc(approval.expires_at) <= utcnow()):
            raise RuntimeError("The publication approval is not approved or has expired")
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity_id,
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            raise PermissionError("Project ownership is no longer active")
        if not approval.draft_id:
            raise RuntimeError("The approved draft is missing")
        draft = db.get(AgentWebsiteDraft, approval.draft_id)
        if draft is None or draft.project_request_id != project_id:
            raise RuntimeError("The approved website draft no longer exists")
        deployment = db.scalar(select(AgentDeployment).where(
            AgentDeployment.project_request_id == project_id,
            AgentDeployment.draft_id == draft.id,
        ))
        if deployment is None:
            deployment = AgentDeployment(
                project_request_id=project_id, draft_id=draft.id,
                deployment_name=_safe_worker_name(project_id, draft.checksum),
                revision=draft.revision, checksum=draft.checksum, status="queued",
            )
            db.add(deployment)
            db.flush()
        deployment.status = "deploying"
        deployment.error_code = ""
        approval.status = "deploying"
        draft_payload = {
            "id": draft.id, "html": draft.html, "css": draft.css, "js": draft.js,
            "checksum": draft.checksum, "revision": draft.revision,
        }
        deployment_id = deployment.id
        checksum = draft.checksum
        db.commit()

    try:
        from types import SimpleNamespace
        worker_name, public_url = _deploy_cloudflare_worker(project_id, SimpleNamespace(**draft_payload))
    except DeploymentConfigurationError as exc:
        with SessionLocal() as db:
            deployment = db.get(AgentDeployment, deployment_id)
            approval = db.get(AgentApproval, approval_id)
            if deployment:
                deployment.status = "waiting_configuration"
                deployment.error_code = "CLOUDFLARE_CONFIGURATION_MISSING"
            if approval:
                approval.status = "approved_waiting_configuration"
                approval.decision_note = str(exc)[:500]
            db.commit()
        return {"status": "waiting_configuration", "message": str(exc)}
    except Exception as exc:
        current_app.logger.warning("KNOWME static deployment failed: %s", type(exc).__name__)
        with SessionLocal() as db:
            deployment = db.get(AgentDeployment, deployment_id)
            approval = db.get(AgentApproval, approval_id)
            if deployment:
                deployment.status = "deployment_failed"
                deployment.error_code = "CLOUDFLARE_DEPLOYMENT_FAILED"
            if approval:
                approval.status = "deployment_failed"
                approval.decision_note = "Deployment failed. The owner may retry after checking the hosting configuration."
            db.commit()
        return {"status": "deployment_failed", "message": "Deployment failed. Check the Cloudflare configuration and retry."}

    with SessionLocal() as db:
        deployment = db.get(AgentDeployment, deployment_id)
        approval = db.get(AgentApproval, approval_id)
        if deployment:
            deployment.deployment_name = worker_name
            deployment.public_url = public_url
            deployment.status = "published"
            deployment.deployed_at = utcnow()
        if approval:
            approval.status = "published"
            approval.decision_note = f"Published revision {deployment.revision if deployment else ''}: {public_url}"[:500]
        db.commit()
    return {"status": "published", "public_url": public_url, "deployment_id": deployment_id, "checksum": checksum}


VERIFY_TEMPLATE = """<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='referrer' content='no-referrer'><title data-i18n='aiConnections.verifyProjectTitle'>Verify KNOWME Agent email</title><style>body{font-family:Arial;background:#0b1220;color:#eaf1fb;padding:40px;line-height:1.6}.card{max-width:620px;margin:auto;background:#151f30;padding:28px;border-radius:16px;border:1px solid #30415a}button{padding:12px 18px;background:#367fd0;color:#fff;border:0;border-radius:8px;font-weight:700;cursor:pointer}.language-switcher{position:fixed;top:16px;right:16px;display:flex;gap:6px}.lang-btn{width:auto;margin:0;padding:8px 10px;background:#24364f;color:white;border:0;border-radius:8px}</style></head><body><nav class='language-switcher' aria-label='Language selection' data-i18n-aria-label='aiConnections.languageSelection'><button type='button' class='lang-btn' data-lang='en'>EN</button><button type='button' class='lang-btn' data-lang='ru'>RU</button><button type='button' class='lang-btn' data-lang='hy'>HY</button></nav><main class='card'><h1 data-i18n='aiConnections.verifyProjectTitle'>Confirm your Agent email</h1><p data-i18n='aiConnections.verifyProjectLead' data-i18n-params='{"id": {{ project_id }}}'>Confirm the email address you chose for your KNOWME Agent account linked to project #{{ project_id }}. This does not change the project's contact email. The confirmation step prevents email security scanners from consuming the one-time link automatically.</p><form method='post'><input type='hidden' name='csrf_token' value='{{ csrf_token() }}'><button type='submit' data-i18n='aiConnections.verifyProjectButton'>Verify Agent email and connect project</button></form></main><script src='{{ url_for("static", filename="script.js") }}?v=20261210-agent-email-decoupled-2'></script></body></html>"""

LOGIN_VERIFY_TEMPLATE = """<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='referrer' content='no-referrer'><title>Confirm KNOWME Sign-in</title><style>body{font-family:Arial;background:#0b1220;color:#eaf1fb;padding:40px;line-height:1.6}.card{max-width:620px;margin:auto;background:#151f30;padding:28px;border-radius:16px;border:1px solid #30415a}button{padding:12px 18px;background:#367fd0;color:#fff;border:0;border-radius:8px;font-weight:700;cursor:pointer}</style></head><body><main class='card'><h1>Confirm sign-in</h1><p>Click below to finish signing in to KNOWME Studio. This step prevents link scanners from consuming your one-time sign-in link.</p><form method='post'><input type='hidden' name='csrf_token' value='{{ csrf_token() }}'><button type='submit'>Continue to KNOWME</button></form></main></body></html>"""


def _require_identity():
    identity_id = session.get("agent_identity_id")
    if not isinstance(identity_id, str):
        return None
    with SessionLocal() as db:
        identity = db.get(AgentIdentity, identity_id)
        if identity is None or identity.disabled_at is not None:
            return None
        return {"id": identity.id, "email": identity.email}


def _agent_provider_key(client_name: str, client_id: str = "", client_id_url: str = "") -> str:
    # OAuth client_name is supplied by the remote client and is not proof of
    # provider identity. Only classify clients whose persisted CIMD URL is
    # hosted on an exact provider domain; ordinary registrations stay generic.
    if not isinstance(client_id_url, str) or not client_id_url.startswith("https://"):
        return "other"
    try:
        hostname = (urllib.parse.urlsplit(client_id_url).hostname or "").lower().rstrip(".")
    except ValueError:
        return "other"
    if hostname == "codex.openai.com" or hostname.endswith(".codex.openai.com"):
        return "codex"
    if hostname == "chatgpt.com" or hostname.endswith(".chatgpt.com") or hostname == "openai.com" or hostname.endswith(".openai.com"):
        return "chatgpt"
    if hostname == "claude.ai" or hostname.endswith(".claude.ai") or hostname == "anthropic.com" or hostname.endswith(".anthropic.com"):
        return "claude"
    if hostname == "cursor.com" or hostname.endswith(".cursor.com"):
        return "cursor"
    return "other"


def _canonical_agent_model_id(model_id: str) -> str:
    aliases = current_app.config.get("KNOWME_AGENT_MODEL_ALIASES", {})
    value = str(model_id or "").strip()
    return aliases.get(value, value) if isinstance(aliases, dict) else value


def _profile_payload(row: InternalAgentProfile) -> dict:
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "role": row.role,
        "instructions": row.instructions,
        "model_id": _canonical_agent_model_id(row.model_id),
        "default_language": row.default_language,
        "temperature": row.temperature,
        "max_output_tokens": row.max_output_tokens,
        "tool_permissions": list(row.tool_permissions or []),
        "execution_policy": dict(row.execution_policy or {}),
        "context_policy": dict(row.context_policy or {}),
        "project_ids": list(row.project_ids or []),
        "is_active": bool(row.is_active),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _owned_project_ids(identity_id: str) -> set[int]:
    with SessionLocal() as db:
        return {
            int(value) for value in db.scalars(select(AgentProjectGrant.project_request_id).where(
                AgentProjectGrant.identity_id == identity_id,
                AgentProjectGrant.revoked_at.is_(None),
            )).all()
        }


def _boolean_input(value, default=False) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    return str(value).strip().lower() in {"1", "true", "yes", "on", "enabled"}


def _parse_internal_profile_input(data: dict, identity_id: str) -> dict:
    if not isinstance(data, dict):
        raise ValueError("An agent configuration object is required")
    name = str(data.get("name", "")).strip()
    description = str(data.get("description", "")).strip()
    instructions = str(data.get("instructions", "")).strip()
    memory_text = str(data.get("memory_text", "")).strip()
    memory_enabled = _boolean_input(data.get("memory_enabled"), False)
    previous_tasks = _boolean_input(data.get("previous_tasks"), False)
    if _boolean_input(data.get("memory_reset"), False):
        memory_text = ""
        memory_enabled = False
    model_id = _canonical_agent_model_id(data.get("model_id", ""))
    language = str(data.get("default_language", "en")).strip().lower()
    role_fallback = {
        "en": "Website development assistant",
        "hy": "Կայքերի մշակման օգնական",
        "ru": "Помощник по разработке сайтов",
    }
    role = str(data.get("role", "")).strip() or role_fallback.get(language, role_fallback["en"])
    try:
        temperature = float(data.get("temperature", 0.2))
        max_output_tokens = int(data.get("max_output_tokens", 4096))
    except (TypeError, ValueError):
        raise ValueError("Temperature and output-token limit must be numeric") from None
    models = current_app.config.get("KNOWME_AGENT_MODELS", [])
    allowed_models = {item.get("id") for item in models if isinstance(item, dict)}
    if not 2 <= len(name) <= 80:
        raise ValueError("Agent names must contain 2 to 80 characters")
    if len(description) > 500 or len(role) > 80 or len(instructions) > 8000 or len(memory_text) > 4000:
        raise ValueError("Description, role or instructions exceed the allowed size")
    if language not in {"en", "hy", "ru"}:
        raise ValueError("Choose English, Armenian or Russian for the default language")
    if model_id not in allowed_models:
        raise ValueError("Choose a model from the existing KNOWME OpenRouter list")
    if not 0 <= temperature <= 1 or not 256 <= max_output_tokens <= 8192:
        raise ValueError("Temperature must be 0–1 and output tokens 256–8192")

    raw_tools = data.get("tool_permissions", [])
    if not isinstance(raw_tools, list) or any(not isinstance(item, str) for item in raw_tools):
        raise ValueError("Tool permissions must be a list")
    if not set(raw_tools).issubset(AGENT_TOOL_REGISTRY):
        raise ValueError("One or more selected tools are unavailable")
    tool_permissions = list(dict.fromkeys(raw_tools))

    raw_projects = data.get("project_ids", [])
    if not isinstance(raw_projects, list):
        raw_projects = [raw_projects] if raw_projects else []
    try:
        project_ids = sorted({int(value) for value in raw_projects if str(value).strip()})
    except (TypeError, ValueError):
        raise ValueError("Choose valid KNOWME projects") from None
    if not set(project_ids).issubset(_owned_project_ids(identity_id)):
        raise ValueError("Agent project access must be limited to your verified projects")
    if project_ids:
        with SessionLocal() as db:
            project_grants = db.scalars(select(AgentProjectGrant).where(
                AgentProjectGrant.identity_id == identity_id,
                AgentProjectGrant.project_request_id.in_(project_ids),
                AgentProjectGrant.revoked_at.is_(None),
            )).all()
            scopes_by_project = {grant.project_request_id: set(grant.allowed_scopes or []) for grant in project_grants}
        for tool_name in tool_permissions:
            required_scope = AGENT_TOOL_REGISTRY[tool_name]["scope"]
            if any(required_scope not in scopes_by_project.get(project_id, set()) for project_id in project_ids):
                raise ValueError(f"Your verified project grant does not include the permission for {tool_name}")

    policy = data.get("execution_policy", {})
    if not isinstance(policy, dict):
        policy = {}
    try:
        max_calls = int(policy.get("max_tool_calls", 6))
        max_duration = int(policy.get("max_execution_seconds", 90))
        max_concurrent_tasks = int(policy.get("max_concurrent_tasks", 1))
        daily_tokens = int(policy.get("daily_token_limit", 20000))
    except (TypeError, ValueError):
        raise ValueError("Execution limits must be whole numbers") from None
    if (not 1 <= max_calls <= 8 or not 10 <= max_duration <= 120
            or not 1 <= max_concurrent_tasks <= 4 or not 1000 <= daily_tokens <= 100000):
        raise ValueError("Execution limits are outside the allowed range")
    execution_policy = {
        "auto_read_only": True,
        "approval_required_for_writes": _boolean_input(policy.get("approval_required_for_writes"), True),
        # Publishing is always held for explicit owner approval, regardless of UI settings.
        "approval_required_before_publish": True,
        "max_tool_calls": max_calls,
        "max_execution_seconds": max_duration,
        "concurrent_limit": max_concurrent_tasks,
        "daily_token_limit": daily_tokens,
    }
    context_policy = {
        "project_context": _boolean_input(data.get("project_context"), True),
        "conversation_context": _boolean_input(data.get("conversation_context"), True),
        "previous_tasks": previous_tasks,
        "memory_enabled": memory_enabled,
        "memory_text": memory_text,
    }
    return {
        "name": name,
        "description": description,
        "role": role or "Website development assistant",
        "instructions": instructions,
        "model_id": model_id,
        "default_language": language,
        "temperature": temperature,
        "max_output_tokens": max_output_tokens,
        "tool_permissions": tool_permissions,
        "execution_policy": execution_policy,
        "context_policy": context_policy,
        "project_ids": project_ids,
        "is_active": _boolean_input(data.get("is_active"), True),
    }


@bp.get("/integrations/api/agents")
def internal_agents_list():
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    requested_project = request.args.get("project_id", "")
    allowed_projects = _owned_project_ids(identity["id"])
    with SessionLocal() as db:
        rows = db.scalars(select(InternalAgentProfile).where(
            InternalAgentProfile.owner_identity_id == identity["id"],
        ).order_by(InternalAgentProfile.created_at.asc())).all()
        if requested_project:
            try:
                project_id = int(requested_project)
            except ValueError:
                return jsonify({"error": "Invalid project selection."}), 400
            if project_id not in allowed_projects:
                return jsonify({"error": "This project is not connected to your account."}), 403
            rows = [row for row in rows if project_id in set(row.project_ids or []) and row.is_active]
        return jsonify({
            "agents": [_profile_payload(row) for row in rows],
            "tools": [{
                "name": name, "description": spec["description"], "scope": spec["scope"],
                "write": bool(spec.get("write")),
            } for name, spec in AGENT_TOOL_REGISTRY.items()],
            "project_ids": sorted(allowed_projects),
        })


@bp.post("/integrations/api/agents")
def internal_agents_create():
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    data = request.get_json(silent=True)
    if data is None:
        data = request.form.to_dict(flat=True)
        data["tool_permissions"] = request.form.getlist("tool_permissions")
        data["project_ids"] = request.form.getlist("project_ids")
        data["execution_policy"] = {
            "approval_required_for_writes": request.form.get("approval_required_for_writes") != "false",
            "max_tool_calls": request.form.get("max_tool_calls", 6),
            "max_execution_seconds": request.form.get("max_execution_seconds", 90),
            "max_concurrent_tasks": request.form.get("max_concurrent_tasks", 1),
            "daily_token_limit": request.form.get("daily_token_limit", 20000),
        }
    try:
        values = _parse_internal_profile_input(data, identity["id"])
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    with SessionLocal() as db:
        duplicate = db.scalar(select(InternalAgentProfile.id).where(
            InternalAgentProfile.owner_identity_id == identity["id"],
            InternalAgentProfile.name == values["name"],
        ))
        if duplicate:
            return jsonify({"error": "You already have an agent with this name."}), 409
        row = InternalAgentProfile(owner_identity_id=identity["id"], **values)
        db.add(row)
        db.flush()
        db.add(AgentToolAudit(
            identity_id=identity["id"], project_request_id=None, client_id="internal:profile",
            tool_name="create_internal_agent_profile", status="success", details={"agent_id": row.id},
        ))
        db.commit()
        result = _profile_payload(row)
    if request.is_json:
        return jsonify({"agent": result}), 201
    flash({"key": "aiConnections.agentCreated", "fallback": "Internal agent created."}, "success")
    return redirect(url_for("integrations.integrations_home") + "#agent-manager")


@bp.post("/integrations/api/agents/<agent_id>")
def internal_agents_update(agent_id: str):
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    with SessionLocal() as db:
        row = db.scalar(select(InternalAgentProfile).where(
            InternalAgentProfile.id == agent_id,
            InternalAgentProfile.owner_identity_id == identity["id"],
        ))
        if row is None:
            return jsonify({"error": "Agent not found."}), 404
        data = request.get_json(silent=True)
        if data is None:
            data = request.form.to_dict(flat=True)
            data["tool_permissions"] = request.form.getlist("tool_permissions")
            data["project_ids"] = request.form.getlist("project_ids")
            data["execution_policy"] = {
                "approval_required_for_writes": request.form.get("approval_required_for_writes") != "false",
                "max_tool_calls": request.form.get("max_tool_calls", 6),
                "max_execution_seconds": request.form.get("max_execution_seconds", 90),
                "max_concurrent_tasks": request.form.get("max_concurrent_tasks", 1),
                "daily_token_limit": request.form.get("daily_token_limit", 20000),
            }
        try:
            values = _parse_internal_profile_input(data, identity["id"])
        except ValueError as error:
            return jsonify({"error": str(error)}), 400
        duplicate = db.scalar(select(InternalAgentProfile.id).where(
            InternalAgentProfile.owner_identity_id == identity["id"],
            InternalAgentProfile.name == values["name"],
            InternalAgentProfile.id != row.id,
        ))
        if duplicate:
            return jsonify({"error": "You already have an agent with this name."}), 409
        _cancel_internal_agent_jobs(
            db, identity_id=identity["id"], client_id=f"internal:{row.id}",
            reason="PROFILE_UPDATED",
        )
        for key, value in values.items():
            setattr(row, key, value)
        db.add(AgentToolAudit(
            identity_id=identity["id"], project_request_id=None, client_id="internal:profile",
            tool_name="update_internal_agent_profile", status="success", details={"agent_id": row.id},
        ))
        db.commit()
        result = _profile_payload(row)
    if request.is_json:
        return jsonify({"agent": result})
    flash({"key": "aiConnections.agentUpdated", "fallback": "Internal agent settings saved."}, "success")
    return redirect(url_for("integrations.integrations_home") + "#agent-manager")


@bp.post("/integrations/api/agents/<agent_id>/delete")
def internal_agents_delete(agent_id: str):
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    with SessionLocal() as db:
        row = db.scalar(select(InternalAgentProfile).where(
            InternalAgentProfile.id == agent_id,
            InternalAgentProfile.owner_identity_id == identity["id"],
        ))
        if row is None:
            return jsonify({"error": "Agent not found."}), 404
        _cancel_internal_agent_jobs(
            db, identity_id=identity["id"], client_id=f"internal:{row.id}",
            reason="PROFILE_DELETED",
        )
        db.add(AgentToolAudit(
            identity_id=identity["id"], project_request_id=None, client_id="internal:profile",
            tool_name="delete_internal_agent_profile", status="success", details={"agent_id": row.id},
        ))
        db.delete(row)
        db.commit()
    if request.is_json:
        return jsonify({"success": True})
    flash({"key": "aiConnections.agentDeleted", "fallback": "Internal agent deleted."}, "success")
    return redirect(url_for("integrations.integrations_home") + "#agent-manager")


@bp.get("/integrations/api/agents/tasks/<task_id>")
def agent_task_status(task_id: str):
    """Return status for one internal task owned by the signed-in identity."""
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    try:
        task_id = str(uuid.UUID(task_id))
    except (ValueError, TypeError, AttributeError):
        return jsonify({"error": "Invalid task ID."}), 400
    with SessionLocal() as db:
        task = db.scalar(select(AgentJob).where(
            AgentJob.id == task_id,
            AgentJob.identity_id == identity["id"],
            AgentJob.job_type == "internal_task",
        ))
        if task is None:
            return jsonify({"error": "Task not found."}), 404
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == task.project_request_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            return jsonify({"error": "Project access has been revoked."}), 403
        result = dict(task.result or {})
        return jsonify({
            "task_id": task.id,
            "status": task.status,
            "stage": result.get("stage", task.status),
            "operations": result.get("operations", []),
            "error_code": task.error_code or None,
            "updated_at": task.updated_at.isoformat() if task.updated_at else None,
        })


@bp.post("/integrations/api/agents/tasks/<task_id>/cancel")
def agent_task_cancel(task_id: str):
    """Cancel one owned internal task and prevent any later tool side effects."""
    identity = _require_identity()
    if identity is None:
        return jsonify({"error": "Sign in with your verified KNOWME Agent account email first."}), 401
    try:
        task_id = str(uuid.UUID(task_id))
    except (ValueError, TypeError, AttributeError):
        return jsonify({"error": "Invalid task ID."}), 400
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    try:
        project_id = int(data.get("project_id"))
    except (TypeError, ValueError):
        project_id = None
    profile_id = data.get("agent_id")
    with SessionLocal() as db:
        task = db.scalar(select(AgentJob).where(
            AgentJob.id == task_id,
            AgentJob.identity_id == identity["id"],
            AgentJob.job_type == "internal_task",
        ).with_for_update())
        if task is None:
            # A fast cancel can arrive before the assistant request creates its
            # task row. Validate the posted agent and project, then record a
            # cancellation tombstone so the request cannot start side effects.
            profile = db.scalar(select(InternalAgentProfile).where(
                InternalAgentProfile.id == profile_id,
                InternalAgentProfile.owner_identity_id == identity["id"],
                InternalAgentProfile.is_active.is_(True),
            ))
            grant = db.scalar(select(AgentProjectGrant.id).where(
                AgentProjectGrant.identity_id == identity["id"],
                AgentProjectGrant.project_request_id == project_id,
                AgentProjectGrant.revoked_at.is_(None),
            )) if project_id else None
            if profile is None or grant is None or project_id not in set(profile.project_ids or []):
                return jsonify({"error": "Task not found or project access is unavailable."}), 404
            task = AgentJob(
                id=task_id,
                project_request_id=project_id,
                identity_id=identity["id"],
                client_id=f"internal:{profile.id}",
                job_type="internal_task",
                status="cancelled",
                error_code="USER_CANCELLED",
                result={"stage": "cancelled", "operations": []},
            )
            db.add(task)
        else:
            expected_client_id = f"internal:{profile_id}" if isinstance(profile_id, str) else task.client_id
            if task.client_id != expected_client_id or (project_id is not None and task.project_request_id != project_id):
                return jsonify({"error": "Task not found."}), 404
            if task.status in {"completed", "failed", "rejected", "expired", "revoked"}:
                return jsonify({"error": "This task has already finished.", "status": task.status, "cancelled": False}), 409
            if task.status in {"running", "waiting_approval", "queued"}:
                state = dict(task.result or {})
                # A tool already in progress may finish its current atomic
                # application-service call. The runtime checks this flag
                # before any next tool call and reports a truthful status.
                if task.status == "running" and state.get("stage") == "executing_tool":
                    state["cancel_requested"] = True
                    state["stage"] = "cancelling"
                else:
                    task.status = "cancelled"
                    task.error_code = "USER_CANCELLED"
                    state["stage"] = "cancelled"
                task.result = state
        # Also close any owner-approval record linked to this task. No model
        # response or approval UI statement can reverse the cancellation.
        for approval_task in db.scalars(select(AgentJob).where(
            AgentJob.identity_id == identity["id"],
            AgentJob.project_request_id == task.project_request_id,
            AgentJob.client_id == task.client_id,
            AgentJob.job_type == "internal_tool_approval",
            AgentJob.status == "waiting_approval",
        )).all():
            approval_state = dict(approval_task.result or {})
            if approval_state.get("task_id") == task_id:
                approval_task.status = "cancelled"
                approval_task.error_code = "USER_CANCELLED"
                approval_task.result = {}
        db.add(AgentToolAudit(
            identity_id=identity["id"], project_request_id=task.project_request_id,
            client_id=task.client_id, tool_name="cancel_internal_agent_task",
            status="cancel_requested" if (task.result or {}).get("cancel_requested") else "cancelled",
            details={"task_id": task_id},
        ))
        db.commit()
        return jsonify({"task_id": task_id, "status": task.status, "cancelled": True,
                        "current_tool_may_finish": bool((task.result or {}).get("cancel_requested"))})


def _internal_principal(required_scope: str | None = None) -> AgentPrincipal | None:
    if not require_internal_secret():
        abort(403)
    raw_token = get_bearer_token()
    if not raw_token:
        abort(401)
    principal = validate_access_token(raw_token, expected_resource=settings.mcp_resource_url)
    if principal is None:
        abort(401)
    if required_scope and not require_scope(principal, required_scope):
        abort(403)
    g.agent_principal = principal
    return principal


def _internal_error(error: Exception):
    if isinstance(error, AgentOperationError):
        return jsonify({"error": str(error)}), 400
    current_app.logger.exception("External-agent internal operation failed")
    return jsonify({"error": "The requested KNOWME operation could not be completed."}), 500


@bp.route("/integrations/verify/<token>", methods=["GET", "POST"])
def verify_project_email(token: str):
    if request.method == "GET":
        # Do not consume one-time links on GET; email-security scanners commonly prefetch them.
        with SessionLocal() as db:
            from .models import ProjectEmailClaim
            claim = db.scalar(select(ProjectEmailClaim).where(ProjectEmailClaim.token_hash == token_digest(token)))
            if claim is None or claim.consumed_at is not None or as_utc(claim.expires_at) <= utcnow():
                return _localized_oauth_message(
                    title_key="aiConnections.verifyProjectTitle", title="Confirm your Agent email",
                    message_key="aiConnections.invalidVerifyLink",
                    message="This verification link is invalid, expired or already used.", status=400,
                )
            project_id = claim.project_request_id
        response = current_app.make_response(render_template_string(VERIFY_TEMPLATE, project_id=project_id))
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    # Remember which browser-session project proof this one-time token consumes.
    from .models import ProjectEmailClaim
    with SessionLocal() as db:
        claim = db.scalar(select(ProjectEmailClaim).where(ProjectEmailClaim.token_hash == token_digest(token)))
        claimed_project_id = claim.project_request_id if claim is not None else None

    try:
        identity = consume_project_claim(token)
    except ClaimError:
        return _localized_oauth_message(
            title_key="aiConnections.verifyProjectTitle", title="Confirm your Agent email",
            message_key="aiConnections.invalidVerifyLink",
            message="This verification link is invalid, expired or already used.", status=400,
        )

    session["agent_identity_id"] = identity.id
    if claimed_project_id is not None:
        remaining = session.get("agent_claimable_project_ids", {})
        if isinstance(remaining, dict):
            remaining.pop(str(claimed_project_id), None)
            if remaining:
                session["agent_claimable_project_ids"] = remaining
            else:
                session.pop("agent_claimable_project_ids", None)
    session.permanent = True

    # When verification was started by an external MCP client's OAuth flow,
    # continue that same authorization instead of forcing the user to restart.
    pending_oauth = session.get("agent_pending_oauth")
    if isinstance(pending_oauth, dict) and pending_oauth.get("client_id"):
        response = redirect(url_for("integrations.oauth_authorize", **pending_oauth))
    else:
        response = redirect(url_for("integrations.integrations_home"))
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@bp.post("/integrations/request-project-claim")
def request_project_claim():
    """Email an Agent verification link to the address entered by the user.

    A different address from ProjectRequest.email is accepted only when this
    signed browser session contains the project proof created immediately after
    that same browser successfully submitted the project. Legacy projects may
    still be claimed with their original contact email.
    """
    raw_id = request.form.get("project_request_id", "")
    email_input = request.form.get("email", "")
    try:
        project_id = int(raw_id)
        email = normalize_email(email_input)
    except (ValueError, TypeError):
        return _localized_oauth_message(
            title_key="aiConnections.verifyProjectTitle", title="Confirm your Agent email",
            message_key="aiConnections.invalidProjectClaim",
            message="Enter a valid project request and Agent email address.", status=400,
        )

    session_owns_project = project_id in set(_session_claimable_project_ids())
    with SessionLocal() as db:
        project = db.get(ProjectRequest, project_id)
        try:
            legacy_contact_match = bool(
                project is not None
                and normalize_email(project.email) == email
            )
        except ValueError:
            legacy_contact_match = False
        if project is None or not (session_owns_project or legacy_contact_match):
            # Keep the response generic to avoid exposing project IDs or contact addresses.
            return _localized_oauth_message(
                title_key="aiConnections.emailSentTitle", title="Check your email",
                message_key="aiConnections.claimRequestGeneric",
                message="If you are authorized to connect this project, a verification message will be sent to the email you entered.",
            )

    try:
        send_project_claim_invitation(
            project_id,
            recipient_email=email,
            language=request.form.get("language", "en"),
        )
    except EmailDeliveryUnavailable:
        current_app.logger.warning("Agent verification email could not be delivered")
        return _localized_oauth_message(
            title_key="aiConnections.emailSentTitle", title="Check your email",
            message_key="aiConnections.claimEmailUnavailable",
            message="Email delivery is temporarily unavailable. Please try again later.", status=503,
        )
    except ClaimError:
        return _localized_oauth_message(
            title_key="aiConnections.emailSentTitle", title="Check your email",
            message_key="aiConnections.claimRequestGeneric",
            message="If you are authorized to connect this project, a verification message will be sent to the email you entered.",
        )

    return _localized_oauth_message(
        title_key="aiConnections.emailSentTitle", title="Check your email",
        message_key="aiConnections.claimRequestGeneric",
        message="A verification message has been sent to the email address you entered, if the project connection request is eligible.",
    )


@bp.post("/integrations/request-project-claims")
def request_project_claims_by_email():
    """Resend owner-verification links for existing briefs matching this email.

    This supports projects submitted before external Agents were enabled. The
    response is identical whether a match exists or not, so it cannot be used
    to enumerate customer emails or project IDs.
    """
    try:
        email = normalize_email(request.form.get("email", ""))
    except ValueError:
        email = ""

    if email:
        with SessionLocal() as db:
            project_ids = db.scalars(
                select(ProjectRequest.id)
                .where(func.lower(ProjectRequest.email) == email)
                .order_by(ProjectRequest.created_at.desc())
                .limit(20)
            ).all()
        for project_id in project_ids:
            try:
                send_project_claim_invitation(
                    int(project_id),
                    recipient_email=email,
                    language=request.form.get("language", "en"),
                )
            except EmailDeliveryUnavailable:
                current_app.logger.warning("A project ownership email could not be delivered")
                break
            except Exception as error:
                current_app.logger.warning(
                    "A project ownership request could not be processed: %s",
                    type(error).__name__,
                )
                break

    flash({
        "key": "aiConnections.flashClaimSent",
        "fallback": (
            "If this is the original contact email for one or more KNOWME project requests, "
            "the Agent verification link will be sent to this address. Check your inbox and spam folder."
        ),
    }, "success")
    selected_client = request.form.get("client", "").strip().lower()
    if selected_client not in {"chatgpt", "claude", "cursor", "codex", "other"}:
        selected_client = ""
    response = redirect(url_for("integrations.integrations_home", **({"client": selected_client} if selected_client else {})))
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@bp.get("/integrations")
def integrations_home():
    identity = _require_identity()
    selected_client = request.args.get("client", "").strip().lower()
    if selected_client not in {"chatgpt", "claude", "cursor", "codex", "other"}:
        selected_client = ""
    selected_client_label = {
        "chatgpt": "ChatGPT",
        "claude": "Claude",
        "cursor": "Cursor",
        "codex": "Codex",
        "other": "Other AI agent",
    }.get(selected_client, "")
    if identity is None:
        return render_template(
            "ai_connections_setup.html",
            identity=None,
            agent_enabled=True,
            claimable_projects=_session_claimable_projects(),
            projects=[],
            connections=[],
            mcp_url=settings.mcp_resource_url,
            mcp_endpoint_configured=bool(os.getenv("KNOWME_MCP_PUBLIC_URL", "").strip()),
            mcp_tools=MCP_TOOL_CATALOG,
            selected_client=selected_client,
            selected_client_label=selected_client_label,
            sketchfab_available=bool(os.getenv("SKETCHFAB_CLIENT_ID", "").strip() and os.getenv("SKETCHFAB_CLIENT_SECRET", "").strip() and os.getenv("SKETCHFAB_TOKEN_ENCRYPTION_KEY", "").strip()),
            agent_profiles=[],
            agent_tools=[{"name": name, **spec} for name, spec in AGENT_TOOL_REGISTRY.items()],
            agent_models=current_app.config.get("KNOWME_AGENT_MODELS", []),
            agent_overview={"total": 0, "internal": 0, "external": 0, "connected": 0, "authorized": 0, "pending": 0, "attention": 0},
            agent_activity=[],
            agent_provider_statuses={"chatgpt": "not_configured", "claude": "not_configured", "cursor": "not_configured", "codex": "not_configured", "other": "not_configured"},
            agent_hub_states={"internal": "disconnected", "chatgpt": "not_configured", "claude": "not_configured", "cursor": "not_configured", "codex": "not_configured", "other": "not_configured"},
        )

    with SessionLocal() as db:
        grants = db.scalars(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.revoked_at.is_(None),
        ).order_by(AgentProjectGrant.granted_at.desc())).all()
        projects = []
        for grant in grants:
            project = db.get(ProjectRequest, grant.project_request_id)
            if project:
                latest_draft = db.scalar(
                    select(AgentWebsiteDraft)
                    .where(AgentWebsiteDraft.project_request_id == project.id)
                    .order_by(AgentWebsiteDraft.revision.desc())
                    .limit(1)
                )
                sketchfab_connection = db.scalar(select(AgentSketchfabConnection).where(
                    AgentSketchfabConnection.project_request_id == project.id,
                    AgentSketchfabConnection.identity_id == identity["id"],
                ))
                imported_sketchfab = db.scalars(select(AgentSketchfabAsset).where(
                    AgentSketchfabAsset.project_request_id == project.id,
                ).order_by(AgentSketchfabAsset.created_at.desc())).all()
                imported_uids = {item.model_uid for item in imported_sketchfab}
                pending_sketchfab = []
                for selected in (project.selected_3d_models or []):
                    if not isinstance(selected, dict) or selected.get("provider") != "sketchfab":
                        continue
                    uid = str(selected.get("uid") or "").lower()
                    if uid and uid not in imported_uids and re.fullmatch(r"[a-f0-9]{32}", uid):
                        pending_sketchfab.append({"uid": uid, "title": str(selected.get("title") or "Sketchfab 3D model")[:180]})
                latest_deployment = db.scalar(select(AgentDeployment).where(
                    AgentDeployment.project_request_id == project.id,
                ).order_by(AgentDeployment.created_at.desc()).limit(1))
                projects.append({
                    "id": project.id,
                    "website_type": project.website_type,
                    "design_style": project.design_style,
                    "scopes": grant.allowed_scopes or [],
                    "has_draft": latest_draft is not None,
                    "draft_revision": latest_draft.revision if latest_draft else None,
                    "sketchfab_connected": sketchfab_connection is not None,
                    "sketchfab_username": sketchfab_connection.sketchfab_username if sketchfab_connection else "",
                    "sketchfab_pending_models": pending_sketchfab,
                    "sketchfab_imported_models": [{"id": item.id, "title": item.title, "author": item.author_name,
                        "license": item.license_name, "source_url": item.source_url} for item in imported_sketchfab],
                    "deployment_status": latest_deployment.status if latest_deployment else "not_deployed",
                    "public_url": latest_deployment.public_url if latest_deployment and latest_deployment.status == "published" else "",
                })

        active_rows = set(db.execute(
            select(OAuthAccessToken.client_id, OAuthAccessToken.project_request_id)
            .where(
                OAuthAccessToken.identity_id == identity["id"],
                OAuthAccessToken.revoked_at.is_(None),
                OAuthAccessToken.expires_at > utcnow(),
            ).distinct()
        ).all())
        active_rows.update(db.execute(
            select(OAuthRefreshToken.client_id, OAuthRefreshToken.project_request_id)
            .where(
                OAuthRefreshToken.identity_id == identity["id"],
                OAuthRefreshToken.revoked_at.is_(None),
                OAuthRefreshToken.used_at.is_(None),
                OAuthRefreshToken.expires_at > utcnow(),
            ).distinct()
        ).all())
        known_connections = db.scalars(select(AgentClientConnection).where(
            AgentClientConnection.identity_id == identity["id"],
            AgentClientConnection.revoked_at.is_(None),
        )).all()
        known_connection_pairs = {(item.client_id, item.project_request_id) for item in known_connections}
        active_pairs = set(active_rows)
        active_rows.update(known_connection_pairs)
        connections = []
        for client_id, project_id in active_rows:
            client = db.get(OAuthClient, client_id)
            client_name = client.client_name if client else "External AI Client"
            provider_key = _agent_provider_key(
                client_name,
                client_id,
                client.client_id_url if client else "",
            )
            connection = db.scalar(select(AgentClientConnection).where(
                AgentClientConnection.identity_id == identity["id"],
                AgentClientConnection.client_id == client_id,
                AgentClientConnection.project_request_id == project_id,
            ))
            last_activity = db.scalar(select(AgentToolAudit.created_at).where(
                AgentToolAudit.identity_id == identity["id"],
                AgentToolAudit.client_id == client_id,
                AgentToolAudit.project_request_id == project_id,
            ).order_by(AgentToolAudit.created_at.desc()).limit(1))
            if (client_id, project_id) not in active_pairs:
                connection_status = "connection_error"
            elif connection and connection.last_error_at and (not connection.last_successful_at or connection.last_error_at > connection.last_successful_at):
                connection_status = "connection_error"
            elif connection and connection.revoked_at is None and connection.last_successful_at:
                connection_status = "connected"
            else:
                connection_status = "authorized"
            access_scope_rows = db.scalars(select(OAuthAccessToken.scopes).where(
                OAuthAccessToken.identity_id == identity["id"],
                OAuthAccessToken.client_id == client_id,
                OAuthAccessToken.project_request_id == project_id,
                OAuthAccessToken.revoked_at.is_(None),
                OAuthAccessToken.expires_at > utcnow(),
            )).all()
            refresh_scope_rows = db.scalars(select(OAuthRefreshToken.scopes).where(
                OAuthRefreshToken.identity_id == identity["id"],
                OAuthRefreshToken.client_id == client_id,
                OAuthRefreshToken.project_request_id == project_id,
                OAuthRefreshToken.revoked_at.is_(None),
                OAuthRefreshToken.used_at.is_(None),
                OAuthRefreshToken.expires_at > utcnow(),
            )).all()
            granted_scopes = sorted({
                str(scope) for scopes in [*access_scope_rows, *refresh_scope_rows]
                for scope in (scopes or []) if isinstance(scope, str)
            })
            connections.append({
                "client_id": client_id,
                "client_name": client_name,
                "provider": provider_key,
                "provider_label": {
                    "chatgpt": "ChatGPT / OpenAI",
                    "claude": "Claude / Anthropic",
                    "cursor": "Cursor",
                    "codex": "Codex",
                    "other": "Other MCP client",
                }[provider_key],
                "project_id": project_id,
                "status": connection_status,
                "scope_summary": ", ".join(granted_scopes) or "",
                "scopes": granted_scopes,
                "last_successful_at": connection.last_successful_at.isoformat() if connection and connection.last_successful_at else None,
                "last_activity_at": last_activity.isoformat() if last_activity else None,
            })

        agent_profiles = db.scalars(select(InternalAgentProfile).where(
            InternalAgentProfile.owner_identity_id == identity["id"],
        ).order_by(InternalAgentProfile.created_at.desc())).all()
        profile_activity = {}
        for profile in agent_profiles:
            activity = db.scalar(select(AgentToolAudit).where(
                AgentToolAudit.identity_id == identity["id"],
                AgentToolAudit.client_id == f"internal:{profile.id}",
            ).order_by(AgentToolAudit.created_at.desc()).limit(1))
            profile_activity[profile.id] = {
                "tool": activity.tool_name if activity else "",
                "status": activity.status if activity else "",
                "created_at": activity.created_at.isoformat() if activity and activity.created_at else None,
            }
        pending_job_count = db.scalar(select(func.count()).select_from(AgentJob).where(
            AgentJob.identity_id == identity["id"],
            AgentJob.status == "waiting_approval",
        )) or 0
        recent_rows = db.scalars(select(AgentToolAudit).where(
            AgentToolAudit.identity_id == identity["id"],
        ).order_by(AgentToolAudit.created_at.desc()).limit(10)).all()
        agent_activity = [{
            "tool": row.tool_name,
            "status": row.status,
            "project_id": row.project_request_id,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        } for row in recent_rows]
        profiles_payload = []
        for profile in agent_profiles:
            payload = _profile_payload(profile)
            payload["last_activity"] = profile_activity.get(profile.id, {})
            profiles_payload.append(payload)
        agent_profiles = profiles_payload
        connected_count = sum(item["status"] == "connected" for item in connections)
        authorized_count = sum(item["status"] == "authorized" for item in connections)
        agent_overview = {
            "internal": len(agent_profiles),
            "external": len(connections),
            "connected": connected_count,
            "authorized": authorized_count,
            "pending": int(pending_job_count),
            "attention": sum(item["status"] == "connection_error" for item in connections),
            "total": len(agent_profiles) + len(connections),
        }
        agent_provider_statuses = {"chatgpt": "not_configured", "claude": "not_configured", "cursor": "not_configured", "codex": "not_configured", "other": "not_configured"}
        provider_clients = {"chatgpt": [], "claude": [], "cursor": [], "codex": [], "other": []}
        for connection in connections:
            provider = connection["provider"]
            provider_clients[provider].append(connection)
        for provider, provider_rows in provider_clients.items():
            if provider_rows:
                agent_provider_statuses[provider] = "connection_error" if any(item["status"] == "connection_error" for item in provider_rows) else "connected" if any(item["status"] == "connected" for item in provider_rows) else "authorized"
        revoked_rows = db.scalars(select(AgentClientConnection).where(
            AgentClientConnection.identity_id == identity["id"],
            AgentClientConnection.revoked_at.is_not(None),
        ).order_by(AgentClientConnection.updated_at.desc()).limit(30)).all()
        revoked_provider_clients = {"chatgpt": [], "claude": [], "cursor": [], "codex": [], "other": []}
        for connection in revoked_rows:
            oauth_client = db.get(OAuthClient, connection.client_id)
            provider = _agent_provider_key(
                oauth_client.client_name if oauth_client else "",
                connection.client_id,
                oauth_client.client_id_url if oauth_client else "",
            )
            revoked_provider_clients[provider].append(connection)
        for provider, rows in revoked_provider_clients.items():
            if not provider_clients[provider] and rows:
                agent_provider_statuses[provider] = "revoked"

    return render_template(
        "ai_connections_setup.html",
        identity=identity,
        agent_enabled=True,
        claimable_projects=_session_claimable_projects(),
        projects=projects,
        connections=connections,
        mcp_url=settings.mcp_resource_url,
        mcp_endpoint_configured=bool(os.getenv("KNOWME_MCP_PUBLIC_URL", "").strip()),
        mcp_tools=MCP_TOOL_CATALOG,
        selected_client=selected_client,
        selected_client_label=selected_client_label,
        sketchfab_available=bool(os.getenv("SKETCHFAB_CLIENT_ID", "").strip() and os.getenv("SKETCHFAB_CLIENT_SECRET", "").strip() and os.getenv("SKETCHFAB_TOKEN_ENCRYPTION_KEY", "").strip()),
        agent_profiles=agent_profiles,
        agent_tools=[{"name": name, **spec} for name, spec in AGENT_TOOL_REGISTRY.items()],
        agent_models=current_app.config.get("KNOWME_AGENT_MODELS", []),
        agent_overview=agent_overview,
        agent_activity=agent_activity,
        agent_provider_statuses=agent_provider_statuses,
        agent_hub_states={
            "internal": "connected" if any(item.get("is_active") for item in agent_profiles) else "disconnected",
            **agent_provider_statuses,
        },
    )


@bp.get("/integrations/api/agents/connections/status")
def agent_connections_status():
    """Return minimal owner-scoped connection states for the Agent Manager hub."""
    identity = _require_identity()
    if identity is None:
        response = jsonify({"error": "Authentication required."})
        response.headers["Cache-Control"] = "no-store"
        response.headers["Vary"] = "Cookie"
        return response, 401
    now = utcnow()
    providers = {key: "not_configured" for key in ("chatgpt", "claude", "cursor", "codex", "other")}
    with SessionLocal() as db:
        valid_grant_pairs = set(db.execute(
            select(OAuthAccessToken.client_id, OAuthAccessToken.project_request_id).where(
                OAuthAccessToken.identity_id == identity["id"],
                OAuthAccessToken.revoked_at.is_(None),
                OAuthAccessToken.expires_at > now,
            ).distinct()
        ).all())
        valid_grant_pairs.update(db.execute(
            select(OAuthRefreshToken.client_id, OAuthRefreshToken.project_request_id).where(
                OAuthRefreshToken.identity_id == identity["id"],
                OAuthRefreshToken.revoked_at.is_(None),
                OAuthRefreshToken.used_at.is_(None),
                OAuthRefreshToken.expires_at > now,
            ).distinct()
        ).all())
        connection_rows = db.scalars(select(AgentClientConnection).where(
            AgentClientConnection.identity_id == identity["id"],
        )).all()
        active_connections = {}
        revoked_providers = set()
        for row in connection_rows:
            key = (row.client_id, row.project_request_id)
            if row.revoked_at is not None:
                client = db.get(OAuthClient, row.client_id)
                revoked_providers.add(_agent_provider_key(
                    client.client_name if client else "",
                    row.client_id,
                    client.client_id_url if client else "",
                ))
            else:
                active_connections[key] = row
        # Preserve stale connection rows as an attention state, but never report
        # connected without a currently valid grant for the same user/client/project.
        for client_id, project_id in valid_grant_pairs | set(active_connections):
            client = db.get(OAuthClient, client_id)
            provider = _agent_provider_key(
                client.client_name if client else "",
                client_id,
                client.client_id_url if client else "",
            )
            connection = active_connections.get((client_id, project_id))
            current = providers[provider]
            if (client_id, project_id) not in valid_grant_pairs:
                providers[provider] = "connection_error"
                continue
            if connection and connection.last_successful_at and not (
                connection.last_error_at and connection.last_error_at > connection.last_successful_at
            ):
                providers[provider] = "connected"
            elif current != "connected" and connection and connection.last_error_at:
                providers[provider] = "connection_error"
            elif current not in {"connected", "connection_error"}:
                providers[provider] = "authorized"
        for provider in revoked_providers:
            if providers[provider] == "not_configured":
                providers[provider] = "revoked"
        internal_active = bool(db.scalar(select(InternalAgentProfile.id).where(
            InternalAgentProfile.owner_identity_id == identity["id"],
            InternalAgentProfile.is_active.is_(True),
        ).limit(1)))
    response = jsonify({
        "providers": providers,
        "internal": "connected" if internal_active else "disconnected",
        "checked_at": now.isoformat(),
    })
    response.headers["Cache-Control"] = "no-store"
    response.headers["Vary"] = "Cookie"
    return response


@bp.post("/integrations/request-login")
def request_agent_login():
    """Send a generic one-time sign-in message to an existing verified owner."""
    email = request.form.get("email", "")
    try:
        issue_login_link(email, language=request.form.get("language", "en"))
    except EmailDeliveryUnavailable:
        current_app.logger.warning("Could not deliver KNOWME project-owner sign-in link")
    flash({
        "key": "aiConnections.flashLoginSent",
        "fallback": "If this address belongs to a verified KNOWME project, a one-time sign-in link has been sent.",
    }, "success")
    selected_client = request.form.get("client", "").strip().lower()
    if selected_client not in {"chatgpt", "claude", "cursor", "codex", "other"}:
        selected_client = ""
    return redirect(url_for("integrations.integrations_home", **({"client": selected_client} if selected_client else {})))


@bp.get("/integrations/projects/<int:project_id>/workspace")
def agent_project_workspace(project_id: int):
    """Render the private project workspace for the verified project owner."""
    identity = _require_identity()
    if identity is None:
        return redirect(url_for("integrations.integrations_home"))

    device = request.args.get("device", "desktop").lower()
    if device not in {"desktop", "tablet", "mobile"}:
        device = "desktop"

    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(403)
        project = db.get(ProjectRequest, project_id)
        if project is None:
            abort(404)
        row = db.scalar(
            select(AgentWebsiteDraft)
            .where(AgentWebsiteDraft.project_request_id == project_id)
            .order_by(AgentWebsiteDraft.revision.desc())
            .limit(1)
        )
        project_data = {
            "id": project.id,
            "website_type": project.website_type,
            "design_style": project.design_style,
        }
        draft_data = None if row is None else {
            "draft_id": row.id,
            "revision": row.revision,
            "created_at": row.created_at.isoformat(),
        }

    return render_template(
        "ai_project_workspace.html",
        project=project_data,
        draft=draft_data,
        device=device,
    )


@bp.get("/integrations/projects/<int:project_id>/workspace/latest")
def agent_project_workspace_latest(project_id: int):
    """Return the newest private draft revision for the signed-in project owner."""
    identity = _require_identity()
    if identity is None:
        abort(401)

    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(403)
        latest = db.scalar(
            select(AgentWebsiteDraft)
            .where(AgentWebsiteDraft.project_request_id == project_id)
            .order_by(AgentWebsiteDraft.revision.desc())
            .limit(1)
        )

    payload = {"has_draft": latest is not None}
    if latest is not None:
        payload.update({
            "draft_id": latest.id,
            "revision": latest.revision,
            "created_at": latest.created_at.isoformat(),
            "preview_url": url_for(
                "integrations.agent_draft_preview_content",
                project_id=project_id,
                draft_id=latest.id,
            ),
        })
    response = jsonify(payload)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@bp.get("/integrations/projects/<int:project_id>/drafts/<draft_id>/preview")
def agent_draft_preview_content(project_id: int, draft_id: str):
    """Serve the validated agent draft in an isolated, owner-only preview frame."""
    identity = _require_identity()
    if identity is None:
        abort(401)

    with SessionLocal() as db:
        owns_project = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if owns_project is None:
            abort(403)
        draft = db.scalar(select(AgentWebsiteDraft).where(
            AgentWebsiteDraft.id == draft_id,
            AgentWebsiteDraft.project_request_id == project_id,
        ))
        if draft is None:
            abort(404)
        project = db.get(ProjectRequest, project_id)
        if project is None:
            abort(404)
        raw_files = {"html": draft.html, "css": draft.css, "js": draft.js}
        attached_asset_ids = set(db.scalars(select(AgentProjectAsset.asset_id).where(
            AgentProjectAsset.project_request_id == project_id,
        )).all())
        sketchfab_assets = db.scalars(select(AgentSketchfabAsset).where(
            AgentSketchfabAsset.project_request_id == project_id,
        )).all()
        # Models explicitly chosen by the owner in the original Start Project
        # form are trusted selections too; they need not be attached a second time.
        owner_selected_asset_ids = {
            str(item.get("id")) if isinstance(item, dict) else str(item)
            for item in (project.selected_3d_models or [])
            if (isinstance(item, dict) and item.get("id")) or isinstance(item, str)
        }

    # Only assets already selected by the owner or attached through an authorized
    # MCP tool, and still present in the verified catalog, may be rendered.
    permitted_asset_ids = attached_asset_ids | owner_selected_asset_ids
    available_assets = {
        item["id"]: f"/static/{item['file']}"
        for item in settings.asset_catalog
        if item.get("id") in permitted_asset_ids
    }
    for asset in sketchfab_assets:
        if asset.id not in permitted_asset_ids:
            continue
        signed_token = _asset_preview_signer().dumps({"i": identity["id"], "p": project_id, "a": asset.id})
        available_assets[asset.id] = url_for(
            "integrations.agent_sketchfab_preview_asset", token=signed_token,
            project_id=project_id, asset_id=asset.id, filename=asset.entry_file,
        )
    assets_payload = html_escape(
        json.dumps(available_assets, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026"),
        quote=True,
    )

    # Revalidate when reading from storage, not only when the agent first submits.
    validated = validate_website_files(raw_files)
    if validated is None:
        abort(422)
    document = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="referrer" content="no-referrer"><title>KNOWME Private Website Draft</title>'
        f'<style>{validated["css"]}</style>'
        '<style>[data-knowme-3d-asset]{position:relative;display:block;min-height:240px;aspect-ratio:16/9;overflow:hidden;border-radius:16px;background:radial-gradient(ellipse at 50% 35%,#263858,#080d17 72%);}'
        '[data-knowme-3d-asset] canvas{display:block;width:100%;height:100%;}'
        '[data-knowme-3d-asset] .kn-3d-fallback{position:absolute;inset:auto 12px 10px;color:#b8c9e2;font:11px/1.4 system-ui,sans-serif;}</style>'
        '</head>'
        f'<body data-kn-3d-assets="{assets_payload}">'
        f'{validated["html"]}<script>{validated["js"]}</script>'
        '<script src="/static/script.js?v=20261206-agent-preview-1" defer></script></body></html>'
    )
    response = Response(document, mimetype="text/html; charset=utf-8")
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response

@bp.get("/integrations/projects/<int:project_id>/sketchfab/connect")
def sketchfab_connect(project_id: int):
    """Begin the project owner's Sketchfab OAuth connection."""
    identity = _require_identity()
    if identity is None:
        return redirect(url_for("integrations.integrations_home"))
    if not _project_identity_grant(identity["id"], project_id):
        abort(403)
    client_id = os.getenv("SKETCHFAB_CLIENT_ID", "").strip()
    client_secret = os.getenv("SKETCHFAB_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        _flash_ai_connections("flashSketchfabNotConfigured", "Sketchfab login is not configured by KNOWME Studio yet.", "warning")
        return redirect(url_for("integrations.integrations_home"))
    try:
        _sketchfab_fernet()
    except RuntimeError:
        _flash_ai_connections("flashSketchfabEncryptionMissing", "Sketchfab token encryption is not configured. Please contact KNOWME Studio.", "warning")
        return redirect(url_for("integrations.integrations_home"))
    state = secrets.token_urlsafe(32)
    session["knowme_sketchfab_oauth"] = {
        "state": state,
        "identity_id": identity["id"],
        "project_id": project_id,
        "expires": int(datetime.now(timezone.utc).timestamp()) + 600,
    }
    callback_url = settings.site_url.rstrip("/") + SKETCHFAB_REDIRECT_PATH
    query = urllib.parse.urlencode({
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": callback_url,
        "state": state,
    })
    response = redirect("https://sketchfab.com/oauth2/authorize/?" + query)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@bp.get(SKETCHFAB_REDIRECT_PATH)
def sketchfab_callback():
    stored = session.pop("knowme_sketchfab_oauth", None)
    if not isinstance(stored, dict):
        abort(400)
    incoming_state = request.args.get("state", "")
    if (not incoming_state or not hmac.compare_digest(str(stored.get("state", "")), incoming_state)
            or int(stored.get("expires", 0)) < int(datetime.now(timezone.utc).timestamp())):
        abort(400)
    identity = _require_identity()
    project_id = stored.get("project_id")
    if identity is None or identity["id"] != stored.get("identity_id") or not isinstance(project_id, int):
        abort(403)
    if not _project_identity_grant(identity["id"], project_id):
        abort(403)
    if request.args.get("error"):
        _flash_ai_connections("flashSketchfabCancelled", "Sketchfab authorization was cancelled.", "info")
        return redirect(url_for("integrations.integrations_home"))
    code = request.args.get("code", "")
    if not code or len(code) > 2048:
        abort(400)
    client_id = os.getenv("SKETCHFAB_CLIENT_ID", "").strip()
    client_secret = os.getenv("SKETCHFAB_CLIENT_SECRET", "").strip()
    callback_url = settings.site_url.rstrip("/") + SKETCHFAB_REDIRECT_PATH
    try:
        token_payload = _sketchfab_json(
            "https://sketchfab.com/oauth2/token/", method="POST",
            form={"grant_type": "authorization_code", "client_id": client_id,
                  "client_secret": client_secret, "code": code, "redirect_uri": callback_url},
            allowed_hosts={"sketchfab.com"},
        )
        access_token = str(token_payload.get("access_token") or "")
        refresh_token = str(token_payload.get("refresh_token") or "")
        if not access_token:
            raise RuntimeError("Sketchfab did not return an access token")
        profile = _sketchfab_json(f"{SKETCHFAB_API}/me", bearer=access_token)
        username = str(profile.get("username") or profile.get("displayName") or "Sketchfab user")[:120]
        fernet = _sketchfab_fernet()
        expires_in = max(60, min(int(token_payload.get("expires_in", 30 * 24 * 3600)), 90 * 24 * 3600))
        with SessionLocal() as db:
            row = db.scalar(select(AgentSketchfabConnection).where(
                AgentSketchfabConnection.project_request_id == project_id,
                AgentSketchfabConnection.identity_id == identity["id"],
            ))
            if row is None:
                row = AgentSketchfabConnection(
                    project_request_id=project_id,
                    identity_id=identity["id"],
                    sketchfab_username=username,
                    access_token_ciphertext=fernet.encrypt(access_token.encode("utf-8")).decode("ascii"),
                    refresh_token_ciphertext=fernet.encrypt(refresh_token.encode("utf-8")).decode("ascii") if refresh_token else "",
                    expires_at=datetime.now(timezone.utc) + timedelta(seconds=expires_in),
                )
                db.add(row)
            else:
                row.sketchfab_username = username
                row.access_token_ciphertext = fernet.encrypt(access_token.encode("utf-8")).decode("ascii")
                row.refresh_token_ciphertext = fernet.encrypt(refresh_token.encode("utf-8")).decode("ascii") if refresh_token else ""
                row.expires_at = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
            db.commit()
        _flash_ai_connections("flashSketchfabConnected", "Your Sketchfab account is connected to this project.")
    except Exception as exc:
        current_app.logger.warning("Sketchfab OAuth connection failed: %s", type(exc).__name__)
        _flash_ai_connections("flashSketchfabConnectFailed", "Could not connect Sketchfab. Check the app registration and try again.", "error")
    return redirect(url_for("integrations.integrations_home"))


@bp.post("/integrations/projects/<int:project_id>/sketchfab/import/<uid>")
def sketchfab_import_model(project_id: int, uid: str):
    identity = _require_identity()
    if identity is None:
        abort(401)
    if not _project_identity_grant(identity["id"], project_id):
        abort(403)
    if not re.fullmatch(r"[a-f0-9]{32}", uid):
        abort(400)
    try:
        result = _sketchfab_import(project_id, identity["id"], uid)
        with SessionLocal() as db:
            project = db.get(ProjectRequest, project_id)
            if project is None:
                abort(404)
            selected = list(project.selected_3d_models or [])
            updated = False
            for item in selected:
                if isinstance(item, dict) and item.get("id") == result["asset_id"]:
                    item.update({
                        "title": result["title"], "category": "sketchfab", "license": result["license"],
                        "provider": "sketchfab", "status": "imported", "source_url": result["source_url"],
                        "author": result["author"],
                    })
                    updated = True
            if not updated:
                selected.append({
                    "id": result["asset_id"], "uid": uid, "title": result["title"],
                    "category": "sketchfab", "license": result["license"], "provider": "sketchfab",
                    "status": "imported", "source_url": result["source_url"], "author": result["author"],
                })
            project.selected_3d_models = selected
            db.commit()
        add_3d_asset(project_id, identity["id"], result["asset_id"])
        _flash_ai_connections("flashSketchfabImported", "The Sketchfab model was imported and is now available to your AI agent and website preview.")
    except Exception as exc:
        current_app.logger.warning("Sketchfab model import failed: %s", type(exc).__name__)
        _flash_ai_connections("flashSketchfabImportFailed", "Sketchfab model import failed. Check that the model is available and its license permits import, then try again.", "error")
    return redirect(url_for("integrations.integrations_home"))


@bp.post("/integrations/projects/<int:project_id>/sketchfab/disconnect")
def sketchfab_disconnect(project_id: int):
    identity = _require_identity()
    if identity is None:
        abort(401)
    with SessionLocal() as db:
        row = db.scalar(select(AgentSketchfabConnection).where(
            AgentSketchfabConnection.project_request_id == project_id,
            AgentSketchfabConnection.identity_id == identity["id"],
        ))
        if row is None:
            abort(404)
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(403)
        db.delete(row)
        db.commit()
    _flash_ai_connections("flashSketchfabDisconnected", "Sketchfab has been disconnected from this KNOWME project. Previously imported assets remain with their license attribution.")
    return redirect(url_for("integrations.integrations_home"))


@bp.get("/integrations/preview-assets/<token>/<int:project_id>/<asset_id>/<path:filename>")
def agent_sketchfab_preview_asset(token: str, project_id: int, asset_id: str, filename: str):
    """Serve a short-lived, signed project asset URL to the sandboxed preview."""
    try:
        signed = _asset_preview_signer().loads(token, max_age=3600)
    except (BadSignature, SignatureExpired):
        abort(404)
    identity_id = signed.get("i") if isinstance(signed, dict) else None
    if not isinstance(identity_id, str) or signed.get("p") != project_id or signed.get("a") != asset_id:
        abort(404)
    rel = PurePosixPath(filename)
    if rel.is_absolute() or not rel.parts or any(part in {"", ".", ".."} for part in rel.parts):
        abort(404)
    with SessionLocal() as db:
        # The signed link is identity/project/asset-bound and short-lived. Check
        # that its identity and project grant remain active, so account disable
        # and grant revocation take effect without iframe session cookies.
        owner_identity = db.get(AgentIdentity, identity_id)
        if owner_identity is None or owner_identity.disabled_at is not None:
            abort(403)
        grant = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity_id,
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(403)
        asset = db.get(AgentSketchfabAsset, asset_id)
        if asset is None or asset.project_request_id != project_id:
            abort(404)
        root = _asset_storage_root()
        base = (root / asset.storage_relpath).resolve()
        path = (base / Path(*rel.parts)).resolve()
        if root not in base.parents or base not in path.parents or not path.is_file() or path.suffix.lower() not in SKETCHFAB_FILE_EXTENSIONS:
            abort(404)
    response = send_file(path, mimetype=_mime_for_asset(path.name), conditional=True, max_age=0)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    # Module/GLTF fetches originate from the sandbox's opaque origin (Origin: null).
    # The bearer-like URL signature carries the authorization; no cookies are used.
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"
    return response


@bp.post("/integrations/logout")
def agent_logout():
    session.pop("agent_identity_id", None)
    session.pop("agent_pending_oauth", None)
    flash({"key": "aiConnections.flashSignedOut", "fallback": "You have signed out of this browser."}, "success")
    return redirect(url_for("integrations.integrations_home"))


@bp.post("/integrations/connections/<client_id>/<int:project_id>/revoke")
def revoke_connection(client_id: str, project_id: int):
    identity = _require_identity()
    if identity is None:
        abort(401)
    now = utcnow()
    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(403)
        db.execute(update(OAuthAccessToken).where(
            OAuthAccessToken.identity_id == identity["id"],
            OAuthAccessToken.project_request_id == project_id,
            OAuthAccessToken.client_id == client_id,
            OAuthAccessToken.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.execute(update(OAuthRefreshToken).where(
            OAuthRefreshToken.identity_id == identity["id"],
            OAuthRefreshToken.project_request_id == project_id,
            OAuthRefreshToken.client_id == client_id,
            OAuthRefreshToken.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.execute(update(OAuthAuthorizationCode).where(
            OAuthAuthorizationCode.identity_id == identity["id"],
            OAuthAuthorizationCode.project_request_id == project_id,
            OAuthAuthorizationCode.client_id == client_id,
            OAuthAuthorizationCode.consumed_at.is_(None),
        ).values(consumed_at=now))
        db.execute(update(AgentClientConnection).where(
            AgentClientConnection.identity_id == identity["id"],
            AgentClientConnection.project_request_id == project_id,
            AgentClientConnection.client_id == client_id,
            AgentClientConnection.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.commit()
    flash({"key": "aiConnections.flashClientDisconnected", "fallback": "The AI connection has been disconnected."}, "success")
    return redirect(url_for("integrations.integrations_home"))


@bp.post("/integrations/connections/<client_id>/<int:project_id>/permissions")
def update_connection_permissions(client_id: str, project_id: int):
    """Allow an owner to reduce one client's scopes; additions require OAuth consent again."""
    identity = _require_identity()
    if identity is None:
        abort(401)
    submitted = request.form.getlist("scope")
    selected_scopes = set(submitted)
    if (
        len(submitted) > len(settings.allowed_scopes)
        or len(selected_scopes) != len(submitted)
        or any(scope not in settings.allowed_scopes for scope in selected_scopes)
        or "projects:read" not in selected_scopes
    ):
        abort(400, "Keep project read permission and select only scopes currently granted to this client.")

    now = utcnow()
    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(404)
        access_rows = db.scalars(select(OAuthAccessToken).where(
            OAuthAccessToken.identity_id == identity["id"],
            OAuthAccessToken.client_id == client_id,
            OAuthAccessToken.project_request_id == project_id,
            OAuthAccessToken.revoked_at.is_(None),
        ).with_for_update()).all()
        refresh_rows = db.scalars(select(OAuthRefreshToken).where(
            OAuthRefreshToken.identity_id == identity["id"],
            OAuthRefreshToken.client_id == client_id,
            OAuthRefreshToken.project_request_id == project_id,
            OAuthRefreshToken.revoked_at.is_(None),
        ).with_for_update()).all()
        currently_granted = {
            scope for row in access_rows
            if as_utc(row.expires_at) > now
            for scope in (row.scopes or [])
            if isinstance(scope, str)
        }
        currently_granted.update(
            scope for row in refresh_rows
            if row.used_at is None and as_utc(row.expires_at) > now
            for scope in (row.scopes or [])
            if isinstance(scope, str)
        )
        if not currently_granted or not selected_scopes.issubset(currently_granted):
            abort(409, "This connection has expired or the selected scope was not granted. Reauthorize it in the external client.")

        removed_scopes = sorted(currently_granted - selected_scopes)
        for row in access_rows:
            row.scopes = [scope for scope in (row.scopes or []) if scope in selected_scopes]
        for row in refresh_rows:
            row.scopes = [scope for scope in (row.scopes or []) if scope in selected_scopes]
        # An unredeemed authorization code may still carry the old permissions.
        db.execute(update(OAuthAuthorizationCode).where(
            OAuthAuthorizationCode.identity_id == identity["id"],
            OAuthAuthorizationCode.client_id == client_id,
            OAuthAuthorizationCode.project_request_id == project_id,
            OAuthAuthorizationCode.consumed_at.is_(None),
        ).values(consumed_at=now))
        db.add(AgentToolAudit(
            identity_id=identity["id"],
            project_request_id=project_id,
            client_id=client_id,
            tool_name="permissions.update",
            status="success",
            details={"removed_scopes": removed_scopes},
        ))
        db.commit()
    flash({"key": "aiConnections.flashPermissionsUpdated", "fallback": "The connection permissions were reduced immediately. Reauthorize in the external client to add permissions."}, "success")
    return redirect(url_for("integrations.integrations_home"))


@bp.post("/integrations/projects/<int:project_id>/revoke")
def revoke_project_grant(project_id: int):
    identity = _require_identity()
    if identity is None:
        abort(401)
    now = utcnow()
    with SessionLocal() as db:
        grant = db.scalar(select(AgentProjectGrant).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == project_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if grant is None:
            abort(404)
        grant.revoked_at = now
        _cancel_internal_agent_jobs(
            db, identity_id=identity["id"], project_id=project_id,
            reason="PERMISSION_REVOKED",
        )
        db.execute(update(OAuthAccessToken).where(
            OAuthAccessToken.identity_id == identity["id"],
            OAuthAccessToken.project_request_id == project_id,
            OAuthAccessToken.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.execute(update(OAuthRefreshToken).where(
            OAuthRefreshToken.identity_id == identity["id"],
            OAuthRefreshToken.project_request_id == project_id,
            OAuthRefreshToken.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.execute(update(OAuthAuthorizationCode).where(
            OAuthAuthorizationCode.identity_id == identity["id"],
            OAuthAuthorizationCode.project_request_id == project_id,
            OAuthAuthorizationCode.consumed_at.is_(None),
        ).values(consumed_at=now))
        db.execute(update(AgentClientConnection).where(
            AgentClientConnection.identity_id == identity["id"],
            AgentClientConnection.project_request_id == project_id,
            AgentClientConnection.revoked_at.is_(None),
        ).values(revoked_at=now))
        db.commit()
    flash({"key": "aiConnections.flashProjectRevoked", "fallback": "All AI access to this project has been revoked."}, "success")
    return redirect(url_for("integrations.integrations_home"))


@bp.get("/integrations/activity")
def agent_activity():
    identity = _require_identity()
    if identity is None:
        abort(401)
    with SessionLocal() as db:
        rows = db.scalars(select(AgentToolAudit).where(
            AgentToolAudit.identity_id == identity["id"],
        ).order_by(AgentToolAudit.created_at.desc()).limit(100)).all()
        events = [{
            "tool_name": row.tool_name,
            "status": row.status,
            "project_id": row.project_request_id,
            "created_at": row.created_at.isoformat(),
        } for row in rows]
    return render_template_string(
        """<!doctype html><html><body style='font-family:Arial;background:#0b1220;color:#eaf1fb;padding:32px'><main style='max-width:850px;margin:auto;background:#151f30;padding:24px;border-radius:16px'><h1>External AI activity</h1>{% for e in events %}<section style='padding:12px;border-bottom:1px solid #314258'><strong>{{ e.tool_name }}</strong><p>{{ e.status }} · Project #{{ e.project_id }} · {{ e.created_at }}</p></section>{% else %}<p>No agent activity has been recorded.</p>{% endfor %}</main></body></html>""",
        events=events,
    )


@bp.get("/integrations/approvals")
def agent_approvals():
    identity = _require_identity()
    if identity is None:
        abort(401)
    with SessionLocal() as db:
        project_ids = list(db.scalars(select(AgentProjectGrant.project_request_id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.revoked_at.is_(None),
        )).all())
        approvals = db.scalars(select(AgentApproval).where(
            AgentApproval.project_request_id.in_(project_ids) if project_ids else AgentApproval.project_request_id == -1,
        ).order_by(AgentApproval.created_at.desc()).limit(100)).all()
        rows = []
        for item in approvals:
            deployment = db.scalar(select(AgentDeployment).where(
                AgentDeployment.project_request_id == item.project_request_id,
                AgentDeployment.draft_id == item.draft_id,
            )) if item.draft_id else None
            rows.append({
                "id": item.id,
                "project_id": item.project_request_id,
                "action": item.action,
                "status": item.status,
                "created_at": item.created_at.isoformat(),
                "expires_at": item.expires_at.isoformat(),
                "deployment_status": deployment.status if deployment else "not_started",
                "public_url": deployment.public_url if deployment and deployment.status == "published" else "",
            })
    return render_template_string(
        """<!doctype html><html><body style='font-family:Arial;background:#0b1220;color:#eaf1fb;padding:32px'><main style='max-width:850px;margin:auto;background:#151f30;padding:24px;border-radius:16px'><h1>Agent approvals</h1>{% for a in rows %}<section style='padding:14px;border-bottom:1px solid #314258'><strong>{{ a.action }} — Project #{{ a.project_id }}</strong><p>Status: {{ a.status }} · {{ a.created_at }}</p>{% if a.status == 'pending' %}<form method='post' action='{{ url_for("integrations.decide_approval", approval_id=a.id) }}'><input type='hidden' name='csrf_token' value='{{ csrf_token() }}'><button name='decision' value='approve'>Approve and publish</button> <button name='decision' value='reject'>Reject request</button></form>{% elif a.status in ['approved_waiting_configuration', 'deployment_failed'] %}<form method='post' action='{{ url_for("integrations.retry_deployment", approval_id=a.id) }}'><input type='hidden' name='csrf_token' value='{{ csrf_token() }}'><button>Retry deployment</button></form>{% elif a.status == 'published' and a.public_url %}<a href='{{ a.public_url }}' target='_blank' rel='noopener noreferrer'>Open published website →</a>{% endif %}</section>{% else %}<p>No approval requests.</p>{% endfor %}</main></body></html>""",
        rows=rows,
    )


@bp.post("/integrations/approvals/<approval_id>/decision")
def decide_approval(approval_id: str):
    identity = _require_identity()
    if identity is None:
        abort(401)
    decision = request.form.get("decision")
    if decision not in {"approve", "reject"}:
        abort(400)
    now = utcnow()
    with SessionLocal() as db:
        row = db.get(AgentApproval, approval_id)
        if row is None or as_utc(row.expires_at) <= now or row.status != "pending":
            abort(404)
        owns_project = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == row.project_request_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if owns_project is None:
            abort(403)
        row.status = "approved_pending_deployment" if decision == "approve" else "rejected"
        row.decided_at = now
        row.decision_note = "Approved by verified project owner" if decision == "approve" else "Rejected by verified project owner"
        project_id = row.project_request_id
        db.commit()
    if decision == "reject":
        flash("Publication request rejected. The website remains private.", "success")
    else:
        outcome = _deploy_approved_draft(project_id, approval_id, identity["id"])
        if outcome["status"] == "published":
            flash(f"Your website is now published: {outcome['public_url']}", "success")
        else:
            flash(outcome["message"], "warning")
    return redirect(url_for("integrations.agent_approvals"))


@bp.post("/integrations/approvals/<approval_id>/retry")
def retry_deployment(approval_id: str):
    identity = _require_identity()
    if identity is None:
        abort(401)
    with SessionLocal() as db:
        row = db.get(AgentApproval, approval_id)
        if (row is None or row.status not in {"approved_waiting_configuration", "deployment_failed"}
                or as_utc(row.expires_at) <= utcnow()):
            abort(404)
        owns_project = db.scalar(select(AgentProjectGrant.id).where(
            AgentProjectGrant.identity_id == identity["id"],
            AgentProjectGrant.project_request_id == row.project_request_id,
            AgentProjectGrant.revoked_at.is_(None),
        ))
        if owns_project is None:
            abort(403)
        project_id = row.project_request_id
    outcome = _deploy_approved_draft(project_id, approval_id, identity["id"])
    if outcome["status"] == "published":
        flash(f"Your website is now published: {outcome['public_url']}", "success")
    else:
        flash(outcome["message"], "warning")
    return redirect(url_for("integrations.agent_approvals"))


@bp.post("/integrations/internal/agent/validate")
def internal_validate_token():
    if not require_internal_secret():
        abort(403)
    raw = get_bearer_token()
    principal = validate_access_token(raw or "", expected_resource=settings.mcp_resource_url)
    if principal is None:
        abort(401)
    return jsonify({
        "active": True,
        "identity_id": principal.identity_id,
        "project_request_id": principal.project_request_id,
        "client_id": principal.client_id,
        "scopes": list(principal.scopes),
        "resource": principal.resource,
    })


@bp.get("/integrations/internal/agent/project")
def internal_get_project():
    principal = _internal_principal("projects:read")
    try:
        result = get_authorized_project(principal.project_request_id)
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_get_project", "success")
        return jsonify(result)
    except Exception as exc:
        return _internal_error(exc)


@bp.get("/integrations/internal/agent/draft")
def internal_get_draft():
    principal = _internal_principal("sites:read")
    try:
        result = get_latest_draft(principal.project_request_id)
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_get_website_draft", "success" if result else "empty")
        if result:
            result["workspace_url"] = f"{settings.site_url}/integrations/projects/{principal.project_request_id}/workspace"
            result["preview_url"] = f"{settings.site_url}/integrations/projects/{principal.project_request_id}/drafts/{result['draft_id']}/preview"
        return jsonify(result or {"status": "no_draft", "workspace_url": f"{settings.site_url}/integrations/projects/{principal.project_request_id}/workspace"})
    except Exception as exc:
        return _internal_error(exc)


@bp.post("/integrations/internal/agent/draft")
def internal_save_draft():
    principal = _internal_principal("sites:write")
    data = request.get_json(silent=True)
    try:
        result = save_website_draft(principal.project_request_id, principal.identity_id, data)
        result["workspace_url"] = f"{settings.site_url}/integrations/projects/{principal.project_request_id}/workspace"
        result["preview_url"] = f"{settings.site_url}/integrations/projects/{principal.project_request_id}/drafts/{result['draft_id']}/preview"
        result["preview_note"] = "Private, owner-authenticated live preview. This does not publish to the public domain."
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_create_website_draft", "success", {"revision": result["revision"], "checksum": result["checksum"]})
        return jsonify(result), 201
    except Exception as exc:
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_create_website_draft", "failure")
        return _internal_error(exc)


@bp.get("/integrations/internal/agent/assets")
def internal_search_assets():
    principal = _internal_principal("assets:read")
    assets = list_3d_assets(request.args.get("q", ""), request.args.get("category", ""), project_id=principal.project_request_id)
    audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_search_3d_assets", "success", {"result_count": len(assets)})
    return jsonify({"assets": assets, "count": len(assets)})


@bp.post("/integrations/internal/agent/assets/<asset_id>")
def internal_add_asset(asset_id: str):
    principal = _internal_principal("assets:write")
    try:
        result = add_3d_asset(principal.project_request_id, principal.identity_id, asset_id)
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_add_3d_asset", "success", {"asset_id": asset_id})
        return jsonify(result)
    except Exception as exc:
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_add_3d_asset", "failure", {"asset_id": asset_id})
        return _internal_error(exc)


@bp.post("/integrations/internal/agent/publish-request")
def internal_publish_request():
    principal = _internal_principal("publish:request")
    try:
        result = request_publish_approval(principal.project_request_id, principal.identity_id, principal.client_id)
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_request_publish", "pending_approval", {"approval_id": result["approval_id"]})
        return jsonify(result), 202
    except Exception as exc:
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_request_publish", "failure")
        return _internal_error(exc)


@bp.get("/integrations/internal/agent/approvals/<approval_id>")
def internal_get_approval(approval_id: str):
    principal = _internal_principal("projects:read")
    try:
        result = get_approval(principal.project_request_id, approval_id)
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_get_publish_approval", "success", {"approval_id": approval_id})
        return jsonify(result)
    except Exception as exc:
        audit_tool(principal.identity_id, principal.project_request_id, principal.client_id, "knowme_get_publish_approval", "failure", {"approval_id": approval_id})
        return _internal_error(exc)

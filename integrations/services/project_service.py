"""Project-scoped operations used only after OAuth bearer authorization."""

from __future__ import annotations

import hashlib
from datetime import timedelta

from sqlalchemy import func, select

from database import SessionLocal
from models import ProjectRequest

from ..config import settings
from ..models import AgentApproval, AgentClientConnection, AgentDeployment, AgentProjectAsset, AgentProjectGrant, AgentSketchfabAsset, AgentToolAudit, AgentWebsiteDraft
from ..services.website_validator import validate_website_files
from ..security import utcnow


class AgentOperationError(ValueError):
    pass


def _project_summary(project: ProjectRequest) -> dict:
    # Contact details, personal email, phone and budget are deliberately omitted.
    return {
        "project_request_id": project.id,
        "website_type": project.website_type,
        "website_goal": project.website_goal,
        "design_style": project.design_style,
        "layout_style": project.layout_style,
        "font_style": project.font_style,
        "animation_level": project.animation_level,
        "pages_scope": project.pages_scope,
        "preferred_domain": project.preferred_domain,
        "required_pages": project.required_pages or [],
        "features": project.features or [],
        "selected_3d_models": project.selected_3d_models or [],
        "primary_color": project.primary_color,
        "secondary_color": project.secondary_color,
        "target_audience": project.target_audience,
        "description": project.description,
        "reference_url": project.reference_url,
        "brief_created_at": project.created_at.isoformat() if project.created_at else None,
    }


def get_authorized_project(project_id: int) -> dict:
    with SessionLocal() as db:
        project = db.get(ProjectRequest, project_id)
        if project is None:
            raise AgentOperationError("The authorized project no longer exists")
        result = _project_summary(project)
        agent_assets = db.scalars(
            select(AgentProjectAsset).where(AgentProjectAsset.project_request_id == project_id)
            .order_by(AgentProjectAsset.created_at.asc())
        ).all()
        sketchfab_assets = db.scalars(
            select(AgentSketchfabAsset).where(AgentSketchfabAsset.project_request_id == project_id)
            .order_by(AgentSketchfabAsset.created_at.asc())
        ).all()
        result["agent_added_3d_models"] = [
            {"id": item.asset_id, "title": item.title, "category": item.category, "license": item.license_name}
            for item in agent_assets
        ]
        result["imported_sketchfab_models"] = [
            {"id": item.id, "title": item.title, "author": item.author_name,
             "license": item.license_name, "license_url": item.license_url,
             "source_url": item.source_url, "provider": "Sketchfab"}
            for item in sketchfab_assets
        ]
        return result


def get_latest_draft(project_id: int) -> dict | None:
    with SessionLocal() as db:
        draft = db.scalar(
            select(AgentWebsiteDraft)
            .where(AgentWebsiteDraft.project_request_id == project_id)
            .order_by(AgentWebsiteDraft.revision.desc())
            .limit(1)
        )
        if draft is None:
            return None
        return {
            "draft_id": draft.id,
            "project_request_id": draft.project_request_id,
            "revision": draft.revision,
            "html": draft.html,
            "css": draft.css,
            "js": draft.js,
            "checksum": draft.checksum,
            "status": draft.status,
            "created_at": draft.created_at.isoformat(),
        }


def save_website_draft(project_id: int, identity_id: str, files: object) -> dict:
    validated = validate_website_files(files)
    if validated is None:
        raise AgentOperationError(
            "The website draft failed KNOWME validation. Use allowed HTML elements, separate CSS/JS, and no external network code."
        )
    checksum = hashlib.sha256(
        (validated["html"] + "\0" + validated["css"] + "\0" + validated["js"]).encode("utf-8")
    ).hexdigest()
    with SessionLocal() as db:
        project = db.scalar(select(ProjectRequest).where(ProjectRequest.id == project_id).with_for_update())
        if project is None:
            raise AgentOperationError("The project no longer exists")
        max_revision = db.scalar(
            select(func.max(AgentWebsiteDraft.revision)).where(AgentWebsiteDraft.project_request_id == project_id)
        ) or 0
        row = AgentWebsiteDraft(
            project_request_id=project_id,
            created_by_identity_id=identity_id,
            revision=int(max_revision) + 1,
            html=validated["html"],
            css=validated["css"],
            js=validated["js"],
            checksum=checksum,
            status="draft",
        )
        db.add(row)
        db.flush()
        result = {
            "draft_id": row.id,
            "project_request_id": project_id,
            "revision": row.revision,
            "checksum": checksum,
            "status": "draft_saved",
            "validation": "passed",
        }
        db.commit()
        return result


def list_3d_assets(query: str = "", category: str = "", project_id: int | None = None) -> list[dict]:
    query_l = str(query or "").strip().lower()[:100]
    category_l = str(category or "").strip().lower()[:60]
    assets = []
    for item in settings.asset_catalog:
        haystack = " ".join((item.get("title", ""), item.get("description", ""), item.get("category", ""))).lower()
        if query_l and query_l not in haystack:
            continue
        if category_l and category_l != str(item.get("category", "")).lower():
            continue
        assets.append({key: value for key, value in item.items() if key != "file"} | {
            "asset_path": f"/static/{item['file']}", "provider": "knowme", "imported": True,
        })
    if project_id is not None:
        with SessionLocal() as db:
            imported = db.scalars(select(AgentSketchfabAsset).where(
                AgentSketchfabAsset.project_request_id == project_id,
            ).order_by(AgentSketchfabAsset.created_at.desc()).limit(100)).all()
            for item in imported:
                haystack = " ".join((item.title, item.author_name, "sketchfab", item.license_name)).lower()
                if query_l and query_l not in haystack:
                    continue
                if category_l and category_l not in {"sketchfab", "model", "3d"}:
                    continue
                assets.append({
                    "id": item.id, "title": item.title, "category": "sketchfab",
                    "description": f"Imported from Sketchfab by the project owner. Creator: {item.author_name}.",
                    "license": item.license_name, "license_url": item.license_url,
                    "source_url": item.source_url, "author": item.author_name,
                    "provider": "sketchfab", "imported": True,
                    "requires_owner_import": False,
                })
    return assets[:50]


def add_3d_asset(project_id: int, identity_id: str, asset_id: str) -> dict:
    asset = next((item for item in settings.asset_catalog if item["id"] == asset_id), None)
    with SessionLocal() as db:
        if db.get(ProjectRequest, project_id) is None:
            raise AgentOperationError("The project no longer exists")
        if asset is None:
            sketchfab = db.get(AgentSketchfabAsset, asset_id)
            if sketchfab is None or sketchfab.project_request_id != project_id:
                raise AgentOperationError("This model has not been imported into this project by its owner")
            asset = {
                "id": sketchfab.id, "title": sketchfab.title, "category": "sketchfab",
                "license": sketchfab.license_name,
            }
        existing = db.scalar(select(AgentProjectAsset).where(
            AgentProjectAsset.project_request_id == project_id,
            AgentProjectAsset.asset_id == asset_id,
        ))
        count = db.scalar(select(func.count()).select_from(AgentProjectAsset).where(
            AgentProjectAsset.project_request_id == project_id,
        )) or 0
        if existing is not None:
            return {"asset_id": asset_id, "status": "already_attached", "selected_count": int(count)}
        if count >= 12:
            raise AgentOperationError("A maximum of 12 agent-selected 3D assets can be attached to one project")
        db.add(AgentProjectAsset(
            project_request_id=project_id,
            asset_id=asset["id"],
            title=asset["title"],
            category=asset.get("category", "other"),
            license_name=asset["license"],
            added_by_identity_id=identity_id,
        ))
        db.commit()
        return {"asset_id": asset_id, "title": asset["title"], "license": asset["license"],
                "status": "attached", "selected_count": int(count) + 1,
                "preview_placeholder": f'<div data-knowme-3d-asset="{asset_id}"></div>'}


def request_publish_approval(project_id: int, identity_id: str, client_id: str) -> dict:
    now = utcnow()
    with SessionLocal() as db:
        draft = db.scalar(
            select(AgentWebsiteDraft)
            .where(AgentWebsiteDraft.project_request_id == project_id)
            .order_by(AgentWebsiteDraft.revision.desc())
            .limit(1)
        )
        if draft is None:
            raise AgentOperationError("Create and validate a website draft before requesting publication")
        approval = AgentApproval(
            project_request_id=project_id,
            draft_id=draft.id,
            requested_by_identity_id=identity_id,
            action="publish_website_draft",
            status="pending",
            payload={"draft_revision": draft.revision, "checksum": draft.checksum},
            expires_at=now + timedelta(days=7),
        )
        db.add(approval)
        db.flush()
        result = {
            "approval_id": approval.id,
            "project_request_id": project_id,
            "draft_revision": draft.revision,
            "status": "pending_user_approval",
            "deployment_performed": False,
            "message": "The request is waiting for the project owner's explicit approval. After approval KNOWME validates and deploys the static website to the configured production host.",
        }
        db.commit()
        return result


def get_approval(project_id: int, approval_id: str) -> dict:
    with SessionLocal() as db:
        row = db.scalar(select(AgentApproval).where(
            AgentApproval.id == approval_id,
            AgentApproval.project_request_id == project_id,
        ))
        if row is None:
            raise AgentOperationError("Approval request was not found")
        deployment = db.scalar(select(AgentDeployment).where(
            AgentDeployment.project_request_id == project_id,
            AgentDeployment.draft_id == row.draft_id,
        )) if row.draft_id else None
        return {
            "approval_id": row.id,
            "status": row.status,
            "action": row.action,
            "created_at": row.created_at.isoformat(),
            "expires_at": row.expires_at.isoformat(),
            "decided_at": row.decided_at.isoformat() if row.decided_at else None,
            "decision_note": row.decision_note,
            "deployment_performed": bool(deployment and deployment.status == "published"),
            "deployment_status": deployment.status if deployment else "not_started",
            "public_url": deployment.public_url if deployment and deployment.public_url else None,
            "deployment_id": deployment.id if deployment else None,
            "revision": deployment.revision if deployment else (row.payload or {}).get("draft_revision"),
        }


def audit_tool(identity_id: str, project_id: int, client_id: str, tool_name: str, status: str, details: dict | None = None) -> None:
    with SessionLocal() as db:
        db.add(AgentToolAudit(
            identity_id=identity_id,
            project_request_id=project_id,
            client_id=client_id,
            tool_name=tool_name[:100],
            status=status[:24],
            details=details or {},
        ))
        # A token proves authorization, but only an authenticated MCP tool call
        # proves the client has connected successfully. Internal profiles use
        # a non-OAuth client label and deliberately do not create this record.
        if client_id and not client_id.startswith("internal:") and status in {"success", "empty", "pending_approval"}:
            connection = db.scalar(select(AgentClientConnection).where(
                AgentClientConnection.identity_id == identity_id,
                AgentClientConnection.client_id == client_id,
                AgentClientConnection.project_request_id == project_id,
            ).with_for_update())
            if connection is None:
                connection = AgentClientConnection(
                    identity_id=identity_id,
                    client_id=client_id,
                    project_request_id=project_id,
                )
                db.add(connection)
            connection.last_successful_at = utcnow()
            connection.last_error_at = None
            connection.revoked_at = None
        elif client_id and not client_id.startswith("internal:") and status == "failure":
            connection = db.scalar(select(AgentClientConnection).where(
                AgentClientConnection.identity_id == identity_id,
                AgentClientConnection.client_id == client_id,
                AgentClientConnection.project_request_id == project_id,
                AgentClientConnection.revoked_at.is_(None),
            ).with_for_update())
            if connection is not None:
                connection.last_error_at = utcnow()
        db.commit()

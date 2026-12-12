-- Additive server-backed Start Project drafts and immutable successful versions.
-- Review and apply manually as an additive SQL migration after staging validation and backup.
-- Owner values are application HMACs; no IP address is used as ownership.

CREATE TABLE IF NOT EXISTS start_project_drafts (
    id VARCHAR(36) PRIMARY KEY,
    owner_hash VARCHAR(64) NOT NULL,
    title VARCHAR(120) NOT NULL DEFAULT 'Untitled website',
    description TEXT NOT NULL DEFAULT '',
    project_context JSON NOT NULL DEFAULT '{}',
    design JSON NOT NULL DEFAULT '{}',
    project_memory JSON NOT NULL DEFAULT '{}',
    validation JSON NOT NULL DEFAULT '{}',
    recovery_components JSON NOT NULL DEFAULT '{}',
    generation_stage VARCHAR(24) NOT NULL DEFAULT 'ready',
    html TEXT NOT NULL,
    css TEXT NOT NULL,
    js TEXT NOT NULL DEFAULT '',
    current_revision INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_start_project_draft_revision_nonnegative CHECK (current_revision >= 0)
);

CREATE INDEX IF NOT EXISTS ix_start_project_drafts_owner_updated
    ON start_project_drafts (owner_hash, updated_at);

CREATE TABLE IF NOT EXISTS start_project_draft_versions (
    id VARCHAR(36) PRIMARY KEY,
    draft_id VARCHAR(36) NOT NULL REFERENCES start_project_drafts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    title VARCHAR(120) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    project_context JSON NOT NULL DEFAULT '{}',
    design JSON NOT NULL DEFAULT '{}',
    project_memory JSON NOT NULL DEFAULT '{}',
    validation JSON NOT NULL DEFAULT '{}',
    recovery_components JSON NOT NULL DEFAULT '{}',
    generation_stage VARCHAR(24) NOT NULL DEFAULT 'ready',
    html TEXT NOT NULL,
    css TEXT NOT NULL,
    js TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT uq_start_project_draft_version_revision UNIQUE (draft_id, revision),
    CONSTRAINT ck_start_project_draft_version_positive CHECK (revision > 0)
);

CREATE INDEX IF NOT EXISTS ix_start_project_draft_versions_draft_created
    ON start_project_draft_versions (draft_id, created_at);

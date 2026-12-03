ALTER TABLE project_requests ADD COLUMN IF NOT EXISTS ai_blueprint JSON NOT NULL DEFAULT '{}'::json;

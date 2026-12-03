-- Run once against the PostgreSQL database used by KNOWME Studio.
ALTER TABLE project_requests
ADD COLUMN IF NOT EXISTS reference_images JSON NOT NULL DEFAULT '[]'::json;

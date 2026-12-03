-- Run once against the local SQLite database used by KNOWME Studio.
ALTER TABLE project_requests
ADD COLUMN reference_images JSON NOT NULL DEFAULT '[]';

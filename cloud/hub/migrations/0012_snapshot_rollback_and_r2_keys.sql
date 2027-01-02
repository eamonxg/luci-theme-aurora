ALTER TABLE configs ADD COLUMN approved_payload TEXT;
ALTER TABLE configs ADD COLUMN approved_content_hash TEXT;
ALTER TABLE assets ADD COLUMN approved_source_sha256 TEXT;
ALTER TABLE assets ADD COLUMN pending_r2_key TEXT;
ALTER TABLE assets ADD COLUMN approved_r2_key TEXT;
ALTER TABLE drafts ADD COLUMN uploaded TEXT;

CREATE TABLE IF NOT EXISTS r2_cleanup_queue (
  r2_key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

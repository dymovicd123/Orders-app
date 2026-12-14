-- Private object metadata; no media bytes in D1.
CREATE TABLE IF NOT EXISTS crm_media_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), budget_bytes INTEGER NOT NULL DEFAULT 10000000000,
 hard_limit INTEGER NOT NULL DEFAULT 1 CHECK(hard_limit IN (0,1)), retention_days INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO crm_media_policy(id) VALUES(1);
CREATE TABLE IF NOT EXISTS crm_media_files (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES crm_conversations(id),
 actor_id INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('image','video','audio','document')),
 bytes INTEGER NOT NULL CHECK(bytes>0), sha256 TEXT NOT NULL, object_key TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('uploading','ready','deleting','deleted','failed')),
 created_at TEXT NOT NULL, deleted_at TEXT, deleted_by INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_media_active_hash ON crm_media_files(conversation_id,sha256,mime,bytes) WHERE state IN ('uploading','ready','deleting');
CREATE INDEX IF NOT EXISTS idx_crm_media_state_size ON crm_media_files(state,bytes DESC);
CREATE INDEX IF NOT EXISTS idx_crm_media_thread ON crm_media_files(conversation_id,created_at DESC);
CREATE TABLE IF NOT EXISTS crm_media_links (
 message_id TEXT PRIMARY KEY REFERENCES crm_messages(id), file_id TEXT NOT NULL REFERENCES crm_media_files(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_media_links_file ON crm_media_links(file_id);

-- CRM only; no ERP permissions are changed.
CREATE TABLE IF NOT EXISTS crm_manager_permissions (
 user_id INTEGER PRIMARY KEY, mask INTEGER NOT NULL CHECK(mask BETWEEN 0 AND 31),
 revision INTEGER NOT NULL CHECK(revision>0), actor_id INTEGER NOT NULL,
 actor_name TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_permission_events (
 user_id INTEGER NOT NULL, revision INTEGER NOT NULL, previous_mask INTEGER NOT NULL,
 mask INTEGER NOT NULL, actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(user_id,revision)
);
CREATE TRIGGER IF NOT EXISTS crm_permission_created AFTER INSERT ON crm_manager_permissions BEGIN
 INSERT INTO crm_permission_events VALUES(NEW.user_id,NEW.revision,31,NEW.mask,NEW.actor_id,NEW.actor_name,NEW.updated_at);
END;
CREATE TRIGGER IF NOT EXISTS crm_permission_changed AFTER UPDATE ON crm_manager_permissions WHEN NEW.revision=OLD.revision+1 BEGIN
 INSERT INTO crm_permission_events VALUES(NEW.user_id,NEW.revision,OLD.mask,NEW.mask,NEW.actor_id,NEW.actor_name,NEW.updated_at);
END;
CREATE TABLE IF NOT EXISTS crm_notification_reads (
 user_id INTEGER NOT NULL, notification_key TEXT NOT NULL, read_at TEXT NOT NULL,
 PRIMARY KEY(user_id,notification_key)
);
CREATE INDEX IF NOT EXISTS idx_crm_events_assignment ON crm_events(lead_id,created_at DESC,id DESC) WHERE to_owner IS NOT NULL AND (kind='created' OR (kind='changed' AND from_owner IS NOT to_owner));
CREATE INDEX IF NOT EXISTS idx_crm_messages_delivery_alert ON crm_messages(conversation_id,seq DESC) WHERE direction='out' AND merged_into_id IS NULL AND status IN ('failed','uncertain');

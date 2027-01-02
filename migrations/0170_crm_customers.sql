ALTER TABLE crm_leads ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1) AND (archived=0 OR stage IN ('won','lost')));
CREATE TABLE IF NOT EXISTS crm_customer_contacts(
 contact_id TEXT PRIMARY KEY REFERENCES crm_contacts(id),
 customer_id INTEGER NOT NULL,
 link_id TEXT NOT NULL UNIQUE,
 actor_id INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 unlinked_by INTEGER, unlinked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_crm_customer_contacts ON crm_customer_contacts(customer_id,contact_id);
CREATE TABLE IF NOT EXISTS crm_customer_log(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, contact_id TEXT NOT NULL, customer_id INTEGER NOT NULL,
 link_id TEXT NOT NULL, actor_id INTEGER NOT NULL, created_at TEXT NOT NULL, action TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS crm_customer_linked AFTER INSERT ON crm_customer_contacts BEGIN
 INSERT INTO crm_customer_log(contact_id,customer_id,link_id,actor_id,created_at,action)
 VALUES(NEW.contact_id,NEW.customer_id,NEW.link_id,NEW.actor_id,NEW.created_at,'link');
END;
CREATE TRIGGER IF NOT EXISTS crm_customer_unlink AFTER UPDATE OF unlinked_by ON crm_customer_contacts WHEN NEW.unlinked_by IS NOT NULL BEGIN
 INSERT INTO crm_customer_log(contact_id,customer_id,link_id,actor_id,created_at,action)
 VALUES(OLD.contact_id,OLD.customer_id,OLD.link_id,NEW.unlinked_by,NEW.unlinked_at,'unlink');
 DELETE FROM crm_customer_contacts WHERE contact_id=OLD.contact_id;
END;
CREATE TRIGGER IF NOT EXISTS crm_archive_log AFTER UPDATE OF archived ON crm_leads WHEN NEW.archived<>OLD.archived BEGIN
 INSERT INTO crm_events(id,lead_id,kind,actor_id,actor_name,body,created_at)
 VALUES(NEW.id||':archive:'||NEW.revision,NEW.id,'note',NEW.actor_id,NEW.actor_name,
 CASE WHEN NEW.archived=1 THEN 'Сделка перенесена в архив' ELSE 'Сделка возвращена из архива' END,NEW.updated_at);
END;

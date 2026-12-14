-- Additive CRM-only schema. No changes to orders, leads, customers, finance or inventory.
CREATE TABLE IF NOT EXISTS crm_leads (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
 source TEXT NOT NULL CHECK(source IN ('manual','whatsapp','instagram','telegram','phone','other')),
 stage TEXT NOT NULL DEFAULT 'new' CHECK(stage IN ('new','working','contacted','offer','decision','won','lost')),
 owner_user_id INTEGER, search_text TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '', next_action TEXT NOT NULL DEFAULT '',
 due_date TEXT NOT NULL DEFAULT '', loss_reason TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_leads_owner_stage_updated ON crm_leads(owner_user_id,stage,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_stage_updated ON crm_leads(stage,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_owner_due ON crm_leads(owner_user_id,due_date);
CREATE TABLE IF NOT EXISTS crm_events (
 id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES crm_leads(id) ON DELETE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('created','changed','note')),
 actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
 from_stage TEXT, to_stage TEXT, from_owner INTEGER, to_owner INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_events_lead_date ON crm_events(lead_id,created_at DESC,id);
CREATE TRIGGER IF NOT EXISTS crm_lead_created AFTER INSERT ON crm_leads BEGIN
 INSERT INTO crm_events(id,lead_id,kind,actor_id,actor_name,to_stage,to_owner,created_at)
 VALUES(NEW.id||':1',NEW.id,'created',NEW.actor_id,NEW.actor_name,NEW.stage,NEW.owner_user_id,NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS crm_lead_changed AFTER UPDATE ON crm_leads WHEN NEW.revision=OLD.revision+1 BEGIN
 INSERT INTO crm_events(id,lead_id,kind,actor_id,actor_name,from_stage,to_stage,from_owner,to_owner,created_at)
 VALUES(NEW.id||':'||NEW.revision,NEW.id,'changed',NEW.actor_id,NEW.actor_name,OLD.stage,NEW.stage,OLD.owner_user_id,NEW.owner_user_id,NEW.updated_at);
END;

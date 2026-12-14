-- Additive CRM-only tasks and immutable task history.
CREATE TABLE IF NOT EXISTS crm_tasks (
 id TEXT PRIMARY KEY,
 lead_id TEXT NOT NULL REFERENCES crm_leads(id) ON DELETE RESTRICT,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 250),
 due_date TEXT NOT NULL CHECK(length(due_date)=10),
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','done')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT,
 creator_id INTEGER NOT NULL, actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL,
 CHECK((state='done' AND completed_at IS NOT NULL) OR (state='open' AND completed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_lead_state_due ON crm_tasks(lead_id,state,due_date,id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_state_due ON crm_tasks(state,due_date,id);
CREATE TABLE IF NOT EXISTS crm_task_events (
 task_id TEXT NOT NULL REFERENCES crm_tasks(id) ON DELETE RESTRICT,
 revision INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('created','completed','reopened','edited')),
 actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL,
 title TEXT NOT NULL, due_date TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(task_id,revision)
);
CREATE TRIGGER IF NOT EXISTS crm_task_created AFTER INSERT ON crm_tasks BEGIN
 INSERT INTO crm_task_events VALUES(NEW.id,NEW.revision,'created',NEW.actor_id,NEW.actor_name,NEW.title,NEW.due_date,NEW.state,NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS crm_task_changed AFTER UPDATE ON crm_tasks WHEN NEW.revision=OLD.revision+1 BEGIN
 INSERT INTO crm_task_events VALUES(NEW.id,NEW.revision,CASE WHEN OLD.state<>NEW.state THEN CASE NEW.state WHEN 'done' THEN 'completed' ELSE 'reopened' END ELSE 'edited' END,NEW.actor_id,NEW.actor_name,NEW.title,NEW.due_date,NEW.state,NEW.updated_at);
END;

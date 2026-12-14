-- CRM only; keep semantic stage IDs and all historic lead events unchanged.
CREATE TABLE IF NOT EXISTS crm_pipeline_settings(
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>0),
 stages_json TEXT NOT NULL CHECK(json_valid(stages_json)),
 updated_at TEXT NOT NULL, actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL
);
INSERT INTO crm_pipeline_settings(id,revision,stages_json,updated_at,actor_id,actor_name)
 VALUES(1,1,'[["new","Новый лид"],["working","В работе"],["contacted","Контакт установлен"],["offer","Предложение"],["decision","Ожидает решения"],["won","Успешно"],["lost","Не состоялось"]]','1970-01-01T00:00:00.000Z',0,'Система')
 ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS crm_pipeline_events(
 revision INTEGER PRIMARY KEY, stages_json TEXT NOT NULL CHECK(json_valid(stages_json)), previous_json TEXT NOT NULL CHECK(json_valid(previous_json)),
 created_at TEXT NOT NULL, actor_id INTEGER NOT NULL, actor_name TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS crm_pipeline_changed AFTER UPDATE ON crm_pipeline_settings WHEN NEW.revision=OLD.revision+1 BEGIN
 INSERT INTO crm_pipeline_events VALUES(NEW.revision,NEW.stages_json,OLD.stages_json,NEW.updated_at,NEW.actor_id,NEW.actor_name);
END;

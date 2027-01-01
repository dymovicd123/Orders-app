-- Additive. Existing deals and inbound leads stay in the original pipeline.
ALTER TABLE crm_leads ADD COLUMN pipeline_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE crm_leads ADD COLUMN custom_stage TEXT;
CREATE INDEX IF NOT EXISTS idx_crm_pipeline_board ON crm_leads(pipeline_id,stage,updated_at DESC,id);
CREATE TABLE IF NOT EXISTS crm_position_events(
 event_id TEXT PRIMARY KEY,
 from_pipeline TEXT, to_pipeline TEXT NOT NULL,
 from_stage TEXT, to_stage TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS crm_position_created AFTER INSERT ON crm_leads
WHEN NEW.pipeline_id <> 'default' BEGIN
 INSERT INTO crm_position_events VALUES(NEW.id||':1',NULL,NEW.pipeline_id,NULL,COALESCE(NEW.custom_stage,NEW.stage));
END;
CREATE TRIGGER IF NOT EXISTS crm_position_changed AFTER UPDATE ON crm_leads
WHEN NEW.revision=OLD.revision+1 AND
 (NEW.pipeline_id<>OLD.pipeline_id OR NEW.custom_stage IS NOT OLD.custom_stage OR NEW.stage<>OLD.stage)
BEGIN
 INSERT INTO crm_position_events VALUES(NEW.id||':'||NEW.revision,OLD.pipeline_id,NEW.pipeline_id,
 COALESCE(OLD.custom_stage,OLD.stage),COALESCE(NEW.custom_stage,NEW.stage));
END;

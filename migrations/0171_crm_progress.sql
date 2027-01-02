-- Resolve both generations of pipeline configuration. Keep hidden stages for history only.
CREATE VIEW IF NOT EXISTS crm_progress_stages AS
 SELECT json_extract(p.value,'$.id') AS pipeline_id,json_extract(s.value,'$[0]') AS stage,
 json_extract(s.value,'$[1]') AS label,s.key AS position,
 NOT EXISTS(SELECT 1 FROM json_each(p.value,'$.hidden') h WHERE h.value=json_extract(s.value,'$[0]')) AS visible
 FROM crm_pipeline_settings cfg,
 json_each(CASE WHEN json_type(cfg.stages_json)='array'
  THEN json_array(json_object('id','default','stages',json(cfg.stages_json)))
  ELSE json_extract(cfg.stages_json,'$.pipelines') END) p,json_each(p.value,'$.stages') s
 WHERE cfg.id=1 AND COALESCE(json_extract(p.value,'$.archived'),0)=0;
CREATE VIEW IF NOT EXISTS crm_stage_limits AS
 SELECT r.pipeline_id,s.stage,s.label,json_extract(j.value,'$.hours') AS hours
 FROM crm_enabled_rules r,json_each(r.settings,'$.limits') j
 JOIN crm_progress_stages s ON s.pipeline_id=r.pipeline_id AND s.stage=json_extract(j.value,'$.stage')
 WHERE s.visible=1 AND s.stage NOT IN ('won','lost');
-- The most recent position event starts the clock, including re-entry and pipeline changes.
CREATE VIEW IF NOT EXISTS crm_stage_clock AS
 SELECT l.id,l.pipeline_id,COALESCE(l.custom_stage,l.stage) AS stage,
 COALESCE(e.created_at,l.created_at) AS entered,COALESCE(e.id,l.id) AS entry
 FROM crm_leads l LEFT JOIN crm_events e ON e.id=(
  SELECT v.id FROM crm_events v WHERE v.lead_id=l.id AND v.kind='changed'
   AND (v.from_stage IS NOT v.to_stage OR EXISTS(SELECT 1 FROM crm_position_events p WHERE p.event_id=v.id))
  ORDER BY v.created_at DESC,v.rowid DESC LIMIT 1
 );
CREATE TABLE IF NOT EXISTS crm_progress_log(
 lead_id TEXT NOT NULL REFERENCES crm_leads(id),kind TEXT NOT NULL CHECK(kind IN ('reply','order')),
 pipeline_id TEXT NOT NULL,target TEXT NOT NULL,rule_revision INTEGER NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(lead_id,kind)
);
CREATE VIEW IF NOT EXISTS crm_progress_targets AS
 SELECT l.id AS lead_id,r.pipeline_id,r.revision,d.stage AS target,k.kind
 FROM crm_leads l JOIN crm_enabled_rules r ON r.pipeline_id=l.pipeline_id
 JOIN (SELECT 'reply' AS kind UNION ALL SELECT 'order') k
 JOIN crm_progress_stages d ON d.pipeline_id=l.pipeline_id AND d.stage=json_extract(r.settings,'$.'||k.kind||'Stage')
 JOIN crm_progress_stages s ON s.pipeline_id=l.pipeline_id AND s.stage=COALESCE(l.custom_stage,l.stage)
 WHERE l.stage NOT IN ('won','lost') AND s.visible=1 AND d.visible=1 AND d.position>s.position AND d.stage<>'lost'
 AND (k.kind='order' OR (s.stage='new' AND d.stage<>'won'))
 AND NOT EXISTS(SELECT 1 FROM crm_progress_log g WHERE g.lead_id=l.id AND g.kind=k.kind);
CREATE TRIGGER IF NOT EXISTS crm_progress_apply AFTER INSERT ON crm_progress_log BEGIN
 UPDATE crm_leads SET stage=CASE WHEN substr(NEW.target,1,2)='s_' THEN 'working' ELSE NEW.target END,
 custom_stage=CASE WHEN substr(NEW.target,1,2)='s_' THEN NEW.target END,
 next_action=CASE WHEN NEW.target='won' THEN '' ELSE next_action END,
 due_date=CASE WHEN NEW.target='won' THEN '' ELSE due_date END,
 revision=revision+1,updated_at=NEW.created_at,actor_id=0,
 actor_name=CASE NEW.kind WHEN 'reply' THEN 'Автоматизация · ответ' ELSE 'Автоматизация · заказ' END
 WHERE id=NEW.lead_id AND pipeline_id=NEW.pipeline_id AND stage NOT IN ('won','lost');
END;
CREATE TRIGGER IF NOT EXISTS crm_progress_order AFTER INSERT ON crm_order_links BEGIN
 INSERT INTO crm_progress_log(lead_id,kind,pipeline_id,target,rule_revision,created_at)
 SELECT lead_id,kind,pipeline_id,target,revision,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM crm_progress_targets WHERE lead_id=NEW.lead_id AND kind='order';
END;
CREATE VIEW IF NOT EXISTS crm_reply_targets AS
 SELECT m.seq,t.* FROM crm_messages m JOIN crm_conversations c ON c.id=m.conversation_id
 JOIN crm_progress_targets t ON t.lead_id=c.lead_id AND t.kind='reply'
 JOIN crm_leads l ON l.id=c.lead_id
 WHERE m.direction='out' AND m.merged_into_id IS NULL AND m.status IN ('sent','delivered','read')
 AND m.occurred_at>=l.created_at AND EXISTS(
 SELECT 1 FROM crm_messages i WHERE i.conversation_id=m.conversation_id AND i.direction='in'
 AND i.merged_into_id IS NULL AND (i.occurred_at,i.seq)<(m.occurred_at,m.seq));
CREATE TRIGGER IF NOT EXISTS crm_progress_sent AFTER INSERT ON crm_messages
WHEN NEW.direction='out' AND NEW.status IN ('sent','delivered','read') BEGIN
 INSERT INTO crm_progress_log(lead_id,kind,pipeline_id,target,rule_revision,created_at)
 SELECT lead_id,kind,pipeline_id,target,revision,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM crm_reply_targets WHERE seq=NEW.seq;
END;
CREATE TRIGGER IF NOT EXISTS crm_progress_confirmed AFTER UPDATE OF status ON crm_messages
WHEN NEW.direction='out' AND OLD.status NOT IN ('sent','delivered','read') AND NEW.status IN ('sent','delivered','read') BEGIN
 INSERT INTO crm_progress_log(lead_id,kind,pipeline_id,target,rule_revision,created_at)
 SELECT lead_id,kind,pipeline_id,target,revision,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM crm_reply_targets WHERE seq=NEW.seq;
END;
CREATE TRIGGER IF NOT EXISTS crm_initial_task AFTER INSERT ON crm_leads WHEN NEW.stage='new' BEGIN
 INSERT INTO crm_tasks(id,lead_id,title,due_date,created_at,updated_at,creator_id,actor_id,actor_name)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
 NEW.id,json_extract(j.value,'$.title'),date(NEW.created_at,'+5 hours','+'||json_extract(j.value,'$.days')||' days'),
 NEW.created_at,NEW.created_at,0,0,'Автоматизация'
 FROM crm_enabled_rules r,json_each(r.settings,'$.tasks') j
 WHERE r.pipeline_id=NEW.pipeline_id AND json_extract(j.value,'$.stage')='new';
END;

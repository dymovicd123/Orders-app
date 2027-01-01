-- No backfill. Only new records explicitly submitted for routing participate.
ALTER TABLE crm_leads ADD COLUMN auto_route INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS crm_rules (
 pipeline_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, settings TEXT NOT NULL CHECK(json_valid(settings)),
 actor_id INTEGER NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_rule_history (
 pipeline_id TEXT NOT NULL, revision INTEGER NOT NULL, settings TEXT NOT NULL,
 actor_id INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(pipeline_id,revision)
);
CREATE TRIGGER IF NOT EXISTS crm_rules_created AFTER INSERT ON crm_rules BEGIN
 INSERT INTO crm_rule_history VALUES(NEW.pipeline_id,NEW.revision,NEW.settings,NEW.actor_id,NEW.updated_at);
END;
CREATE TRIGGER IF NOT EXISTS crm_rules_changed AFTER UPDATE ON crm_rules BEGIN
 INSERT INTO crm_rule_history VALUES(NEW.pipeline_id,NEW.revision,NEW.settings,NEW.actor_id,NEW.updated_at);
END;
CREATE VIEW IF NOT EXISTS crm_enabled_rules AS
 SELECT r.* FROM crm_rules r JOIN crm_pipeline_settings p ON p.id=1
 WHERE (r.pipeline_id='default' OR EXISTS(
  SELECT 1 FROM json_each(p.stages_json,'$.pipelines') j
  WHERE json_extract(j.value,'$.id')=r.pipeline_id AND json_extract(j.value,'$.archived')=0
 ));
CREATE TABLE IF NOT EXISTS crm_routing_log (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT UNIQUE NOT NULL REFERENCES crm_leads(id),
 pipeline_id TEXT NOT NULL, revision INTEGER NOT NULL, owner_id INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_rotation ON crm_routing_log(pipeline_id,owner_id,seq DESC);
-- Selection, rotation and owner history are one atomic write even for concurrent requests.
CREATE TRIGGER IF NOT EXISTS crm_route_created AFTER INSERT ON crm_leads
WHEN NEW.auto_route=1 AND NEW.owner_user_id IS NULL AND NEW.stage='new' BEGIN
 INSERT INTO crm_routing_log(lead_id,pipeline_id,revision,owner_id,created_at)
 SELECT NEW.id,r.pipeline_id,r.revision,(
  SELECT u.id FROM json_each(r.settings,'$.members') j
   JOIN app_users u ON u.id=j.value JOIN managers m ON m.id=u.manager_id
   LEFT JOIN crm_manager_permissions perm ON perm.user_id=u.id
   LEFT JOIN team_timesheet t ON t.manager_id=m.id AND t.work_date=date(NEW.created_at,'+5 hours')
   LEFT JOIN team_attendance_marks a ON a.manager_id=m.id AND a.work_date=date(NEW.created_at,'+5 hours')
  WHERE u.is_active=1 AND u.role='manager' AND m.role='Менеджер' AND m.is_active=1
   AND (COALESCE(perm.mask,31) & 16)<>0
   AND (json_extract(r.settings,'$.schedule')=0 OR (
    t.manager_id IS NOT NULL AND COALESCE(a.status,'present')='present'
    AND strftime('%H:%M',NEW.created_at,'+5 hours')<COALESCE(NULLIF(t.work_until,''),'24:00')
    AND strftime('%H:%M',NEW.created_at,'+5 hours')<COALESCE(NULLIF(a.finished_at,''),'24:00')))
  ORDER BY CASE WHEN (SELECT json_extract(settings,'$.mode') FROM crm_rules WHERE pipeline_id=NEW.pipeline_id)='load'
   THEN (SELECT count(*) FROM crm_leads l WHERE l.owner_user_id=u.id AND l.stage NOT IN ('won','lost')) ELSE 0 END,
   COALESCE((SELECT MAX(seq) FROM crm_routing_log h WHERE h.pipeline_id=NEW.pipeline_id AND h.owner_id=u.id),0),j.key LIMIT 1
 ),NEW.created_at FROM crm_enabled_rules r WHERE r.pipeline_id=NEW.pipeline_id AND json_extract(r.settings,'$.mode')<>'manual';
 UPDATE crm_leads SET owner_user_id=(SELECT owner_id FROM crm_routing_log WHERE lead_id=NEW.id),
  revision=revision+1,actor_id=0,actor_name='Автораспределение'
 WHERE id=NEW.id AND EXISTS(SELECT 1 FROM crm_routing_log WHERE lead_id=NEW.id AND owner_id IS NOT NULL);
END;
-- A single stage entry emits one task. Editing other fields or reassigning does not repeat it.
CREATE TRIGGER IF NOT EXISTS crm_stage_task AFTER UPDATE OF pipeline_id,custom_stage,stage ON crm_leads
WHEN NEW.stage NOT IN ('won','lost') AND (NEW.pipeline_id<>OLD.pipeline_id OR NEW.stage<>OLD.stage OR NEW.custom_stage IS NOT OLD.custom_stage) BEGIN
 INSERT INTO crm_tasks(id,lead_id,title,due_date,created_at,updated_at,creator_id,actor_id,actor_name)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
  NEW.id,json_extract(j.value,'$.title'),date(NEW.updated_at,'+5 hours','+'||json_extract(j.value,'$.days')||' days'),
  NEW.updated_at,NEW.updated_at,0,0,'Автоматизация'
 FROM crm_enabled_rules r,json_each(r.settings,'$.tasks') j
 WHERE r.pipeline_id=NEW.pipeline_id AND json_extract(j.value,'$.stage')=COALESCE(NEW.custom_stage,NEW.stage);
END;
CREATE INDEX IF NOT EXISTS idx_crm_contact_threads ON crm_conversations(account_id,contact_id,lead_id);
-- Only a genuinely inserted inbound event can open a deal. Never move a linked conversation.
CREATE TRIGGER IF NOT EXISTS crm_route_inbound AFTER INSERT ON crm_messages
WHEN NEW.direction='in' AND NEW.origin='provider' AND NEW.merged_into_id IS NULL
 AND EXISTS(SELECT 1 FROM crm_conversations WHERE id=NEW.conversation_id AND lead_id IS NULL)
 AND EXISTS(SELECT 1 FROM crm_enabled_rules r,json_each(r.settings,'$.accounts') j WHERE j.value=NEW.account_id)
BEGIN
 UPDATE crm_conversations SET lead_id=(
  SELECT MIN(l.id) FROM crm_conversations c JOIN crm_leads l ON l.id=c.lead_id
  WHERE c.contact_id=crm_conversations.contact_id AND c.account_id=NEW.account_id
   AND l.stage NOT IN ('won','lost') HAVING count(DISTINCT l.id)=1
 ) WHERE id=NEW.conversation_id AND lead_id IS NULL;
 INSERT INTO crm_leads(id,name,search_text,source,created_at,updated_at,actor_id,actor_name,pipeline_id,auto_route)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
  p.name,p.search_text,a.channel,NEW.created_at,NEW.created_at,0,'Входящее сообщение',r.pipeline_id,1
 FROM crm_conversations c JOIN crm_contacts p ON p.id=c.contact_id JOIN crm_channel_accounts a ON a.id=c.account_id
 JOIN crm_enabled_rules r JOIN json_each(r.settings,'$.accounts') j ON j.value=a.id
 WHERE c.id=NEW.conversation_id AND c.lead_id IS NULL AND a.state='connected'
 AND NOT EXISTS(SELECT 1 FROM crm_conversations x JOIN crm_leads l ON l.id=x.lead_id
  WHERE x.contact_id=c.contact_id AND x.account_id=c.account_id AND l.stage NOT IN ('won','lost'))
 LIMIT 1;
 -- SQLite restores the outer insert rowid and change count after nested triggers return.
 UPDATE crm_conversations SET lead_id=(SELECT id FROM crm_leads WHERE rowid=last_insert_rowid())
 WHERE id=NEW.conversation_id AND lead_id IS NULL AND changes()=1;
END;

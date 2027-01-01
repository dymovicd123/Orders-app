-- No credentials or raw provider payloads. A local pause cannot grant a connection.
CREATE TABLE IF NOT EXISTS crm_channel_events (
 account_id TEXT NOT NULL, revision INTEGER NOT NULL, channel TEXT NOT NULL,
 label TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('enabled','paused','archived')),
 actor_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_id,revision)
);
CREATE TRIGGER IF NOT EXISTS crm_channel_apply AFTER INSERT ON crm_channel_events BEGIN
 INSERT INTO crm_channel_accounts(id,channel,label,external_account_id,state)
 VALUES(NEW.account_id,NEW.channel,NEW.label,'draft:'||NEW.account_id,'disconnected')
 ON CONFLICT(id) DO UPDATE SET label=excluded.label;
END;
CREATE VIEW IF NOT EXISTS crm_channel_status AS
 SELECT a.id,a.channel,a.label,a.external_account_id,a.state AS connection,
  COALESCE(e.revision,0) AS revision,COALESCE(e.mode,'enabled') AS mode,
  CASE WHEN COALESCE(e.mode,'enabled')='enabled' AND a.external_account_id<>'draft:'||a.id
   THEN a.state ELSE 'disconnected' END AS state
 FROM crm_channel_accounts a LEFT JOIN crm_channel_events e ON e.account_id=a.id
  AND e.revision=(SELECT MAX(x.revision) FROM crm_channel_events x WHERE x.account_id=a.id);
CREATE TABLE IF NOT EXISTS crm_retry_events (
 message_id TEXT NOT NULL REFERENCES crm_messages(id), attempts INTEGER NOT NULL,
 actor_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(message_id,attempts)
);
CREATE TRIGGER IF NOT EXISTS crm_retry_apply AFTER INSERT ON crm_retry_events BEGIN
 UPDATE crm_outbox SET state='pending',retry_at=NEW.created_at,last_error='',lease_token=NULL,lease_until=NULL
 WHERE message_id=NEW.message_id AND state='failed' AND attempts=NEW.attempts;
 UPDATE crm_messages SET status='queued' WHERE id=NEW.message_id AND status='failed';
END;
CREATE INDEX IF NOT EXISTS idx_crm_channel_messages ON crm_messages(account_id,direction,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_delivery_issues ON crm_outbox(state,message_id);

-- Isolated, additive inbox. No provider credentials or media binaries.
CREATE TABLE IF NOT EXISTS crm_channel_accounts (
 id TEXT PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('whatsapp','instagram','telegram','other')),
 label TEXT NOT NULL, external_account_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'disconnected' CHECK(state IN ('disconnected','connected')),
 UNIQUE(channel,external_account_id)
);
CREATE TABLE IF NOT EXISTS crm_contacts (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, search_text TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_contact_identities (
 account_id TEXT NOT NULL REFERENCES crm_channel_accounts(id), external_contact_id TEXT NOT NULL,
 contact_id TEXT NOT NULL REFERENCES crm_contacts(id), PRIMARY KEY(account_id,external_contact_id)
);
CREATE TABLE IF NOT EXISTS crm_conversations (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES crm_channel_accounts(id), external_thread_id TEXT NOT NULL,
 contact_id TEXT NOT NULL REFERENCES crm_contacts(id), lead_id TEXT REFERENCES crm_leads(id), last_at TEXT NOT NULL,
 UNIQUE(account_id,external_thread_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_conversations_last ON crm_conversations(last_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_crm_conversations_lead ON crm_conversations(lead_id,last_at DESC);
CREATE TABLE IF NOT EXISTS crm_messages (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, conversation_id TEXT NOT NULL REFERENCES crm_conversations(id),
 account_id TEXT NOT NULL REFERENCES crm_channel_accounts(id), external_message_id TEXT,
 direction TEXT NOT NULL CHECK(direction IN ('in','out')), body TEXT NOT NULL, search_text TEXT NOT NULL DEFAULT '',
 kind TEXT NOT NULL DEFAULT 'text' CHECK(kind IN ('text','image','video','audio','document','unsupported')),
 origin TEXT NOT NULL CHECK(origin IN ('provider','crm')), status TEXT NOT NULL CHECK(status IN ('received','queued','sent','delivered','read','failed','uncertain')),
 actor_id INTEGER, occurred_at TEXT NOT NULL, created_at TEXT NOT NULL, reply_to_id TEXT REFERENCES crm_messages(id), merged_into_id TEXT REFERENCES crm_messages(id),
 UNIQUE(account_id,external_message_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_messages_thread_seq ON crm_messages(conversation_id,seq DESC);
CREATE INDEX IF NOT EXISTS idx_crm_messages_thread_time ON crm_messages(conversation_id,occurred_at DESC,seq DESC);
CREATE INDEX IF NOT EXISTS idx_crm_messages_unread ON crm_messages(conversation_id,direction,seq);
CREATE TABLE IF NOT EXISTS crm_conversation_reads (
 conversation_id TEXT NOT NULL REFERENCES crm_conversations(id), user_id INTEGER NOT NULL,
 last_read_seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE IF NOT EXISTS crm_webhook_events (
 account_id TEXT NOT NULL REFERENCES crm_channel_accounts(id), external_event_id TEXT NOT NULL,
 receipt_token TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(account_id,external_event_id)
);
CREATE TABLE IF NOT EXISTS crm_delivery_receipts (
 account_id TEXT NOT NULL REFERENCES crm_channel_accounts(id), external_message_id TEXT NOT NULL,
 rank INTEGER NOT NULL CHECK(rank BETWEEN 1 AND 3), updated_at TEXT NOT NULL, PRIMARY KEY(account_id,external_message_id)
);
CREATE TABLE IF NOT EXISTS crm_outbox (
 message_id TEXT PRIMARY KEY REFERENCES crm_messages(id), state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','failed','uncertain')),
 attempts INTEGER NOT NULL DEFAULT 0, retry_at TEXT NOT NULL, lease_token TEXT, lease_until TEXT, last_error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_crm_outbox_pending ON crm_outbox(state,retry_at);

-- CRM attribution only: one order belongs to at most one lead, one lead may have many orders.
-- Keep original order ref even if ERP later retains or deletes its historical order.
CREATE TABLE IF NOT EXISTS crm_order_links (
 order_id INTEGER PRIMARY KEY,
 order_ref TEXT NOT NULL UNIQUE,
 lead_id TEXT NOT NULL REFERENCES crm_leads(id) ON DELETE RESTRICT,
 customer_id INTEGER NOT NULL,
 actor_id INTEGER NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_order_links_lead ON crm_order_links(lead_id,created_at DESC);

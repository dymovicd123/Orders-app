-- Read-only CRM reports use these indexes; no business rows are modified.
CREATE INDEX IF NOT EXISTS idx_crm_leads_created ON crm_leads(created_at,id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_owner_created ON crm_leads(owner_user_id,created_at,id);
CREATE INDEX IF NOT EXISTS idx_crm_messages_analytics_in ON crm_messages(conversation_id,occurred_at,seq) WHERE direction='in' AND merged_into_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_messages_analytics_out ON crm_messages(conversation_id,occurred_at,seq) WHERE direction='out' AND merged_into_id IS NULL AND status IN ('sent','delivered','read');

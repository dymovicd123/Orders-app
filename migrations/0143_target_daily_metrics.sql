CREATE TABLE IF NOT EXISTS target_daily_metrics (
  business_date TEXT NOT NULL,
  campaign_type TEXT NOT NULL CHECK(campaign_type IN ('messages','traffic')),
  budget_kzt_minor INTEGER CHECK(budget_kzt_minor>=0),
  budget_usd_minor INTEGER CHECK(budget_usd_minor>=0),
  impressions INTEGER CHECK(impressions>=0),
  all_clicks INTEGER CHECK(all_clicks>=0),
  link_clicks INTEGER CHECK(link_clicks>=0),
  whatsapp INTEGER CHECK(whatsapp>=0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL,
  PRIMARY KEY(campaign_type,business_date)
);

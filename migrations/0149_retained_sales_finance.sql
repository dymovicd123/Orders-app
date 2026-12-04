CREATE TABLE IF NOT EXISTS retained_sales_finance (
 order_ref TEXT PRIMARY KEY,
 original_order_id INTEGER NOT NULL,
 sales_channel TEXT NOT NULL CHECK(sales_channel IN ('retail','wholesale')),
 order_date TEXT NOT NULL,
 total_amount INTEGER NOT NULL,
 debt_amount INTEGER NOT NULL,
 cost INTEGER CHECK(cost IS NULL OR cost>=0),
 margin_evidence TEXT NOT NULL,
 events_json TEXT NOT NULL CHECK(json_valid(events_json)),
 min_event_date TEXT,
 max_event_date TEXT,
 captured_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_retained_sales_finance_channel_date ON retained_sales_finance(sales_channel,order_date);
CREATE INDEX IF NOT EXISTS idx_retained_sales_finance_event_range ON retained_sales_finance(min_event_date,max_event_date);
CREATE VIEW IF NOT EXISTS retained_sales_finance_only AS
 SELECT s.* FROM retained_sales_finance s
 WHERE NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=s.original_order_id AND o.external_id=s.order_ref);

CREATE TABLE IF NOT EXISTS order_delivery_expense_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  order_ref TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  request_id TEXT NOT NULL UNIQUE,
  entries_json TEXT NOT NULL CHECK(json_valid(entries_json) AND json_type(entries_json)='array'),
  min_date TEXT,
  max_date TEXT,
  created_by_user_id INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE(order_id,revision)
);
CREATE INDEX IF NOT EXISTS idx_delivery_expense_period ON order_delivery_expense_versions(min_date,max_date);

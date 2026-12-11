CREATE TABLE IF NOT EXISTS target_creatives(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 sales_channel TEXT NOT NULL CHECK(sales_channel IN ('retail','wholesale')),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
 name_key TEXT NOT NULL,
 link TEXT NOT NULL DEFAULT '',
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,updated_by INTEGER,
 UNIQUE(sales_channel,name_key),UNIQUE(id,sales_channel)
);
CREATE TABLE IF NOT EXISTS target_creative_daily(
 creative_id INTEGER NOT NULL REFERENCES target_creatives(id),
 business_date TEXT NOT NULL,
 leads INTEGER NOT NULL CHECK(leads>=0 AND leads<=1000000000),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at TEXT NOT NULL,updated_by INTEGER,
 PRIMARY KEY(creative_id,business_date)
);
CREATE TABLE IF NOT EXISTS order_creative_attribution(
 order_ref TEXT PRIMARY KEY,
 sales_channel TEXT NOT NULL CHECK(sales_channel IN ('retail','wholesale')),
 kind TEXT NOT NULL CHECK(kind IN ('creative','organic','unknown')),
 creative_id INTEGER,revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at TEXT NOT NULL,updated_by INTEGER,
 CHECK((kind='creative' AND creative_id IS NOT NULL) OR (kind<>'creative' AND creative_id IS NULL)),
 FOREIGN KEY(creative_id,sales_channel) REFERENCES target_creatives(id,sales_channel)
);
CREATE INDEX IF NOT EXISTS idx_creative_attribution_channel ON order_creative_attribution(sales_channel,creative_id);
CREATE INDEX IF NOT EXISTS idx_creative_daily_date ON target_creative_daily(business_date,creative_id);

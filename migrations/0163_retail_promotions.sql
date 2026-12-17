CREATE TABLE IF NOT EXISTS retail_promotions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 product_id INTEGER NOT NULL REFERENCES catalog_products(id),
 category TEXT NOT NULL DEFAULT '',
 gender TEXT NOT NULL DEFAULT '',
 material TEXT NOT NULL DEFAULT '',
 length TEXT NOT NULL DEFAULT '',
 color TEXT NOT NULL DEFAULT '',
 size TEXT NOT NULL DEFAULT '',
 specificity INTEGER NOT NULL CHECK(specificity BETWEEN 0 AND 6),
 price INTEGER NOT NULL CHECK(price > 0),
 ends_on TEXT NOT NULL DEFAULT '',
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 updated_by INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_retail_promotions_active ON retail_promotions(archived,product_id,specificity,ends_on);

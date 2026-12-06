CREATE TABLE IF NOT EXISTS analyst_mcp_keys (
 id INTEGER PRIMARY KEY CHECK(id=1),
 token_hash TEXT NOT NULL UNIQUE,
 issued_by INTEGER NOT NULL,
 issued_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 usage_day TEXT NOT NULL DEFAULT '',
 calls INTEGER NOT NULL DEFAULT 0 CHECK(calls>=0),
 history_calls INTEGER NOT NULL DEFAULT 0 CHECK(history_calls>=0)
);

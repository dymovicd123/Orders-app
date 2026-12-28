-- A supervisor explicitly resolves a lost scan response without adding stock.
-- Shared labels fence ONE request ID; individual labels fence that physical
-- token in this revision only. No stock, reservation, or fact count is changed.
CREATE TABLE IF NOT EXISTS inventory_stocktake_scan_resolutions (
  session_id TEXT NOT NULL REFERENCES inventory_stocktake_sessions(id),
  scan_kind TEXT NOT NULL CHECK (scan_kind IN ('sku','unit')),
  scan_key TEXT NOT NULL,
  barcode TEXT NOT NULL,
  request_id TEXT NOT NULL,
  resolved_at TEXT NOT NULL,
  resolved_by TEXT,
  CHECK ((scan_kind='sku' AND scan_key=request_id) OR (scan_kind='unit' AND scan_key=barcode)),
  PRIMARY KEY(session_id,scan_kind,scan_key)
);

CREATE TRIGGER IF NOT EXISTS trg_stocktake_resolved_sku_guard
BEFORE INSERT ON inventory_stocktake_sku_scans
FOR EACH ROW
WHEN EXISTS (
  SELECT 1 FROM inventory_stocktake_scan_resolutions r
  WHERE r.session_id=NEW.session_id AND r.scan_kind='sku' AND r.scan_key=NEW.request_id
)
BEGIN SELECT RAISE(ABORT,'STOCKTAKE_SCAN_RESOLVED'); END;

CREATE TRIGGER IF NOT EXISTS trg_stocktake_resolved_unit_guard
BEFORE INSERT ON inventory_stocktake_unit_scans
FOR EACH ROW
WHEN EXISTS (
  SELECT 1 FROM inventory_stocktake_scan_resolutions r
  WHERE r.session_id=NEW.session_id AND r.scan_kind='unit' AND r.scan_key=NEW.token
)
BEGIN SELECT RAISE(ABORT,'STOCKTAKE_SCAN_RESOLVED'); END;

-- Enforce the invariant in both directions, even if another caller attempts
-- to insert a resolution directly instead of using the conditional insert.
CREATE TRIGGER IF NOT EXISTS trg_stocktake_resolution_recorded_guard
BEFORE INSERT ON inventory_stocktake_scan_resolutions
FOR EACH ROW
WHEN (NEW.scan_kind='sku' AND EXISTS (
  SELECT 1 FROM inventory_stocktake_sku_scans s WHERE s.session_id=NEW.session_id AND s.request_id=NEW.scan_key
)) OR (NEW.scan_kind='unit' AND EXISTS (
  SELECT 1 FROM inventory_stocktake_unit_scans s WHERE s.session_id=NEW.session_id AND s.token=NEW.scan_key
))
BEGIN SELECT RAISE(ABORT,'STOCKTAKE_SCAN_ALREADY_RECORDED'); END;

CREATE TRIGGER IF NOT EXISTS trg_stocktake_scan_resolution_no_update
BEFORE UPDATE ON inventory_stocktake_scan_resolutions
FOR EACH ROW BEGIN SELECT RAISE(ABORT,'STOCKTAKE_RESOLUTION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS trg_stocktake_scan_resolution_no_delete
BEFORE DELETE ON inventory_stocktake_scan_resolutions
FOR EACH ROW BEGIN SELECT RAISE(ABORT,'STOCKTAKE_RESOLUTION_IMMUTABLE'); END;

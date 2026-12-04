CREATE TABLE IF NOT EXISTS wholesale_cost_corrections (
  request_id TEXT PRIMARY KEY,
  order_id INTEGER NOT NULL,
  order_ref TEXT NOT NULL,
  item_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  line_total INTEGER NOT NULL,
  previous_cost INTEGER CHECK(previous_cost IS NULL OR (typeof(previous_cost)='integer' AND previous_cost BETWEEN 0 AND 1000000000)),
  next_cost INTEGER NOT NULL CHECK(typeof(next_cost)='integer' AND next_cost BETWEEN 0 AND 1000000000),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  actor_user_id INTEGER NOT NULL CHECK(actor_user_id>0),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wholesale_cost_corrections_order ON wholesale_cost_corrections(order_id,created_at);
-- The audit insert and compare-and-set are one SQLite statement, so neither can commit alone.
CREATE TRIGGER IF NOT EXISTS trg_wholesale_cost_correction_apply
AFTER INSERT ON wholesale_cost_corrections
BEGIN
  UPDATE order_items SET wholesale_unit_cost_snapshot=NEW.next_cost
    WHERE id=NEW.item_id AND order_id=NEW.order_id AND quantity=NEW.quantity AND line_total=NEW.line_total
      AND wholesale_unit_cost_snapshot IS NEW.previous_cost
      AND EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.external_id=NEW.order_ref
        AND o.sales_channel='wholesale' AND o.order_status NOT IN ('deleted','archived') AND o.archived_at IS NULL);
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'WHOLESALE_COST_STALE') END;
END;
CREATE TRIGGER IF NOT EXISTS trg_wholesale_cost_corrections_immutable
BEFORE UPDATE ON wholesale_cost_corrections
BEGIN SELECT RAISE(ABORT,'WHOLESALE_COST_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS trg_wholesale_cost_corrections_no_delete
BEFORE DELETE ON wholesale_cost_corrections
BEGIN SELECT RAISE(ABORT,'WHOLESALE_COST_AUDIT_IMMUTABLE'); END;

CREATE TABLE IF NOT EXISTS retail_dispatch_cost_snapshots (
 dispatch_id INTEGER NOT NULL,
 order_item_id INTEGER NOT NULL,
 order_id INTEGER NOT NULL,
 variant_id INTEGER,
 source_type TEXT NOT NULL,
 quantity INTEGER NOT NULL,
 unit_price INTEGER,
 unit_cost INTEGER,
 captured_at TEXT NOT NULL,
 PRIMARY KEY(dispatch_id,order_item_id)
);
CREATE INDEX IF NOT EXISTS idx_retail_dispatch_cost_item ON retail_dispatch_cost_snapshots(order_item_id,dispatch_id);
CREATE TRIGGER IF NOT EXISTS trg_retail_dispatch_cost_capture
AFTER INSERT ON order_dispatch_items
BEGIN
 INSERT OR IGNORE INTO retail_dispatch_cost_snapshots(dispatch_id,order_item_id,order_id,variant_id,source_type,quantity,unit_price,unit_cost,captured_at)
 SELECT NEW.dispatch_id,NEW.order_item_id,o.id,NEW.variant_id,NEW.source_type,NEW.quantity,
 CASE WHEN o.pricing_mode='itemized_v1' AND typeof(oi.unit_price)='integer' AND oi.unit_price>=0
  AND oi.line_total=oi.quantity*oi.unit_price THEN oi.unit_price ELSE NULL END,
 (SELECT CASE WHEN COUNT(*)=1 AND typeof(MAX(ep.cost_price))='integer' AND MAX(ep.cost_price)>=0 AND MAX(ep.cost_price)<=1000000000 THEN MAX(ep.cost_price) ELSE NULL END
  FROM catalog_variants cv JOIN catalog_products p ON p.id=cv.product_id
  JOIN catalog_stock_positions sp ON sp.id=cv.stock_position_id AND sp.product_id=cv.product_id
  JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id AND ep.category=cv.category
  WHERE cv.id=NEW.variant_id AND cv.id=oi.variant_id AND cv.product_id=oi.product_id
   AND TRIM(COALESCE(oi.product_name_snapshot,''))=TRIM(p.name)
   AND cv.is_active=1 AND p.is_active=1 AND sp.is_active=1),
 COALESCE(NEW.created_at,datetime('now'))
 FROM order_dispatches d JOIN orders o ON o.id=d.order_id
 JOIN order_items oi ON oi.id=NEW.order_item_id AND oi.order_id=o.id
 WHERE d.id=NEW.dispatch_id AND o.sales_channel='retail' AND NEW.quantity>0;
END;
CREATE TABLE IF NOT EXISTS business_profit_closings (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 request_id TEXT NOT NULL UNIQUE,
 inputs_json TEXT NOT NULL CHECK(json_valid(inputs_json)),
 sources_json TEXT NOT NULL CHECK(json_valid(sources_json)),
 note TEXT NOT NULL,
 actor_user_id INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(period_start,period_end,revision)
);
CREATE TRIGGER IF NOT EXISTS trg_business_profit_closings_immutable_update
 BEFORE UPDATE ON business_profit_closings BEGIN SELECT RAISE(ABORT,'profit_closing_immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_business_profit_closings_immutable_delete
 BEFORE DELETE ON business_profit_closings BEGIN SELECT RAISE(ABORT,'profit_closing_immutable'); END;

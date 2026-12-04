ALTER TABLE orders ADD COLUMN sales_channel TEXT NOT NULL DEFAULT 'retail'
  CHECK(sales_channel IN ('retail','wholesale') AND (sales_channel <> 'wholesale' OR manager_id IS NULL));

ALTER TABLE order_items ADD COLUMN wholesale_unit_cost_snapshot INTEGER
  CHECK(wholesale_unit_cost_snapshot IS NULL OR (typeof(wholesale_unit_cost_snapshot)='integer' AND wholesale_unit_cost_snapshot>=0 AND wholesale_unit_cost_snapshot<=1000000000));

ALTER TABLE orders ADD COLUMN wholesale_created_by_user_id INTEGER
  CHECK(wholesale_created_by_user_id IS NULL OR (sales_channel='wholesale' AND wholesale_created_by_user_id>0));

CREATE INDEX IF NOT EXISTS idx_orders_sales_channel_date ON orders(sales_channel,order_date);

CREATE TRIGGER IF NOT EXISTS trg_orders_sales_channel_immutable
BEFORE UPDATE OF sales_channel, wholesale_created_by_user_id ON orders
WHEN NEW.sales_channel <> OLD.sales_channel OR NEW.wholesale_created_by_user_id IS NOT OLD.wholesale_created_by_user_id
BEGIN
  SELECT RAISE(ABORT,'ORDER_SALES_CHANNEL_IMMUTABLE');
END;

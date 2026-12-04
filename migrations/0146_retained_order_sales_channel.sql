ALTER TABLE retained_order_summaries ADD COLUMN sales_channel TEXT NOT NULL DEFAULT 'retail' CHECK(sales_channel IN ('retail','wholesale'));
CREATE INDEX IF NOT EXISTS idx_retained_orders_channel_date ON retained_order_summaries(sales_channel,order_date);

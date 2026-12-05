ALTER TABLE catalog_execution_prices ADD COLUMN wholesale_sale_price INTEGER CHECK (wholesale_sale_price IS NULL OR (typeof(wholesale_sale_price) = 'integer' AND wholesale_sale_price >= 0));

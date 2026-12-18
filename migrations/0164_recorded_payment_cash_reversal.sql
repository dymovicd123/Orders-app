-- Reverse the still-tracked cash balance of the payment, not its original tender.
-- Existing order cancellation and before-activation rules are preserved.
DROP TRIGGER IF EXISTS trg_cash_payment_delete;
CREATE TRIGGER trg_cash_payment_delete
AFTER DELETE ON payments
WHEN NOT EXISTS (
  SELECT 1 FROM cash_register_entries
  WHERE source_key IN ('payment-reversal:' || OLD.id, 'order-cancel:' || OLD.order_id || ':payment:' || OLD.id)
)
BEGIN
  INSERT OR IGNORE INTO cash_register_entries (
    occurred_at, business_date, direction, amount, entry_type,
    source_type, source_id, source_key, order_id, external_order_id,
    payment_method, comment, created_by, created_at
  )
  SELECT datetime('now'),date('now','+5 hours'),'out',cash.net,
    'payment_reversal','payment_reversal',CAST(OLD.id AS TEXT),
    'payment-reversal:' || OLD.id,OLD.order_id,
    COALESCE(cash.external_order_id,o.external_id),OLD.method,
    'Отмена / замена наличной оплаты' || CASE WHEN COALESCE(o.external_id,'')<>'' THEN ' · ' || o.external_id ELSE '' END,
    'Автоучёт',datetime('now')
  FROM (
    SELECT SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) AS net,
      MAX(external_order_id) AS external_order_id
    FROM cash_register_entries
    WHERE order_id=OLD.order_id AND (
      source_key='payment:' || OLD.id OR
      (CAST(source_id AS TEXT)=CAST(OLD.id AS TEXT) AND source_type IN ('payment_method_correction','payment_correction'))
    )
  ) cash LEFT JOIN orders o ON o.id=OLD.order_id
  WHERE cash.net>0;
END;

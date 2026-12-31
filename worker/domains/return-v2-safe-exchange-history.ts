// Preview and the first statement of each write batch use the same proof.
// Exchange cash is already in the ledger. Require both its source rows and
// its signed journal, plus independent proof of the remaining contract.
export function unsafeActiveExchangeSql(orderIdSql:string):string {
  return `EXISTS(
    WITH active_ex AS (
      SELECT * FROM exchanges
      WHERE order_id=${orderIdSql} AND COALESCE(status,'completed')<>'cancelled'
    ), channels AS (
      -- Corrections reverse the old entry before posting the replacement.
      -- Net by date and method, never add these events to payments/returns.
      SELECT e.id, f.event_date, f.payment_method, SUM(f.amount_delta) AS delta,
        SUM(CASE WHEN f.event_type IN ('exchange_extra','exchange_refund') THEN 1 ELSE -1 END) AS entries
      FROM active_ex e JOIN financial_events f
        ON f.order_id=e.order_id AND f.source_type='exchange' AND f.source_id=e.id
      WHERE f.event_type IN ('exchange_extra','exchange_refund','refund_reversal','payment_reversal')
      GROUP BY e.id,f.event_date,f.payment_method
      HAVING delta<>0 OR entries<>0
    ), totals AS (
      SELECT id, COUNT(*) AS parts, SUM(delta) AS movement,
        MIN(payment_method) AS first_method, MAX(payment_method) AS last_method
      FROM channels GROUP BY id
    ), second_payments AS (
      -- Exchange Set stores only the first payment_id on exchanges.
      SELECT e.id, ce.entity_id AS payment_id FROM active_ex e
      JOIN critical_operations co ON co.target_type='exchange' AND co.target_id=e.id
        AND co.operation_type='exchange_set_create' AND co.status='completed'
      JOIN critical_operation_entities ce ON ce.request_id=co.request_id
        AND ce.entity_type='payment' AND ce.entity_key='exchange:set:payment:2'
    )
    SELECT 1 FROM active_ex e
    LEFT JOIN totals t ON t.id=e.id
    LEFT JOIN returns r ON r.id=e.refund_return_id
    LEFT JOIN payments p ON p.id=e.payment_id
    LEFT JOIN second_payments sp ON sp.id=e.id
    LEFT JOIN payments p2 ON p2.id=sp.payment_id
    WHERE CASE
      WHEN COALESCE(e.financial_action,'none')='none' THEN
        COALESCE(e.financial_amount,0)=0 AND e.payment_id IS NULL AND e.refund_return_id IS NULL
        AND t.id IS NULL AND sp.id IS NULL
      WHEN e.status='completed' AND e.financial_amount BETWEEN 1 AND 9007199254740991
        AND e.financial_amount=CAST(e.financial_amount AS INTEGER)
        AND t.parts BETWEEN 1 AND 2
        AND (e.payment_method=CASE WHEN t.parts=1 THEN t.first_method ELSE t.first_method||' + '||t.last_method END
          OR (t.parts=2 AND e.payment_method=t.last_method||' + '||t.first_method))
        AND NOT EXISTS(SELECT 1 FROM channels c WHERE c.id=e.id AND (
          c.event_date IS NOT e.exchange_date OR COALESCE(TRIM(c.payment_method),'')=''
          OR c.entries<>1 OR c.delta<>CAST(c.delta AS INTEGER)
          OR CASE WHEN e.financial_action='refund' THEN c.delta>=0 ELSE c.delta<=0 END))
        THEN CASE e.financial_action
          WHEN 'refund' THEN
            t.movement=-e.financial_amount AND e.payment_id IS NULL AND sp.id IS NULL
            AND r.order_id=e.order_id AND r.status='completed' AND r.amount=e.financial_amount
            AND r.return_date=e.exchange_date AND r.payment_method=e.payment_method
            AND NOT EXISTS(SELECT 1 FROM exchanges x WHERE x.refund_return_id=r.id
              AND x.id<>e.id AND COALESCE(x.status,'completed')<>'cancelled')
            AND NOT EXISTS(SELECT 1 FROM return_v2_unified_postings up WHERE up.return_id=r.id)
            AND NOT EXISTS(SELECT 1 FROM return_v2_postings vp WHERE vp.return_id=r.id)
            AND NOT EXISTS(SELECT 1 FROM return_v2_legacy_baseline_returns lb WHERE lb.return_id=r.id
              AND (lb.order_id<>e.order_id OR lb.original_cash_refund<>r.amount))
            -- Old single exchanges also wrote a descriptive line for the replaced item.
            AND (SELECT COUNT(*) FROM return_items ri WHERE ri.return_id=r.id)<=1
            AND NOT EXISTS(SELECT 1 FROM return_items ri WHERE ri.return_id=r.id AND
              (e.old_order_item_id IS NULL OR ri.order_item_id IS NOT e.old_order_item_id
               OR ri.quantity IS NOT e.old_quantity OR ri.amount IS NOT r.amount OR ri.restocked<>0
               OR ri.physical_received_at IS NOT NULL OR ri.inventory_source IS NOT NULL))
          WHEN 'extra_payment' THEN
            t.movement=e.financial_amount AND e.refund_return_id IS NULL
            AND p.order_id=e.order_id AND p.payment_kind='extra' AND p.payment_date=e.exchange_date
            AND EXISTS(SELECT 1 FROM channels c WHERE c.id=e.id AND c.payment_method=p.method AND c.delta=p.amount)
            AND NOT EXISTS(SELECT 1 FROM exchanges x WHERE x.payment_id IN (p.id,p2.id)
              AND x.id<>e.id AND COALESCE(x.status,'completed')<>'cancelled')
            AND ((t.parts=1 AND sp.id IS NULL) OR (
              t.parts=2 AND p2.order_id=e.order_id AND p2.payment_kind='extra'
              AND p2.payment_date=e.exchange_date AND p2.method<>p.method
              AND EXISTS(SELECT 1 FROM channels c WHERE c.id=e.id AND c.payment_method=p2.method AND c.delta=p2.amount)
              AND (SELECT COUNT(*) FROM second_payments s WHERE s.id=e.id OR s.payment_id=sp.payment_id)=1))
        END
    END IS NOT 1
    UNION ALL
    SELECT 1 FROM active_ex e WHERE EXISTS(
      SELECT 1 FROM critical_operations co WHERE co.target_type='exchange' AND co.target_id=e.id
        AND co.operation_type IN ('exchange_create','exchange_set_create') AND co.status='started')
    UNION ALL
    SELECT 1 FROM active_ex e WHERE NOT (
          (
            e.old_order_item_id IS NOT NULL
            AND e.new_order_item_id IS NOT NULL
            AND e.old_order_item_id<>e.new_order_item_id
            AND EXISTS(SELECT 1 FROM order_items oi
              WHERE oi.id=e.old_order_item_id AND oi.order_id=e.order_id
                AND oi.quantity=0)
            AND EXISTS(SELECT 1 FROM order_items oi
              WHERE oi.id=e.new_order_item_id AND oi.order_id=e.order_id)
          ) OR (
            e.old_order_item_id IS NULL AND e.new_order_item_id IS NULL
            AND EXISTS(SELECT 1 FROM exchange_items ei
              WHERE ei.exchange_id=e.id AND ei.role='old')
            AND EXISTS(SELECT 1 FROM exchange_items ei
              WHERE ei.exchange_id=e.id AND ei.role='new')
            AND (SELECT COALESCE(SUM(ei.quantity),0) FROM exchange_items ei
              WHERE ei.exchange_id=e.id AND ei.role='old')
              =(SELECT COALESCE(SUM(ei.quantity),0) FROM exchange_items ei
                WHERE ei.exchange_id=e.id AND ei.role='new')
            AND NOT EXISTS(SELECT 1 FROM exchange_items ei
              LEFT JOIN order_items oi ON oi.id=ei.order_item_id
              WHERE ei.exchange_id=e.id AND (
                ei.order_item_id IS NULL
                OR ei.quantity<=0
                OR oi.id IS NULL OR oi.order_id<>e.order_id
                OR (ei.role='old' AND oi.quantity<>0 AND NOT EXISTS(
                  SELECT 1 FROM inventory_reservations ir
                  WHERE ir.order_item_id=oi.id AND ir.status='fulfilled'
                    AND ir.quantity=oi.quantity+ei.quantity
                      +COALESCE((SELECT SUM(ul.contracted_quantity) FROM return_v2_unified_lines ul
                        JOIN return_v2_unified_postings up ON up.id=ul.posting_id
                        JOIN returns ret ON ret.id=up.return_id
                        WHERE ul.order_item_id=oi.id AND ul.action='physical_return_pending'
                          AND ret.status='completed'),0)))
                OR (ei.role='new' AND oi.quantity<0)
              ))
            AND NOT EXISTS(SELECT 1 FROM exchange_items ei
              JOIN exchange_items other ON other.exchange_id=ei.exchange_id
                AND other.order_item_id=ei.order_item_id AND other.id<>ei.id
              WHERE ei.exchange_id=e.id)
          )
        )
    )`
}

export async function hasUnsafeActiveExchange(db:D1Database,orderId:number):Promise<boolean>{
  if(!Number.isSafeInteger(orderId)||orderId<=0)throw new Error('Invalid order for exchange history.')
  const found=await db.prepare(`SELECT CASE WHEN ${unsafeActiveExchangeSql('?')}
     THEN 1 ELSE 0 END AS unsafe_exchange`).bind(orderId)
    .first<{unsafe_exchange:number}>()
  if(!found||![0,1].includes(Number(found.unsafe_exchange)))
    throw new Error('Exchange history could not be verified.')
  return Number(found.unsafe_exchange)===1
}

export function guardExchangeHistoryInBatch(db:D1Database,orderId:number):D1PreparedStatement{
  return db.prepare(`SELECT json('RETURN_V2_UNSAFE_EXCHANGE')
     WHERE ${unsafeActiveExchangeSql('?')}`).bind(orderId)
}

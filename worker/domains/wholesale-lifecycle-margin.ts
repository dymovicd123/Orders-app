import {RETURN_V2_UNIFIED_INTEGRITY_QUERIES} from './return-v2-unified-integrity-sql.ts'
import {unsafeActiveExchangeSql} from './return-v2-safe-exchange-history.ts'

export const wholesaleHistorySql = `CASE WHEN EXISTS(SELECT 1 FROM returns r WHERE r.order_id=o.id)
  OR EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id)
  OR EXISTS(SELECT 1 FROM return_v2_unified_postings up WHERE up.order_id=o.id)
  OR EXISTS(SELECT 1 FROM return_v2_postings vp WHERE vp.order_id=o.id)
  THEN 1 ELSE 0 END`

// Verify one page as a set, not one D1 invocation per line/order. Unsupported
// legacy returns and incomplete exchange operations remain fail-closed.
export async function invalidWholesaleMarginOrders(db:D1Database,ids:readonly number[]){
 const invalid=new Set<number>()
 if(!ids.length)return invalid
 const selected=JSON.stringify(ids)
 const base=await db.prepare(`
  SELECT o.id, CASE WHEN EXISTS(SELECT 1 FROM return_v2_unified_postings u WHERE u.order_id=o.id) THEN 1 ELSE 0 END AS unified,
  CASE WHEN EXISTS(SELECT 1 FROM return_v2_postings vp WHERE vp.order_id=o.id)
   OR EXISTS(SELECT 1 FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')<>'cancelled'
    AND NOT EXISTS(SELECT 1 FROM return_v2_unified_postings up WHERE up.return_id=r.id AND up.order_id=o.id)
    AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id AND e.refund_return_id=r.id AND COALESCE(e.status,'completed')<>'cancelled'))
   OR EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id AND COALESCE(e.status,'completed')<>'cancelled'
    AND NOT EXISTS(SELECT 1 FROM critical_operations co WHERE co.target_type='exchange' AND co.target_id=e.id
     AND co.operation_type IN ('exchange_create','exchange_set_create') AND co.status='completed'))
   OR EXISTS(SELECT 1 FROM critical_operations co WHERE co.target_type='order' AND co.target_id=o.id AND co.status='started' AND co.step<>'started')
   OR EXISTS(SELECT 1 FROM exchanges e JOIN critical_operations co ON co.target_type='exchange' AND co.target_id=e.id
     WHERE e.order_id=o.id AND co.status='started' AND co.step<>'started')
  THEN 1 ELSE 0 END AS invalid
  FROM orders o WHERE o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
 `).bind(selected).all<{id:number;unified:number;invalid:number}>()
 const rows=base.results||[]
 const seen=new Set(rows.map(row=>row.id))
 for(const id of ids)if(!seen.has(id))invalid.add(id)
 for(const row of rows)if(row.invalid)invalid.add(row.id)
 const unified=rows.filter(row=>row.unified&&!invalid.has(row.id)).map(row=>row.id)
 if(!unified.length)return invalid
 const args=JSON.stringify(unified)
 const guard=await db.prepare(`
   SELECT o.id FROM orders o WHERE o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
    AND (o.pricing_mode<>'itemized_v1' OR ${unsafeActiveExchangeSql('o.id')}
      OR (SELECT COALESCE(SUM(CASE WHEN r.amount>0 THEN r.amount ELSE 0 END),0) FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')<>'cancelled')
       >(SELECT COALESCE(SUM(CASE WHEN p.amount>0 THEN p.amount ELSE 0 END),0) FROM payments p WHERE p.order_id=o.id)
      OR EXISTS(SELECT 1 FROM return_v2_unified_postings up JOIN returns r ON r.id=up.return_id
        WHERE up.order_id=o.id AND r.amount>0 AND NOT EXISTS(SELECT 1 FROM financial_events fe
          WHERE fe.event_key='return-v2:unified:'||up.request_id AND fe.order_id=o.id AND fe.source_id=r.id
           AND fe.event_type='order_refund' AND fe.amount_delta=-r.amount AND fe.payment_method=up.refund_method)))
 `).bind(args).all<{id:number}>()
 for(const row of guard.results||[])invalid.add(row.id)
 // Use the same six proven integrity predicates as the live Return V2 money projection.
 // Changing only the parameterized order scope keeps the checks identical.
 for(const query of RETURN_V2_UNIFIED_INTEGRITY_QUERIES){
  const batchQuery=query.replace('SELECT COUNT(*) AS invalid_count','SELECT DISTINCT o.id').replace('WHERE o.id=?','WHERE o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))')
  if(batchQuery===query || batchQuery.includes('o.id=?'))throw new Error('Не удалось проверить историю возвратов.')
  const result=await db.prepare(batchQuery).bind(args).all<{id:number}>()
  for(const row of result.results||[])invalid.add(row.id)
 }
 return invalid
}

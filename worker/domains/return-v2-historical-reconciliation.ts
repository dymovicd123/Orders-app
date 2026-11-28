import type {OldReturnBaseline} from './return-v2-legacy-contract-baseline.ts'

// Only an already fully returned, fully settled historical purchase can be
// reconciled here. A refund without selected goods is NOT proof of cancellation.
const eligibleSql = `SELECT 1 AS eligible FROM orders o
 WHERE o.id=? AND o.order_status='active' AND o.archived_at IS NULL
   AND o.pricing_mode=? AND o.total_amount>0
   AND o.received_amount=o.return_amount
   AND o.received_amount=(SELECT COALESCE(SUM(CASE WHEN p.amount>0 THEN p.amount ELSE 0 END),0) FROM payments p WHERE p.order_id=o.id)
   AND o.return_amount=(SELECT COALESCE(SUM(r.amount),0) FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')='completed')
   AND NOT EXISTS(SELECT 1 FROM return_v2_postings vp WHERE vp.order_id=o.id)
   AND NOT EXISTS(SELECT 1 FROM return_v2_unified_postings up WHERE up.order_id=o.id)
   AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id AND COALESCE(e.status,'completed')<>'cancelled')
   AND NOT EXISTS(SELECT 1 FROM inventory_reservations ir WHERE ir.order_id=o.id AND ir.status IN ('active','unresolved'))
   AND NOT EXISTS(SELECT 1 FROM workshop_tasks wt WHERE wt.order_id=o.id AND wt.status IN ('active','ready','invoice') AND wt.quantity>0)
   AND EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.quantity>0)
   AND NOT EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.quantity>0
      AND (oi.quantity<>(SELECT COALESCE(SUM(ri.quantity),0) FROM return_items ri JOIN returns r ON r.id=ri.return_id
          WHERE ri.order_item_id=oi.id AND r.order_id=o.id AND COALESCE(r.status,'completed')='completed'
          AND COALESCE(ri.contract_quantity_applied,0)=0)
        OR oi.line_total<>oi.quantity*oi.unit_price))
   AND NOT EXISTS(SELECT 1 FROM return_items ri JOIN returns r ON r.id=ri.return_id
       WHERE r.order_id=o.id AND COALESCE(r.status,'completed')='completed' AND ri.quantity>0
         AND NOT (ri.restocked=1 OR (ri.physical_tracking=1 AND ri.physical_received_at IS NOT NULL)))
   AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND julianday(p.created_at)>
       (SELECT MAX(julianday(r.created_at)) FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')='completed'))
   AND NOT EXISTS(SELECT 1 FROM order_dispatches d WHERE d.order_id=o.id AND julianday(d.created_at)>
       (SELECT MAX(julianday(r.created_at)) FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')='completed'))
   AND NOT EXISTS(SELECT 1 FROM activity_log a WHERE a.order_id=o.id AND a.event_type IN ('order_updated','order_shipped','payment_created') AND julianday(a.created_at)>
       (SELECT MAX(julianday(r.created_at)) FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')='completed'))`

export async function historicalBaselineOnlyPlan(db:D1Database,orderId:number,baseline:OldReturnBaseline,total:number){
  if(!Number.isSafeInteger(total)||total<=0||!baseline.needsBaseline||baseline.alreadyBaselined!==0
     ||!baseline.lines.length||!baseline.byItem.length
     ||baseline.byItem.some(i=>i.quantity!==i.originalQuantity))return null
  const mode=await db.prepare('SELECT pricing_mode FROM orders WHERE id=?').bind(orderId).first<{pricing_mode:string}>()
  const aggregatePricing=mode?.pricing_mode==='legacy_manual_total'
  if(aggregatePricing){
    // No inferred line prices: legacy purchase has one recorded total.
    if(baseline.reduction!==0||baseline.lines.some(i=>i.unitPrice!==0||i.reduction!==0))return null
    const priced=await db.prepare('SELECT COUNT(*) AS n FROM order_items WHERE order_id=? AND quantity>0 AND (unit_price<>0 OR line_total<>0)').bind(orderId).first<{n:number}>()
    if(priced?.n!==0)return null
  }else if(mode?.pricing_mode!=='itemized_v1'||baseline.reduction!==total)return null
  const row=await db.prepare(eligibleSql).bind(orderId,mode.pricing_mode).first<{eligible:number}>()
  return row?.eligible===1?{saleReduction:total,quantity:baseline.lines.reduce((n,i)=>n+i.quantity,0),
    alreadyRefunded:baseline.previousRefund,...(aggregatePricing?{aggregatePricing:true as const}:{})}:null
}

export function historicalBaselineOnlyGuard(db:D1Database,orderId:number,aggregatePricing=false){
  const sql=aggregatePricing?eligibleSql+` AND NOT EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.quantity>0 AND (oi.unit_price<>0 OR oi.line_total<>0))`:eligibleSql
  return db.prepare(`SELECT json('RETURN_V2_UNIFIED_CONFLICT_historical_baseline') WHERE NOT EXISTS (${sql})`).bind(orderId,aggregatePricing?'legacy_manual_total':'itemized_v1')
}

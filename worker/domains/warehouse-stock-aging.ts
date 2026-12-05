export const stockAgingSql = String.raw`
WITH stocked AS (
 SELECT variant_id FROM inventory_stock
 WHERE inventory_source=?1 AND variant_id IS NOT NULL AND quantity>0
 GROUP BY variant_id
), movement_history AS (
 SELECT m.variant_id,m.quantity_after,m.quantity_delta,m.created_at,
   datetime(m.created_at,'+5 hours') AS local_stamp,
   ROW_NUMBER() OVER(PARTITION BY m.variant_id ORDER BY datetime(m.created_at) DESC,m.id DESC) AS rn,
   MAX(CASE WHEN m.quantity_delta>0 THEN datetime(m.created_at,'+5 hours') END) OVER(PARTITION BY m.variant_id) AS last_addition,
   SUM(CASE WHEN datetime(m.created_at) IS NULL OR m.quantity_after IS NULL OR m.quantity_delta IS NULL THEN 1 ELSE 0 END) OVER(PARTITION BY m.variant_id) AS invalid_history
 FROM inventory_movements m JOIN stocked s ON s.variant_id=m.variant_id
 WHERE m.inventory_source=?1
), recent_dispatch AS (
 SELECT di.variant_id, SUM(di.quantity-di.cancelled_quantity) AS units
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 WHERE di.source_type=?1 AND d.dispatch_date>=?2 AND d.status<>'cancelled'
   AND di.quantity>di.cancelled_quantity AND di.variant_id IS NOT NULL
 GROUP BY di.variant_id
), recent_orders AS (
 SELECT oi.variant_id, COUNT(*) AS n
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
   AND SUBSTR(o.shipping_date,1,10)>=?2
   AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse')=?1
   AND oi.variant_id IS NOT NULL AND oi.quantity>0
   AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
   AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))
 GROUP BY oi.variant_id
), prices AS (
 SELECT stock_position_id,category,CASE WHEN COUNT(*)=1 AND typeof(MAX(cost_price))='integer' AND MAX(cost_price)>=0 THEN MAX(cost_price) ELSE NULL END AS unit_cost
 FROM catalog_execution_prices GROUP BY stock_position_id,category
)
SELECT s.variant_id AS variantId,m.quantity_after AS lastQuantity,m.local_stamp AS lastMovement,
 m.last_addition AS lastAddition,COALESCE(m.invalid_history,0) AS invalidHistory,
 COALESCE(d.units,0) AS recentDispatch,COALESCE(o.n,0) AS recentOrderLines,CASE WHEN ?3=1 THEN p.unit_cost ELSE NULL END AS currentUnitCost
FROM stocked s
LEFT JOIN movement_history m ON m.variant_id=s.variant_id AND m.rn=1
LEFT JOIN recent_dispatch d ON d.variant_id=s.variant_id
LEFT JOIN recent_orders o ON o.variant_id=s.variant_id
LEFT JOIN catalog_variants v ON v.id=s.variant_id
LEFT JOIN prices p ON p.stock_position_id=v.stock_position_id AND p.category=v.category
LIMIT 6001
`;
export const stockAgingQualitySql=String.raw`
SELECT
 (SELECT COUNT(*) FROM inventory_movements WHERE inventory_source=?1 AND variant_id IS NULL
   AND (datetime(created_at) IS NULL OR date(created_at,'+5 hours')>=?2)) AS unlinkedMovements,
 (SELECT COUNT(*) FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
   WHERE di.source_type=?1 AND di.variant_id IS NULL AND d.dispatch_date>=?2
   AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity) AS unlinkedDispatch,
 (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id=oi.order_id
   WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
     AND SUBSTR(o.shipping_date,1,10)>=?2 AND COALESCE(oi.is_workshop,0)=0
     AND COALESCE(NULLIF(oi.source_type,''),'warehouse')=?1 AND oi.variant_id IS NULL AND oi.quantity>0
     AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
     AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))) AS unlinkedOrders
`;
export type AgingRaw={variantId:number;lastQuantity:number|null;lastMovement:string|null;lastAddition:string|null;invalidHistory:number;recentDispatch:number;recentOrderLines:number;currentUnitCost:number|null};
export type AgingQuality={unlinkedMovements:number;unlinkedDispatch:number;unlinkedOrders:number};
export function agingMetrics(row:{free:number|null;physical:number|null;active:number}, history:AgingRaw|undefined,start:string,quality:AgingQuality|null){
 const free=row.free===null?0:Math.max(0,row.free);
 const available=free>0&&row.active===1;
 const cost=history?.currentUnitCost??null;
 const lastMovement=history?.lastMovement?.slice(0,10)??null;
 const lastAddition=history?.lastAddition?.slice(0,10)??null;
 const unreliable=!quality||quality.unlinkedMovements>0||quality.unlinkedDispatch>0||quality.unlinkedOrders>0;
 const state=!available?'not-applicable':!history?'unknown'
   :history.recentDispatch>0||history.recentOrderLines>0?'recent'
   :!lastMovement||history.invalidHistory>0||history.lastQuantity!==row.physical?'unknown'
   :lastMovement>=start?'recent':unreliable?'unknown':'idle';
 return {agingState:state,lastMovement,lastAddition,currentUnitCost:cost,
   idleQuantity:state==='idle'?free:0,idleCost:state==='idle'&&cost!==null?free*cost:null};
}
export async function readStockAging(db:D1Database,source:string,start:string,allowCost=false){
 const [result,quality]=await Promise.all([
   db.prepare(stockAgingSql).bind(source,start,allowCost?1:0).all<AgingRaw>(),
   db.prepare(stockAgingQualitySql).bind(source,start).first<AgingQuality>()
 ]);
 const rows=result.results||[];
 if(rows.length>6000)throw Error('Слишком много позиций для полной оценки запасов.');
 return {rows:new Map(rows.map(r=>[r.variantId,r])),quality};
}

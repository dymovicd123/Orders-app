// Read-only stock coverage from exact SKU/source dispatch lineage, not mutable order snapshots.
export const stockCoverageSql = String.raw`
WITH stock AS (
  SELECT variant_id, COUNT(*) AS stock_rows,
    SUM(quantity) AS physical, SUM(reserved_quantity) AS reserved
  FROM inventory_stock
  WHERE inventory_source = ?1 AND variant_id IS NOT NULL
  GROUP BY variant_id
), active_reserves AS (
  SELECT variant_id, SUM(quantity) AS active_reserved
  FROM inventory_reservations
  WHERE inventory_source = ?1 AND status = 'active' AND variant_id IS NOT NULL
  GROUP BY variant_id
), issued AS (
  SELECT di.variant_id, SUM(di.quantity - di.cancelled_quantity) AS issued,
    COUNT(DISTINCT d.dispatch_date) AS issueDays
  FROM order_dispatch_items di
  JOIN order_dispatches d ON d.id = di.dispatch_id
  WHERE di.source_type = ?1 AND di.variant_id IS NOT NULL
    AND d.dispatch_date BETWEEN ?2 AND ?3
    AND d.status <> 'cancelled' AND di.quantity > di.cancelled_quantity
  GROUP BY di.variant_id
), keys AS (
  SELECT v.id AS variant_id FROM catalog_variants v
  JOIN catalog_products p ON p.id=v.product_id
  WHERE v.is_active=1 AND p.is_active=1
  UNION SELECT variant_id FROM stock WHERE physical <> 0 OR reserved <> 0
  UNION SELECT variant_id FROM issued
  UNION SELECT variant_id FROM active_reserves WHERE active_reserved <> 0
)
SELECT k.variant_id AS variantId, v.product_id AS productId,
  COALESCE(p.name, 'Неизвестный товар') AS product,
  v.category, v.gender, v.color, v.material, v.length, v.size_label AS size,
  CASE WHEN v.is_active = 1 AND p.is_active = 1 THEN 1 ELSE 0 END AS active,
  COALESCE(s.stock_rows,0) AS stockRows, s.physical, s.reserved,
  COALESCE(r.active_reserved,0) AS activeReserved, COALESCE(i.issued,0) AS issued, COALESCE(i.issueDays,0) AS issueDays
FROM keys k
LEFT JOIN stock s ON s.variant_id=k.variant_id
LEFT JOIN active_reserves r ON r.variant_id=k.variant_id
LEFT JOIN issued i ON i.variant_id=k.variant_id
LEFT JOIN catalog_variants v ON v.id=k.variant_id
LEFT JOIN catalog_products p ON p.id=v.product_id
ORDER BY p.name, k.variant_id
LIMIT 6001
`;

export const stockCoverageGapsSql = String.raw`
SELECT
 (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.order_status <> 'deleted' AND o.shipping_status IN ('sent','partially_sent')
    AND SUBSTR(o.shipping_date,1,10) BETWEEN ?2 AND ?3
    AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse')=?1
    AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
    AND NOT EXISTS (SELECT 1 FROM order_dispatch_items di WHERE di.order_item_id=oi.id)
 ) AS unjournaledLines,
 (SELECT COUNT(*) FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
  WHERE di.source_type=?1 AND d.dispatch_date BETWEEN ?2 AND ?3 AND d.status<>'cancelled'
    AND di.quantity>di.cancelled_quantity AND di.variant_id IS NULL) AS unidentifiedDispatches,
 (SELECT COUNT(*) FROM inventory_stock WHERE inventory_source=?1 AND variant_id IS NULL
   AND (quantity<>0 OR reserved_quantity<>0)) AS unidentifiedStock
`;

type CoverageRaw = {
  variantId:number; productId:number|null; product:string; category:string|null; gender:string|null; color:string|null;
  material:string|null; length:string|null; size:string|null; active:number; stockRows:number;
  physical:number|null; reserved:number|null; activeReserved:number; issued:number; issueDays:number;
};
export function coverageMetrics(row:CoverageRaw, days:number, reserveModel:boolean) {
  const reliable = reserveModel && row.stockRows===1 && row.physical!==null && row.reserved!==null
    && row.physical>=0 && row.reserved>=0 && row.reserved===row.activeReserved;
  const free = reliable ? row.physical! - row.reserved! : null;
  // Observed throughput is descriptive, not necessarily demand: unavailable stock
  // and an incomplete historical dispatch journal can suppress recorded issues.
  const rate = row.issued>0 ? row.issued/days : null;
  const enoughHistory = row.issued>=5 && row.issueDays>=3;
  const forecastState = !row.active || !reliable || (free!==null && free<0) ? 'unavailable'
    : row.issued===0 ? 'no-evidence' : free===0 ? 'empty'
    : enoughHistory ? 'estimated' : 'insufficient';
  const daysLeft = forecastState==='empty' ? 0
    : forecastState==='estimated' && rate!==null ? free!/rate : null;
  // A catalogue variant can exist without ever having been stocked at this point.
  const noRecord = row.stockRows===0 && row.activeReserved===0 && row.issued===0;
  const risk = noRecord ? 'not-stocked' : !reliable ? 'check' : !row.active ? 'archived'
    : free!<0 ? 'check'
    : rate===null ? (free!===0 ? 'no-stock' : 'no-evidence')
    : free!===0 ? 'empty' : free!<=3 || (daysLeft!==null && daysLeft<=7) ? 'low'
    : !enoughHistory ? 'insufficient' : 'ok';
  return {...row,free,rate,daysLeft,risk,forecastState};
}
export function coverageWindow(now:Date, days:number) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const midnight=Date.parse(today+'T00:00:00Z');
  return {start:new Date(midnight-days*86400000).toISOString().slice(0,10),end:new Date(midnight-86400000).toISOString().slice(0,10)};
}
export async function readStockCoverage(db:D1Database,url:URL) {
  const source=url.searchParams.get('source')||'warehouse';
  const days=Number(url.searchParams.get('days')||'30');
  if(!['warehouse','boutique'].includes(source)||![30,60,90].includes(days))
    return {ok:false,message:'Выберите склад или бутик и период 30, 60 или 90 дней.'};
  const {start,end}=coverageWindow(new Date(),days);
  const [result,gaps,meta]=await Promise.all([
    db.prepare(stockCoverageSql).bind(source,start,end).all<CoverageRaw>(),
    db.prepare(stockCoverageGapsSql).bind(source,start,end).first<{unjournaledLines:number;unidentifiedDispatches:number;unidentifiedStock:number}>(),
    db.prepare("SELECT value FROM inventory_model_meta WHERE key='human_inventory_v2' LIMIT 1").first<{value:string}>()
  ]);
  const raw=result.results||[];
  if(raw.length>6000)return {ok:false,message:'Слишком много вариантов для полной оценки запасов.'};
  return {ok:true,source,days,start,end,reserveModel:meta?.value==='active',gaps,
    rows:raw.map(r=>coverageMetrics(r,days,meta?.value==='active'))};
}

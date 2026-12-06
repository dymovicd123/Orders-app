import {coverageWindow} from './warehouse-stock-coverage.ts'
import type {CapitalHistory,CapitalRiskState,CapitalTurnoverRow} from '../../shared/warehouse-capital-types.ts'

export const capitalHistorySql=String.raw`
WITH keys AS MATERIALIZED (
 SELECT variant_id FROM inventory_stock WHERE inventory_source IN ('warehouse','boutique') AND variant_id IS NOT NULL AND (quantity<>0 OR reserved_quantity<>0)
 UNION SELECT variant_id FROM inventory_movements WHERE inventory_source IN ('warehouse','boutique') AND variant_id IS NOT NULL AND (date(created_at,'+5 hours')>=?1 OR datetime(created_at) IS NULL)
 UNION SELECT di.variant_id FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id WHERE di.source_type IN ('warehouse','boutique') AND di.variant_id IS NOT NULL AND d.dispatch_date>=?1 AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
 UNION SELECT oi.variant_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.variant_id IS NOT NULL AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
 AND o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent') AND (SUBSTR(o.shipping_date,1,10)>=?1 OR COALESCE(o.shipping_date,'')='') AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
 AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))
), points AS (
 SELECT 'warehouse' AS source UNION ALL SELECT 'boutique'
), current_stock AS (
 SELECT variant_id,inventory_source AS source,COUNT(*) AS n,SUM(quantity) AS qty,
  SUM(CASE WHEN quantity IS NULL OR reserved_quantity IS NULL OR quantity<0 OR reserved_quantity<0 OR reserved_quantity>quantity THEN 1 ELSE 0 END) AS invalid
 FROM inventory_stock WHERE inventory_source IN ('warehouse','boutique') AND variant_id IN (SELECT variant_id FROM keys)
 GROUP BY variant_id,inventory_source
), history AS MATERIALIZED (
 SELECT m.variant_id,m.inventory_source AS source,m.id,m.quantity_delta AS delta,m.quantity_after AS after_qty,
  m.movement_type,m.reference_type,m.reference_id,datetime(m.created_at) AS stamp,date(m.created_at,'+5 hours') AS day
 FROM inventory_movements m JOIN keys k ON k.variant_id=m.variant_id WHERE m.inventory_source IN ('warehouse','boutique')
), anchors AS MATERIALIZED (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp DESC,id DESC) AS rn
 FROM history WHERE day<?1
), recent AS MATERIALIZED (
 SELECT *,LAG(after_qty) OVER(PARTITION BY variant_id,source ORDER BY stamp,id) AS previous,
  ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp DESC,id DESC) AS latest,
  ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp,id) AS earliest
 FROM history WHERE day>=?1
), balances AS MATERIALIZED (
 SELECT k.variant_id,p.source,COALESCE(s.qty,0) AS current_qty,
   COALESCE(a.after_qty,CASE WHEN first.id IS NOT NULL AND first.after_qty-first.delta=0 THEN 0
    WHEN first.id IS NULL AND COALESCE(s.qty,0)=0 THEN 0 ELSE NULL END) AS opening,
   COALESCE(last.after_qty,a.after_qty,CASE WHEN COALESCE(s.qty,0)=0 THEN 0 ELSE NULL END) AS closing,
   CASE WHEN COALESCE(s.n,0)>1 OR COALESCE(s.invalid,0)>0 THEN 1 ELSE 0 END AS stock_error
 FROM keys k CROSS JOIN points p
 LEFT JOIN current_stock s ON s.variant_id=k.variant_id AND s.source=p.source
 LEFT JOIN anchors a ON a.variant_id=k.variant_id AND a.source=p.source AND a.rn=1
 LEFT JOIN recent first ON first.variant_id=k.variant_id AND first.source=p.source AND first.earliest=1
 LEFT JOIN recent last ON last.variant_id=k.variant_id AND last.source=p.source AND last.latest=1
), balance_summary AS MATERIALIZED (
 SELECT variant_id,SUM(opening) AS opening,SUM(current_qty) AS current_qty,
  SUM(CASE WHEN opening IS NULL OR opening<0 OR closing IS NULL OR closing<>current_qty OR stock_error>0 THEN 1 ELSE 0 END) AS errors
 FROM balances GROUP BY variant_id
), movement_summary AS (
 SELECT r.variant_id,
  SUM(CASE WHEN r.after_qty IS NULL OR r.delta IS NULL OR r.after_qty<0
    OR COALESCE(r.previous,b.opening) IS NULL OR r.after_qty-r.delta<>COALESCE(r.previous,b.opening)
    THEN 1 ELSE 0 END) AS errors,
  SUM(CASE WHEN r.delta>0 AND COALESCE(r.reference_type,'') NOT IN ('transfer_in','transfer_out') THEN r.delta ELSE 0 END) AS external_additions,
  SUM(CASE WHEN r.movement_type='sale' AND r.delta<0 THEN -r.delta ELSE 0 END) AS sale_movement_units,
  MAX(r.day) AS last_movement
 FROM recent r JOIN balances b ON b.variant_id=r.variant_id AND b.source=r.source GROUP BY r.variant_id
), transfer_pairs AS (
 SELECT variant_id,reference_id,day,
  CASE WHEN reference_id IS NOT NULL AND reference_id<>'' AND COUNT(*)=2 AND COUNT(DISTINCT source)=2
    AND SUM(delta)=0 AND SUM(CASE WHEN reference_type='transfer_out' AND delta<0 THEN 1 ELSE 0 END)=1
    AND SUM(CASE WHEN reference_type='transfer_in' AND delta>0 THEN 1 ELSE 0 END)=1
    THEN 0 ELSE 1 END AS bad
 FROM recent WHERE reference_type IN ('transfer_in','transfer_out') GROUP BY variant_id,reference_id,day
), transfer_errors AS (
 SELECT variant_id,SUM(bad) AS n FROM transfer_pairs GROUP BY variant_id
), daily_delta AS (
 SELECT variant_id,day,SUM(delta) AS delta FROM recent GROUP BY variant_id,day
), running AS (
 SELECT d.variant_id,b.opening+SUM(d.delta) OVER(PARTITION BY d.variant_id ORDER BY d.day) AS quantity
 FROM daily_delta d JOIN balance_summary b ON b.variant_id=d.variant_id
), daily_min AS (SELECT variant_id,MIN(quantity) AS minimum FROM running GROUP BY variant_id),
 completed_days AS (
 SELECT variant_id,day,SUM(delta) AS delta FROM recent WHERE day<=?2 GROUP BY variant_id,day
), exposure_steps AS (
 SELECT c.variant_id,c.day,b.opening+SUM(c.delta) OVER(PARTITION BY c.variant_id ORDER BY c.day) AS quantity,
 LEAD(c.day,1,date(?2,'+1 day')) OVER(PARTITION BY c.variant_id ORDER BY c.day) AS next_day
 FROM completed_days c JOIN balance_summary b ON b.variant_id=c.variant_id
), exposure AS (
 SELECT variant_id,MIN(day) AS first_day,
 SUM(quantity*(julianday(next_day)-julianday(day))) AS unit_days,
 SUM(CASE WHEN quantity>0 THEN julianday(next_day)-julianday(day) ELSE 0 END) AS positive_days
 FROM exposure_steps GROUP BY variant_id
),
 invalid_dates AS (
 SELECT variant_id,COUNT(*) AS n FROM history WHERE stamp IS NULL GROUP BY variant_id
), dispatch AS (
 SELECT di.variant_id,SUM(di.quantity-di.cancelled_quantity) AS units,MAX(d.dispatch_date) AS last_dispatch
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id JOIN keys k ON k.variant_id=di.variant_id
 WHERE di.source_type IN ('warehouse','boutique') AND d.dispatch_date>=?1 AND d.status<>'cancelled'
  AND di.quantity>di.cancelled_quantity GROUP BY di.variant_id
), legacy AS (
 SELECT oi.variant_id,SUM(oi.quantity) AS units
 FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN keys k ON k.variant_id=oi.variant_id
 WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
  AND (SUBSTR(o.shipping_date,1,10)>=?1 OR COALESCE(o.shipping_date,'')='')
  AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
  AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
  AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))
 GROUP BY oi.variant_id
), dispatch_usage AS MATERIALIZED (
 SELECT movement_id,COUNT(*) AS n FROM order_dispatch_items WHERE movement_id IS NOT NULL GROUP BY movement_id
), dispatch_active_usage AS MATERIALIZED (
 SELECT di.movement_id,COUNT(*) AS n FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 WHERE di.movement_id IS NOT NULL AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity GROUP BY di.movement_id
), dispatch_groups AS MATERIALIZED (
 SELECT d.order_id,di.variant_id,di.source_type FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 GROUP BY d.order_id,di.variant_id,di.source_type
), dispatch_item_quantities AS MATERIALIZED (
 SELECT d.order_id,di.order_item_id,di.variant_id,di.source_type,SUM(di.quantity-di.cancelled_quantity) AS units
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 WHERE d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
 GROUP BY d.order_id,di.order_item_id,di.variant_id,di.source_type
), unique_order_refs AS MATERIALIZED (
 SELECT external_id FROM orders WHERE external_id IS NOT NULL AND external_id<>'' GROUP BY external_id HAVING COUNT(*)=1
), period_dispatch AS (
 SELECT di.variant_id,di.movement_id,di.source_type,di.quantity-di.cancelled_quantity AS units,d.dispatch_date AS day
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 WHERE di.source_type IN ('warehouse','boutique') AND di.variant_id IS NOT NULL
 AND d.dispatch_date BETWEEN ?1 AND ?2 AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
), dispatch_checks AS (
 SELECT d.variant_id,SUM(d.units) AS units,
 SUM(CASE WHEN m.id IS NULL OR m.variant_id IS NOT d.variant_id OR m.inventory_source<>d.source_type OR m.movement_type<>'sale'
 OR m.quantity_delta IS NULL OR m.quantity_delta<>-d.units OR date(m.created_at,'+5 hours') IS NOT d.day
 OR COALESCE(au.n,0)<>1
 THEN 1 ELSE 0 END) AS errors
 FROM period_dispatch d LEFT JOIN inventory_movements m ON m.id=d.movement_id LEFT JOIN dispatch_active_usage au ON au.movement_id=d.movement_id GROUP BY d.variant_id
), completed_sales AS (
 SELECT variant_id,SUM(CASE WHEN movement_type='sale' AND delta<0 THEN -delta ELSE 0 END) AS units
 FROM recent WHERE day<=?2 GROUP BY variant_id
), legacy_order_groups AS MATERIALIZED (
 SELECT o.id AS order_id,o.external_id,oi.variant_id,COALESCE(NULLIF(oi.source_type,''),'warehouse') AS source,
 SUBSTR(o.shipping_date,1,10) AS day,SUM(oi.quantity) AS units
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE o.order_status<>'deleted' AND o.shipping_status='sent'
 AND SUBSTR(o.shipping_date,1,10) BETWEEN ?1 AND ?2
 AND o.external_id IS NOT NULL AND o.external_id<>''
 AND o.external_id IN (SELECT external_id FROM unique_order_refs)
 AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
 AND oi.variant_id IS NOT NULL AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
 GROUP BY o.id,o.external_id,oi.variant_id,source,day
), legacy_movement_groups AS MATERIALIZED (
 SELECT m.reference_id,m.variant_id,m.inventory_source AS source,MIN(date(m.created_at,'+5 hours')) AS day,SUM(-m.quantity_delta) AS units
 FROM inventory_movements m LEFT JOIN dispatch_usage du ON du.movement_id=m.id
 WHERE m.reference_type='order' AND m.movement_type='sale'
 AND m.inventory_source IN ('warehouse','boutique') AND m.variant_id IS NOT NULL
 GROUP BY m.reference_id,m.variant_id,m.inventory_source
 HAVING COUNT(*)=COUNT(date(m.created_at,'+5 hours'))
 AND MIN(date(m.created_at,'+5 hours'))=MAX(date(m.created_at,'+5 hours'))
 AND MIN(date(m.created_at,'+5 hours')) BETWEEN ?1 AND ?2
 AND SUM(CASE WHEN m.quantity_delta IS NULL OR m.quantity_delta>=0 OR du.n IS NOT NULL THEN 1 ELSE 0 END)=0
), verified_legacy AS MATERIALIZED (
 SELECT g.order_id,g.variant_id,g.source,g.units
 FROM legacy_order_groups g JOIN legacy_movement_groups m ON m.reference_id=g.external_id AND m.variant_id=g.variant_id AND m.source=g.source AND m.day=g.day AND m.units=g.units
 LEFT JOIN dispatch_groups d ON d.order_id=g.order_id AND d.variant_id=g.variant_id AND d.source_type=g.source
 WHERE d.order_id IS NULL
), exchange_candidates AS MATERIALIZED (
 SELECT m.id AS movement_id,oi.id AS item_id,oi.variant_id,oi.quantity AS units
 FROM inventory_movements m
 JOIN exchanges e ON CAST(e.id AS TEXT)=m.reference_id AND e.status='completed'
 JOIN orders o ON o.id=e.order_id AND o.order_status<>'deleted'
 JOIN order_items oi ON oi.order_id=o.id AND oi.variant_id=m.variant_id
 AND COALESCE(NULLIF(oi.source_type,''),'warehouse')=m.inventory_source
 LEFT JOIN dispatch_usage du ON du.movement_id=m.id
 WHERE m.reference_type='exchange_new' AND m.movement_type='sale' AND m.quantity_delta<0
 AND m.inventory_source IN ('warehouse','boutique') AND date(m.created_at,'+5 hours') BETWEEN ?1 AND ?2
 AND du.n IS NULL AND COALESCE(oi.is_workshop,0)=0 AND oi.created_at=m.created_at AND oi.quantity=-m.quantity_delta
 AND oi.stock_writeoff_status IN ('written_off','fulfilled','negative','retired_physically_issued')
 AND oi.stock_quantity_before-oi.stock_quantity_after=-m.quantity_delta AND oi.stock_quantity_after=m.quantity_after
 AND (e.new_order_item_id=oi.id OR EXISTS(SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id AND ei.role='new' AND ei.order_item_id=oi.id AND ei.quantity=oi.quantity AND ei.inventory_source=m.inventory_source))
 AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di WHERE di.order_item_id=oi.id)
 AND NOT EXISTS(SELECT 1 FROM verified_legacy v WHERE v.order_id=o.id AND v.variant_id=oi.variant_id AND v.source=m.inventory_source)
), verified_exchange AS MATERIALIZED (
 SELECT c.* FROM exchange_candidates c
 JOIN (SELECT movement_id FROM exchange_candidates GROUP BY movement_id HAVING COUNT(*)=1) m ON m.movement_id=c.movement_id
 JOIN (SELECT item_id FROM exchange_candidates GROUP BY item_id HAVING COUNT(*)=1) i ON i.item_id=c.item_id
), exchange_issued AS (
 SELECT variant_id,SUM(units) AS units FROM verified_exchange GROUP BY variant_id
), legacy_issued AS (
 SELECT variant_id,SUM(units) AS units FROM verified_legacy GROUP BY variant_id
), legacy_checks AS (
 SELECT oi.variant_id,COUNT(*) AS n
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
 AND (SUBSTR(o.shipping_date,1,10) BETWEEN ?1 AND ?2 OR COALESCE(o.shipping_date,'')='')
 AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
 AND oi.variant_id IS NOT NULL AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
 AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))
 AND NOT EXISTS(SELECT 1 FROM verified_exchange x WHERE x.item_id=oi.id)
 AND NOT EXISTS(SELECT 1 FROM verified_legacy v WHERE v.order_id=o.id AND v.variant_id=oi.variant_id AND v.source=COALESCE(NULLIF(oi.source_type,''),'warehouse'))
 AND COALESCE((SELECT q.units FROM dispatch_item_quantities q WHERE q.order_id=o.id AND q.order_item_id=oi.id AND q.variant_id=oi.variant_id AND q.source_type=COALESCE(NULLIF(oi.source_type,''),'warehouse')),0)<>oi.quantity
 GROUP BY oi.variant_id
)
SELECT b.variant_id AS variantId,v.product_id AS productId,COALESCE(p.name,'Без привязки к модели') AS product,v.category AS category,b.opening,b.current_qty AS currentQuantity,
 (b.opening*(julianday(COALESCE(x.first_day,date(?2,'+1 day')))-julianday(?1))+COALESCE(x.unit_days,0))/(julianday(?2)-julianday(?1)+1) AS averageQuantity,
 (CASE WHEN b.opening>0 THEN julianday(COALESCE(x.first_day,date(?2,'+1 day')))-julianday(?1) ELSE 0 END)+COALESCE(x.positive_days,0) AS availableDays,
 MIN(b.opening,COALESCE(d.minimum,b.opening)) AS minimum,
 b.errors+COALESCE(m.errors,0)+COALESCE(t.n,0)+COALESCE(i.n,0) AS errors,
 COALESCE(m.external_additions,0) AS additions,COALESCE(m.sale_movement_units,0) AS movementSales,
 COALESCE(j.units,0) AS journalIssued,COALESCE(l.units,0) AS legacyUnits,
 m.last_movement AS lastMovement,j.last_dispatch AS lastDispatch,
 COALESCE(dc.units,0)+COALESCE(li.units,0)+COALESCE(ei.units,0) AS periodIssued,COALESCE(dc.errors,0)+COALESCE(lc.n,0)+CASE WHEN COALESCE(dc.units,0)+COALESCE(li.units,0)+COALESCE(ei.units,0)<>COALESCE(cs.units,0) THEN 1 ELSE 0 END AS turnoverErrors
FROM balance_summary b LEFT JOIN catalog_variants v ON v.id=b.variant_id LEFT JOIN catalog_products p ON p.id=v.product_id LEFT JOIN exposure x ON x.variant_id=b.variant_id LEFT JOIN movement_summary m ON m.variant_id=b.variant_id
 LEFT JOIN transfer_errors t ON t.variant_id=b.variant_id LEFT JOIN daily_min d ON d.variant_id=b.variant_id
 LEFT JOIN invalid_dates i ON i.variant_id=b.variant_id LEFT JOIN dispatch j ON j.variant_id=b.variant_id
 LEFT JOIN legacy l ON l.variant_id=b.variant_id LEFT JOIN dispatch_checks dc ON dc.variant_id=b.variant_id LEFT JOIN completed_sales cs ON cs.variant_id=b.variant_id LEFT JOIN legacy_checks lc ON lc.variant_id=b.variant_id LEFT JOIN legacy_issued li ON li.variant_id=b.variant_id LEFT JOIN exchange_issued ei ON ei.variant_id=b.variant_id
LIMIT 20001
`
export const capitalHistoryQualitySql=String.raw`
SELECT
 (SELECT COUNT(*) FROM inventory_movements WHERE inventory_source IN ('warehouse','boutique') AND variant_id IS NULL
   AND (date(created_at,'+5 hours')>=?1 OR datetime(created_at) IS NULL)) AS unlinkedMovements,
 (SELECT COUNT(*) FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
   WHERE di.source_type IN ('warehouse','boutique') AND di.variant_id IS NULL AND d.dispatch_date>=?1 AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity) AS unlinkedDispatch,
 (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id=oi.order_id
   WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
    AND (SUBSTR(o.shipping_date,1,10)>=?1 OR COALESCE(o.shipping_date,'')='')
    AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
    AND oi.variant_id IS NULL AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
    AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))) AS unlinkedOrders
`
export type CapitalHistoryRaw={variantId:number;productId?:number|null;product?:string;category?:string|null;periodIssued?:number;turnoverErrors?:number;averageQuantity?:number|null;availableDays?:number|null;opening:number|null;currentQuantity:number;minimum:number|null;errors:number;additions:number;movementSales:number;journalIssued:number;legacyUnits:number;lastMovement:string|null;lastDispatch:string|null}
export type CapitalHistoryQuality={unlinkedMovements:number;unlinkedDispatch:number;unlinkedOrders:number;unscoped?:number;affectedProductIds?:number[]}
export const capitalHistoryScopeSql=String.raw`
WITH unlinked AS (
 SELECT m.product_id AS product_id,m.product_name_snapshot AS snapshot,NULL AS material
 FROM inventory_movements m WHERE m.inventory_source IN ('warehouse','boutique') AND m.variant_id IS NULL
  AND (date(m.created_at,'+5 hours')>=?1 OR datetime(m.created_at) IS NULL)
 UNION ALL
 SELECT oi.product_id,oi.product_name_snapshot,oi.material_snapshot
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 LEFT JOIN order_items oi ON oi.id=di.order_item_id AND oi.order_id=d.order_id
 WHERE di.source_type IN ('warehouse','boutique') AND di.variant_id IS NULL AND d.dispatch_date>=?1
  AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
 UNION ALL
 SELECT oi.product_id,oi.product_name_snapshot,oi.material_snapshot
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE o.order_status<>'deleted' AND o.shipping_status IN ('sent','partially_sent')
  AND (SUBSTR(o.shipping_date,1,10)>=?1 OR COALESCE(o.shipping_date,'')='')
  AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse') IN ('warehouse','boutique')
  AND oi.variant_id IS NULL AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
  AND (o.shipping_status='sent' OR oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued'))
), scoped AS (
 SELECT CASE WHEN p.id>0 AND TRIM(COALESCE(u.snapshot,''))<>'' AND TRIM(u.snapshot)=TRIM(p.name) THEN p.id
 WHEN p.id>0 AND TRIM(COALESCE(u.material,''))<>'' AND TRIM(COALESCE(p.name,''))<>''
 AND TRIM(TRIM(u.snapshot),'«»')=TRIM(u.material)||' — '||TRIM(p.name) THEN p.id
 WHEN u.product_id IS NULL AND TRIM(COALESCE(u.snapshot,''))<>'' THEN (SELECT CASE WHEN COUNT(*)=1 THEN MIN(cp.id) END FROM catalog_products cp WHERE TRIM(cp.name)=TRIM(u.snapshot))
 ELSE NULL END AS productId
 FROM unlinked u LEFT JOIN catalog_products p ON p.id=u.product_id
)
SELECT productId,COUNT(*) AS n FROM scoped GROUP BY productId LIMIT 20001
`;
export function scopeCapitalQuality(quality:CapitalHistoryQuality|null,scopes:{productId:number|null;n:number}[]):CapitalHistoryQuality|null{
 if(!quality)return null
 const total=quality.unlinkedMovements+quality.unlinkedDispatch+quality.unlinkedOrders
 if(scopes.reduce((n,r)=>n+r.n,0)!==total||scopes.length>20000)return {...quality,unscoped:total,affectedProductIds:[]}
 return {...quality,unscoped:scopes.filter(r=>r.productId===null||r.productId<=0).reduce((n,r)=>n+r.n,0),affectedProductIds:scopes.flatMap(r=>r.productId!==null&&r.productId>0?[r.productId]:[])}
}
export function capitalHistoryBlocked(raw:CapitalHistoryRaw|undefined,quality:CapitalHistoryQuality|null){
 if(!quality)return true
 const total=quality.unlinkedMovements+quality.unlinkedDispatch+quality.unlinkedOrders
 if(total===0)return false
 if(quality.unscoped===undefined||quality.unscoped>0||!quality.affectedProductIds?.length||!raw?.productId)return true
 return quality.affectedProductIds.includes(raw.productId)
}
export function classifyCapitalHistory(raw:CapitalHistoryRaw|undefined,physical:number,free:number,quality:CapitalHistoryQuality|null):CapitalHistory{
 const upper=raw?raw.journalIssued+raw.movementSales+raw.legacyUnits:null
 const base={opening:raw?.opening??null,minimum:raw?.minimum??null,journalIssued:raw?.journalIssued??null,outflowUpper:upper,additions:raw?.additions??null,lastMovement:raw?.lastMovement??null,lastDispatch:raw?.lastDispatch??null}
 let state:CapitalRiskState='unknown'
 if(raw&&quality&&raw.errors===0&&raw.currentQuantity===physical&&raw.opening!==null&&raw.minimum!==null&&!capitalHistoryBlocked(raw,quality)){
   if(raw.opening<=0||raw.minimum<=0)state='new'
   else if(upper===0)state=raw.additions===0?'idle':'replenished'
   else if(upper!==null&&free>=upper*3)state='slow'
   else if(upper!==null&&free>=upper*2)state='excess'
   else state='other'
 }
 const verified=state!=='unknown';
 return {...base,state,averageQuantity:verified?raw?.averageQuantity??null:null,availableDays:verified?raw?.availableDays??null:null}
}
export function capitalTurnoverRow(raw:CapitalHistoryRaw,quality:CapitalHistoryQuality|null):CapitalTurnoverRow{
 const reliable=!!raw.productId&&raw.errors===0&&!capitalHistoryBlocked(raw,quality)&&raw.averageQuantity!=null&&Number.isFinite(raw.averageQuantity)&&raw.averageQuantity>=0&&raw.minimum!==null&&raw.minimum>=0&&raw.opening!==null&&raw.turnoverErrors===0&&raw.periodIssued!=null&&Number.isSafeInteger(raw.periodIssued)&&raw.periodIssued>=0
 return {variantId:raw.variantId,productId:raw.productId??null,product:raw.product||'Без привязки к модели',category:raw.category||'unknown',currentQuantity:raw.currentQuantity,averageQuantity:reliable?raw.averageQuantity!:null,issued:reliable?raw.periodIssued!:null}
}
export async function readCapitalHistory(db:D1Database,days:60|90,now:Date){
 const {start,end}=coverageWindow(now,days)
 const [result,quality,scopes]=await Promise.all([db.prepare(capitalHistorySql).bind(start,end).all<CapitalHistoryRaw>(),db.prepare(capitalHistoryQualitySql).bind(start).first<CapitalHistoryQuality>(),db.prepare(capitalHistoryScopeSql).bind(start).all<{productId:number|null;n:number}>()])
 const rows=result.results||[]
 if(rows.length>20000)throw Error('Слишком много товаров для полной оценки истории запасов.')
 return {days,start,end,quality:scopeCapitalQuality(quality,scopes.results||[]),rows:new Map(rows.map(r=>[r.variantId,r]))}
}

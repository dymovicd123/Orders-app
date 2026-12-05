import {coverageWindow} from './warehouse-stock-coverage.ts'
import type {CapitalHistory,CapitalRiskState} from '../../shared/warehouse-capital-types.ts'

export const capitalHistorySql=String.raw`
WITH keys AS (
 SELECT DISTINCT variant_id FROM inventory_stock WHERE inventory_source IN ('warehouse','boutique') AND variant_id IS NOT NULL AND quantity>0
), points AS (
 SELECT 'warehouse' AS source UNION ALL SELECT 'boutique'
), current_stock AS (
 SELECT variant_id,inventory_source AS source,COUNT(*) AS n,SUM(quantity) AS qty,
  SUM(CASE WHEN quantity IS NULL OR reserved_quantity IS NULL OR quantity<0 OR reserved_quantity<0 OR reserved_quantity>quantity THEN 1 ELSE 0 END) AS invalid
 FROM inventory_stock WHERE inventory_source IN ('warehouse','boutique') AND variant_id IN (SELECT variant_id FROM keys)
 GROUP BY variant_id,inventory_source
), history AS (
 SELECT m.variant_id,m.inventory_source AS source,m.id,m.quantity_delta AS delta,m.quantity_after AS after_qty,
  m.movement_type,m.reference_type,m.reference_id,datetime(m.created_at) AS stamp,date(m.created_at,'+5 hours') AS day
 FROM inventory_movements m JOIN keys k ON k.variant_id=m.variant_id WHERE m.inventory_source IN ('warehouse','boutique')
), anchors AS (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp DESC,id DESC) AS rn
 FROM history WHERE day<?1
), recent AS (
 SELECT *,LAG(after_qty) OVER(PARTITION BY variant_id,source ORDER BY stamp,id) AS previous,
  ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp DESC,id DESC) AS latest,
  ROW_NUMBER() OVER(PARTITION BY variant_id,source ORDER BY stamp,id) AS earliest
 FROM history WHERE day>=?1
), balances AS (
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
), balance_summary AS (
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
)
SELECT b.variant_id AS variantId,b.opening,b.current_qty AS currentQuantity,
 MIN(b.opening,COALESCE(d.minimum,b.opening)) AS minimum,
 b.errors+COALESCE(m.errors,0)+COALESCE(t.n,0)+COALESCE(i.n,0) AS errors,
 COALESCE(m.external_additions,0) AS additions,COALESCE(m.sale_movement_units,0) AS movementSales,
 COALESCE(j.units,0) AS journalIssued,COALESCE(l.units,0) AS legacyUnits,
 m.last_movement AS lastMovement,j.last_dispatch AS lastDispatch
FROM balance_summary b LEFT JOIN movement_summary m ON m.variant_id=b.variant_id
 LEFT JOIN transfer_errors t ON t.variant_id=b.variant_id LEFT JOIN daily_min d ON d.variant_id=b.variant_id
 LEFT JOIN invalid_dates i ON i.variant_id=b.variant_id LEFT JOIN dispatch j ON j.variant_id=b.variant_id
 LEFT JOIN legacy l ON l.variant_id=b.variant_id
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
export type CapitalHistoryRaw={variantId:number;opening:number|null;currentQuantity:number;minimum:number|null;errors:number;additions:number;movementSales:number;journalIssued:number;legacyUnits:number;lastMovement:string|null;lastDispatch:string|null}
export type CapitalHistoryQuality={unlinkedMovements:number;unlinkedDispatch:number;unlinkedOrders:number}
export function classifyCapitalHistory(raw:CapitalHistoryRaw|undefined,physical:number,free:number,quality:CapitalHistoryQuality|null):CapitalHistory{
 const upper=raw?raw.journalIssued+raw.movementSales+raw.legacyUnits:null
 const base={opening:raw?.opening??null,minimum:raw?.minimum??null,journalIssued:raw?.journalIssued??null,outflowUpper:upper,additions:raw?.additions??null,lastMovement:raw?.lastMovement??null,lastDispatch:raw?.lastDispatch??null}
 let state:CapitalRiskState='unknown'
 if(raw&&quality&&raw.errors===0&&raw.currentQuantity===physical&&raw.opening!==null&&raw.minimum!==null&&quality.unlinkedMovements+quality.unlinkedDispatch+quality.unlinkedOrders===0){
   if(raw.opening<=0||raw.minimum<=0)state='new'
   else if(upper===0)state=raw.additions===0?'idle':'replenished'
   else if(upper!==null&&free>=upper*3)state='slow'
   else if(upper!==null&&free>=upper*2)state='excess'
   else state='other'
 }
 return {...base,state}
}
export async function readCapitalHistory(db:D1Database,days:60|90,now:Date){
 const {start,end}=coverageWindow(now,days)
 const [result,quality]=await Promise.all([db.prepare(capitalHistorySql).bind(start).all<CapitalHistoryRaw>(),db.prepare(capitalHistoryQualitySql).bind(start).first<CapitalHistoryQuality>()])
 const rows=result.results||[]
 if(rows.length>20000)throw Error('Слишком много товаров для полной оценки истории запасов.')
 return {days,start,end,quality,rows:new Map(rows.map(r=>[r.variantId,r]))}
}

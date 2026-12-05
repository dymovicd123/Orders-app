import {readModelTrendHistory} from './warehouse-model-trend-history.ts'
import {buildModelDemand} from '../../shared/model-stock-demand.ts'
import {stockExposureSql,verifiedAvailableDays,type StockExposure} from './warehouse-stock-exposure.ts'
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
), dispatch_lines AS (
  SELECT di.variant_id, d.order_id, d.dispatch_date, di.quantity-di.cancelled_quantity AS units,
    CASE WHEN o.sales_channel IN ('retail','wholesale') THEN o.sales_channel ELSE 'unknown' END AS channel,
    CASE WHEN EXISTS (
      SELECT 1 FROM exchanges e
      WHERE e.order_id=d.order_id AND (
        e.new_order_item_id=di.order_item_id OR EXISTS (
          SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id AND ei.role='new' AND ei.order_item_id=di.order_item_id
        )
      )
    ) THEN 1 ELSE 0 END AS replacement
  FROM order_dispatch_items di
  JOIN order_dispatches d ON d.id=di.dispatch_id
  LEFT JOIN orders o ON o.id=d.order_id
  WHERE di.source_type=?1 AND di.variant_id IS NOT NULL
    AND d.dispatch_date BETWEEN ?2 AND ?3
    AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
), issued AS (
  SELECT variant_id, SUM(units) AS issued, COUNT(DISTINCT dispatch_date) AS issueDays,
    SUM(CASE WHEN channel='retail' THEN units ELSE 0 END) AS retailIssued,
    SUM(CASE WHEN channel='wholesale' THEN units ELSE 0 END) AS wholesaleIssued,
    SUM(CASE WHEN channel='unknown' THEN units ELSE 0 END) AS unknownChannelIssued,
    SUM(CASE WHEN replacement=1 THEN units ELSE 0 END) AS replacementIssued,
    SUM(CASE WHEN channel='retail' AND replacement=0 THEN units ELSE 0 END) AS regularRetailIssued,
    COUNT(DISTINCT CASE WHEN channel='retail' AND replacement=0 THEN dispatch_date END) AS regularRetailDays,
    COUNT(DISTINCT CASE WHEN channel='retail' AND replacement=0 THEN order_id END) AS regularRetailOrders,
    MAX(dispatch_date) AS lastIssueDate
  FROM dispatch_lines GROUP BY variant_id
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
  COALESCE(r.active_reserved,0) AS activeReserved, COALESCE(i.issued,0) AS issued, COALESCE(i.issueDays,0) AS issueDays,
  COALESCE(i.retailIssued,0) AS retailIssued, COALESCE(i.wholesaleIssued,0) AS wholesaleIssued,
  COALESCE(i.unknownChannelIssued,0) AS unknownChannelIssued, COALESCE(i.replacementIssued,0) AS replacementIssued,
  COALESCE(i.regularRetailIssued,0) AS regularRetailIssued, COALESCE(i.regularRetailDays,0) AS regularRetailDays,
  COALESCE(i.regularRetailOrders,0) AS regularRetailOrders, i.lastIssueDate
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
WITH candidate AS (
 SELECT oi.id,oi.variant_id,oi.quantity
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE o.order_status<>'deleted'
   AND (o.shipping_status='sent' OR (o.shipping_status='partially_sent'
     AND oi.stock_writeoff_status IN ('fulfilled','written_off','negative','retired_physically_issued')))
   AND SUBSTR(o.shipping_date,1,10) BETWEEN ?2 AND ?3
   AND COALESCE(oi.is_workshop,0)=0 AND COALESCE(NULLIF(oi.source_type,''),'warehouse')=?1
   AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
), coverage AS (
 SELECT c.id,c.variant_id,c.quantity,
   COALESCE((SELECT SUM(di.quantity-di.cancelled_quantity)
     FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
     WHERE di.order_item_id=c.id AND di.source_type=?1 AND di.variant_id IS c.variant_id
       AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
   ),0) AS journalQty
 FROM candidate c
)
SELECT
 (SELECT COUNT(*) FROM coverage WHERE journalQty=0) AS unjournaledLines,
 (SELECT COUNT(*) FROM coverage WHERE journalQty>0 AND journalQty<quantity) AS partiallyJournaledLines,
 (SELECT COUNT(*) FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
  WHERE di.source_type=?1 AND d.dispatch_date BETWEEN ?2 AND ?3 AND d.status<>'cancelled'
    AND di.quantity>di.cancelled_quantity AND di.variant_id IS NULL) AS unidentifiedDispatches,
 (SELECT COUNT(*) FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id LEFT JOIN orders o ON o.id=d.order_id
  WHERE di.source_type=?1 AND d.dispatch_date BETWEEN ?2 AND ?3 AND d.status<>'cancelled'
    AND di.quantity>di.cancelled_quantity AND (o.sales_channel IS NULL OR o.sales_channel NOT IN ('retail','wholesale'))) AS unknownChannelDispatches,
 (SELECT COUNT(*) FROM inventory_stock WHERE inventory_source=?1 AND variant_id IS NULL
   AND (quantity<>0 OR reserved_quantity<>0)) AS unidentifiedStock,
 (SELECT json_group_array(variant_id) FROM (
   SELECT CASE WHEN v.id IS NULL THEN NULL ELSE c.variant_id END AS variant_id
   FROM coverage c LEFT JOIN catalog_variants v ON v.id=c.variant_id
   WHERE c.journalQty<c.quantity
   UNION
   SELECT CASE WHEN v.id IS NULL THEN NULL ELSE di.variant_id END AS variant_id
   FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
   LEFT JOIN orders o ON o.id=d.order_id LEFT JOIN catalog_variants v ON v.id=di.variant_id
   WHERE di.source_type=?1 AND d.dispatch_date BETWEEN ?2 AND ?3 AND d.status<>'cancelled'
     AND di.quantity>di.cancelled_quantity AND (di.variant_id IS NULL OR o.sales_channel IS NULL OR o.sales_channel NOT IN ('retail','wholesale'))
 )) AS gapVariantIds
`;

type CoverageGaps = {unjournaledLines:number;partiallyJournaledLines:number;unidentifiedDispatches:number;unknownChannelDispatches:number;unidentifiedStock:number;gapVariantIds?:string};
export function incompleteCoverageHistory(gaps:CoverageGaps|null|undefined) {
  return !gaps || gaps.unjournaledLines>0 || gaps.partiallyJournaledLines>0 || gaps.unidentifiedDispatches>0 || gaps.unknownChannelDispatches>0;
}
export function coverageGapScope(gaps:CoverageGaps|null|undefined) {
  const variantIds=new Set<number>();
  if(!incompleteCoverageHistory(gaps))return {global:false,variantIds};
  try {
    const ids:unknown=JSON.parse(gaps?.gapVariantIds??'null');
    if(!Array.isArray(ids)||!ids.length||ids.some(id=>id===null||!Number.isSafeInteger(id)||id<=0))return {global:true,variantIds};
    for(const id of ids)variantIds.add(id);
    return {global:false,variantIds};
  } catch {return {global:true,variantIds};}
}
export function variantCoverageIncomplete(scope:ReturnType<typeof coverageGapScope>,variantId:number){
  return scope.global||scope.variantIds.has(variantId);
}
type CoverageRaw = {
  variantId:number; productId:number|null; product:string; category:string|null; gender:string|null; color:string|null;
  material:string|null; length:string|null; size:string|null; active:number; stockRows:number;
  physical:number|null; reserved:number|null; activeReserved:number; issued:number; issueDays:number;
  retailIssued:number; wholesaleIssued:number; unknownChannelIssued:number; replacementIssued:number;
  regularRetailIssued:number; regularRetailDays:number; regularRetailOrders:number; lastIssueDate:string|null;
};
export function coverageMetrics(row:CoverageRaw, days:number, reserveModel:boolean, historyIncomplete=false) {
  const reliable = reserveModel && row.stockRows===1 && row.physical!==null && row.reserved!==null
    && row.physical>=0 && row.reserved>=0 && row.reserved===row.activeReserved;
  const free = reliable ? row.physical! - row.reserved! : null;
  const rate = !historyIncomplete && row.regularRetailIssued>0 ? row.regularRetailIssued/days : null;
  const enoughHistory = row.regularRetailIssued>=5 && row.regularRetailDays>=3 && row.regularRetailOrders>=3;
  const forecastState = !row.active || !reliable || (free!==null && free<0) ? 'unavailable'
    : free===0 && row.issued>0 ? 'empty'
    : historyIncomplete ? 'history-gap'
    : row.issued===0 ? 'no-evidence'
    : enoughHistory ? 'estimated' : 'insufficient';
  const daysLeft = forecastState==='empty' ? 0
    : forecastState==='estimated' && rate!==null ? free!/rate : null;
  const noRecord = row.stockRows===0 && row.activeReserved===0 && row.issued===0;
  const risk = noRecord ? 'not-stocked' : !reliable ? 'check' : !row.active ? 'archived'
    : free!<0 ? 'check'
    : free===0 ? (row.issued>0?'empty':'no-stock')
    : historyIncomplete ? 'insufficient'
    : row.issued===0 ? 'no-evidence'
    : !enoughHistory ? 'insufficient'
    : daysLeft!==null && daysLeft<=7 ? 'low' : 'ok';
  return {...row,free,rate,daysLeft,risk,forecastState,historyIncomplete};
}
function exposureForecast(row:CoverageRaw, days:30|90, reserveModel:boolean, historyIncomplete:boolean, exposure?:StockExposure){
 const base=coverageMetrics(row,days,reserveModel,historyIncomplete)
 const available=verifiedAvailableDays(row,exposure,days)
 const indicativeDays=base.free!==null&&base.free>0&&row.active&&available!==null&&available>0&&row.regularRetailIssued>0?base.free*available/row.regularRetailIssued:null
 const details={forecastDays:days,forecastAvailableDays:available,forecastIssued:row.regularRetailIssued,indicativeDays}
 if(base.free===null||base.free<=0||!row.active)return {...base,...details,rate:null}
 if(!historyIncomplete&&row.regularRetailIssued===0)return {...base,...details,rate:null,daysLeft:null}
 if(historyIncomplete||available===null)return {...base,...details,rate:null,daysLeft:null,risk:'insufficient',forecastState:'history-gap' as const}
 const enough=available>=7&&row.regularRetailIssued>=5&&row.regularRetailDays>=3&&row.regularRetailOrders>=3
 const rate=available>0&&row.regularRetailIssued>0?row.regularRetailIssued/available:null
 if(!enough||rate===null)return {...base,...details,rate,daysLeft:null,risk:base.forecastState==='no-evidence'?'no-evidence':'insufficient',forecastState:base.forecastState==='no-evidence'?'no-evidence' as const:'insufficient' as const}
 const daysLeft=base.free/rate
 return {...base,...details,rate,daysLeft,risk:daysLeft<=7?'low':'ok',forecastState:'estimated' as const}
}
export function unifiedCoverageMetrics(row:CoverageRaw, reserveModel:boolean, historyIncomplete:boolean, longer?:CoverageRaw, longerIncomplete=true, exposure?:StockExposure, longerExposure?:StockExposure){
 const recent=exposureForecast(row,30,reserveModel,historyIncomplete,exposure)
 if(recent.forecastState==='insufficient'&&row.regularRetailIssued>0&&!historyIncomplete&&!longerIncomplete&&longer&&longer.variantId===row.variantId&&longer.physical===row.physical&&longer.reserved===row.reserved&&longer.activeReserved===row.activeReserved){
   const estimate=exposureForecast(longer,90,reserveModel,false,longerExposure)
   if(estimate.forecastState==='estimated'){const hitWarning=row.active&&recent.free!==null&&recent.free>=0&&row.regularRetailIssued>=3&&(recent.free<3||estimate.daysLeft!==null&&estimate.daysLeft<=7);return {...recent,rate:estimate.rate,daysLeft:estimate.daysLeft,risk:hitWarning?'low':estimate.risk,hitWarning,forecastState:estimate.forecastState,forecastDays:estimate.forecastDays,forecastAvailableDays:estimate.forecastAvailableDays,forecastIssued:estimate.forecastIssued}}
 }
 const candidate=recent.daysLeft??recent.indicativeDays
 if(row.active&&recent.free!==null&&recent.free>=0&&row.regularRetailIssued>=3&&(recent.free<3||(candidate!==null&&candidate<=7))&&recent.risk!=='check')return {...recent,risk:recent.free===0?'empty':'low',hitWarning:true}
 return recent
}
export function coverageWindow(now:Date, days:number) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const midnight=Date.parse(today+'T00:00:00Z');
  return {start:new Date(midnight-days*86400000).toISOString().slice(0,10),end:new Date(midnight-86400000).toISOString().slice(0,10)};
}
export async function readStockCoverage(db:D1Database,url:URL) {
  const source=url.searchParams.get('source')||'warehouse';
  const days=30;
  if(!['warehouse','boutique'].includes(source))return {ok:false,message:'Выберите склад или бутик.'};
  const now=new Date();
  const {start,end}=coverageWindow(now,days);
  const [result,gaps,meta,demand]=await Promise.all([
    db.prepare(stockCoverageSql).bind(source,start,end).all<CoverageRaw>(),
    db.prepare(stockCoverageGapsSql).bind(source,start,end).first<CoverageGaps>(),
    db.prepare("SELECT value FROM inventory_model_meta WHERE key='human_inventory_v2' LIMIT 1").first<{value:string}>(),
    readModelTrendHistory(db,start,end,'retail')
  ]);
  const raw=result.results||[];
  if(raw.length>6000)return {ok:false,message:'Слишком много вариантов для полной оценки запасов.'};
  const historyIncomplete=incompleteCoverageHistory(gaps);
  const scope=coverageGapScope(gaps);
  const blocked=(r:CoverageRaw)=>variantCoverageIncomplete(scope,r.variantId);
  const reserveModel=meta?.value==='active';
  const readExposure=async (from:string)=>{
    const x=await db.prepare(stockExposureSql).bind(source,from,end).all<StockExposure>();
    return new Map((x.results||[]).length>6000?[]:(x.results||[]).map(r=>[r.variantId,r] as const));
  };
  const exposure=reserveModel&&raw.some(r=>r.regularRetailIssued>0&&r.physical!==null&&r.physical>0)?await readExposure(start):new Map<number,StockExposure>();
  const needsLonger=reserveModel&&raw.some(r=>!blocked(r)&&r.regularRetailIssued>0&&unifiedCoverageMetrics(r,true,false,undefined,true,exposure.get(r.variantId)).forecastState==='insufficient');
  let longer=new Map<number,CoverageRaw>(),longerExposure=new Map<number,StockExposure>(),longerScope:ReturnType<typeof coverageGapScope>=coverageGapScope(null);
  if(needsLonger){
    const wide=coverageWindow(now,90);
    const [old,oldGaps]=await Promise.all([
      db.prepare(stockCoverageSql).bind(source,wide.start,end).all<CoverageRaw>(),
      db.prepare(stockCoverageGapsSql).bind(source,wide.start,end).first<CoverageGaps>()
    ]);
    if((old.results||[]).length<=6000){longer=new Map((old.results||[]).map(r=>[r.variantId,r]));longerScope=coverageGapScope(oldGaps);if(!longerScope.global)longerExposure=await readExposure(wide.start);}
  }
  const modelDemand=buildModelDemand(demand.rows,demand.quality,raw,source);
  return {ok:true,source,days,start,end,reserveModel,gaps,historyIncomplete,modelDemand,demandQuality:demand.quality,
    rows:raw.map(r=>unifiedCoverageMetrics(r,reserveModel,blocked(r),longer.get(r.variantId),variantCoverageIncomplete(longerScope,r.variantId),exposure.get(r.variantId),longerExposure.get(r.variantId)))};
}

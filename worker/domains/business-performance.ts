import {wholesaleTargetReady,wholesaleTargetTable} from './target.ts'
import {estimateBusinessFees,type FeePayment} from '../../shared/business-fees.ts'
import {orderProfitOrdersSql,orderProfitItemsSql,orderProfitItemsWithSnapshotsSql,summarizeOrderProfit,type CohortItem,type ArchivedSales} from './order-profit-cohort.ts'
import {readOrderRevenueBridge} from './order-revenue-bridge.ts'
import {readRealizedPerformance} from './realized-profit.ts'
import {automaticProfit} from '../../shared/automatic-profit.ts'
import {readDeliveryExpensesForPeriod,deliveryExpenseSchemaAvailable} from './delivery-expenses.ts'
import {parseReportDateRange} from './activity.ts'
import {readFinanceChannel} from './finance-channel.ts'
import {invalidWholesaleMarginOrders} from './wholesale-lifecycle-margin.ts'
import {summarizePerformance} from '../../shared/business-performance.ts'
import type {PerformanceSnapshot,PerformanceOrder,PerformanceLine} from '../../shared/business-performance.ts'
const selectedSql=String.raw`
SELECT o.id,o.sales_channel,o.total_amount,o.pricing_mode,
 CASE WHEN EXISTS(SELECT 1 FROM returns r WHERE r.order_id=o.id AND COALESCE(r.status,'completed')<>'cancelled')
 OR EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id AND COALESCE(e.status,'completed')<>'cancelled')
 OR EXISTS(SELECT 1 FROM return_v2_postings v WHERE v.order_id=o.id)
 OR EXISTS(SELECT 1 FROM return_v2_unified_postings v WHERE v.order_id=o.id)
 OR EXISTS(SELECT 1 FROM critical_operations c WHERE c.target_type='order' AND c.target_id=o.id AND c.status='started')
 THEN 1 ELSE 0 END AS changed
 FROM orders o WHERE o.order_status<>'deleted' AND o.shipping_status='sent'
 AND o.order_date BETWEEN ?1 AND ?2 AND (?3='all' OR o.sales_channel=?3)
 ORDER BY o.id LIMIT 3001
`;
export const performanceOrdersSql=selectedSql
export const performanceOrdersByShipmentSql=selectedSql.replace('o.order_date BETWEEN','SUBSTR(o.shipping_date,1,10) BETWEEN')
export const performanceLinesSql=String.raw`
SELECT oi.order_id AS orderId,COALESCE(NULLIF(TRIM(oi.product_name_snapshot),''),'Без названия') AS product,
 oi.quantity,oi.line_total AS revenue,oi.unit_price AS unitPrice,
 CASE WHEN o.sales_channel='wholesale' THEN oi.wholesale_unit_cost_snapshot
 WHEN o.sales_channel='retail' THEN (
  SELECT CASE WHEN COUNT(*)=1 AND typeof(MAX(ep.cost_price))='integer' AND MAX(ep.cost_price)>=0 THEN MAX(ep.cost_price) ELSE NULL END
  FROM catalog_variants cv JOIN catalog_products p ON p.id=cv.product_id
  JOIN catalog_stock_positions sp ON sp.id=cv.stock_position_id AND sp.product_id=cv.product_id
  JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id AND ep.category=cv.category
  WHERE cv.id=oi.variant_id AND cv.product_id=oi.product_id AND TRIM(COALESCE(oi.product_name_snapshot,''))=TRIM(p.name)
 ) ELSE NULL END AS cost
 FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE oi.order_id IN(SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND oi.quantity>0
 ORDER BY oi.order_id,oi.id LIMIT 12001
`;

export const performanceLinesWithSnapshotsSql=performanceLinesSql.replace('oi.quantity,oi.line_total AS revenue,oi.unit_price AS unitPrice,',String.raw`
 oi.quantity,oi.line_total AS revenue,oi.unit_price AS unitPrice,
 CASE WHEN o.sales_channel='retail' THEN (
  SELECT SUM((di.quantity-di.cancelled_quantity)*s.unit_cost)
  FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
  LEFT JOIN retail_dispatch_cost_snapshots s ON s.dispatch_id=di.dispatch_id AND s.order_item_id=di.order_item_id
  WHERE di.order_item_id=oi.id AND d.order_id=o.id AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
  HAVING SUM(di.quantity-di.cancelled_quantity)=oi.quantity
   AND SUM(CASE WHEN s.dispatch_id IS NULL OR s.order_id<>o.id OR s.variant_id IS NOT oi.variant_id
    OR di.variant_id IS NOT oi.variant_id OR s.source_type<>di.source_type OR s.quantity<>di.quantity
    OR s.unit_price IS NOT oi.unit_price OR s.unit_cost IS NULL OR typeof(s.unit_cost)<>'integer' OR s.unit_cost<0
    THEN 1 ELSE 0 END)=0
 ) ELSE NULL END AS snapshotCostTotal,
`)

export const performanceDdsSql=String.raw`
SELECT CASE WHEN e.kind='expense' THEN e.category ELSE original.category END AS category,
 CASE WHEN e.kind='expense' THEN e.article ELSE original.article END AS article,
 SUM(CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END) AS amount
 FROM dds_entries e LEFT JOIN dds_entries original ON original.id=e.reverses_entry_id
 WHERE e.business_date BETWEEN ?1 AND ?2 AND e.kind IN ('expense','reversal_expense')
 GROUP BY 1,2 ORDER BY amount DESC,1,2
`;
export const performanceWorkshopSql=String.raw`
SELECT COALESCE(SUM(CASE WHEN event_type IN ('completion','price_adjustment','completion_reversal') THEN amount_delta ELSE 0 END),0) AS charged,
 COALESCE(SUM(CASE WHEN event_type IN ('payment','payment_reversal') THEN -amount_delta ELSE 0 END),0) AS paid,
 COALESCE(SUM(CASE WHEN event_type='completion' AND amount_delta IS NULL AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events r WHERE r.related_event_id=w.id AND r.event_type IN ('completion_reversal','price_adjustment')) THEN 1 ELSE 0 END),0) AS unpriced
 FROM workshop_settlement_events w WHERE business_date BETWEEN ?1 AND ?2
`;
export const performanceTargetSql=String.raw`
SELECT campaign_type AS type,SUM(budget_kzt_minor) AS kztMinor,SUM(budget_usd_minor) AS usdMinor,COUNT(budget_kzt_minor) AS days,
 SUM(CASE WHEN COALESCE(budget_usd_minor,0)>0 AND COALESCE(budget_kzt_minor,0)=0 THEN 1 ELSE 0 END) AS usdWithoutKztDays
 FROM target_daily_metrics WHERE business_date BETWEEN ?1 AND ?2 GROUP BY campaign_type
`;
type TargetExpense={type:string;kztMinor:number|null;usdMinor:number|null;days:number;usdWithoutKztDays:number}
async function readPerformanceTarget(db:D1Database,start:string,end:string){
 const [retail,ready]=await Promise.all([db.prepare(performanceTargetSql).bind(start,end).all<TargetExpense>(),wholesaleTargetReady(db)])
 const wholesale=ready?await db.prepare(performanceTargetSql.replace('target_daily_metrics',wholesaleTargetTable)).bind(start,end).all<TargetExpense>():null
 return {results:[...(retail.results||[]),...(wholesale?.results||[])]}
}
export async function readBusinessPerformance(db:D1Database,url:URL,basis:'order'|'shipment'='order',includeAutomatic=false):Promise<PerformanceSnapshot|{ok:false;message:string}>{
 const {startDate,endDate}=parseReportDateRange(url),channel=readFinanceChannel(url)
 if(Date.parse(endDate)-Date.parse(startDate)>366*86400000)return {ok:false,message:'Выберите период не более года.'}
 if(basis==='order'){
  const orders=(await db.prepare(orderProfitOrdersSql).bind(startDate,endDate,channel).all<PerformanceOrder>()).results||[]
  if(orders.length>3000)return {ok:false,message:'Выберите период до 3000 заказов.'}
  const captureAvailable=await db.prepare("SELECT 1 AS n FROM sqlite_master WHERE type='table' AND name='retail_dispatch_cost_snapshots'").first()
  const [items,invalid,archives,dds,workshop,target,operations,deliveryReady]=await Promise.all([
   db.prepare(captureAvailable?orderProfitItemsWithSnapshotsSql:orderProfitItemsSql).bind(JSON.stringify(orders.map(o=>o.id))).all<CohortItem>(),
   invalidWholesaleMarginOrders(db,orders.filter(o=>o.sales_channel==='wholesale').map(o=>o.id)),
   db.prepare("SELECT sales_channel AS channel,COUNT(*) n,COALESCE(SUM(total_amount),0) revenue FROM retained_sales_finance_only WHERE order_date BETWEEN ?1 AND ?2 AND (?3='all' OR sales_channel=?3) GROUP BY sales_channel").bind(startDate,endDate,channel).all<ArchivedSales>(),
   db.prepare(performanceDdsSql).bind(startDate,endDate).all<{category:string;article:string;amount:number}>(),
   db.prepare(performanceWorkshopSql).bind(startDate,endDate).first<{charged:number;paid:number;unpriced:number}>(),
   readPerformanceTarget(db,startDate,endDate),
   db.prepare(`SELECT (SELECT COUNT(*) FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.return_date BETWEEN ?1 AND ?2 AND COALESCE(r.status,'completed')<>'cancelled' AND o.order_status<>'deleted' AND (?3='all' OR o.sales_channel=?3)) AS returnsCount,
    (SELECT COUNT(*) FROM exchanges e JOIN orders o ON o.id=e.order_id WHERE e.exchange_date BETWEEN ?1 AND ?2 AND COALESCE(e.status,'completed')<>'cancelled' AND o.order_status<>'deleted' AND (?3='all' OR o.sales_channel=?3)) AS exchangeCount,
    (SELECT COALESCE(SUM(r.amount),0) FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.return_date BETWEEN ?1 AND ?2 AND COALESCE(r.status,'completed')<>'cancelled' AND o.order_status<>'deleted' AND (?3='all' OR o.sales_channel=?3)) AS cashRefunds`).bind(startDate,endDate,channel).first<{returnsCount:number;exchangeCount:number;cashRefunds:number}>(),
   channel==='all'&&includeAutomatic?deliveryExpenseSchemaAvailable(db):Promise.resolve(false)
  ])
  if((items.results||[]).length>12000)return {ok:false,message:'Выберите период до 12 000 позиций.'}
  const summary=summarizeOrderProfit(orders,items.results||[],archives.results||[],invalid,startDate,endDate)
  const snapshot:PerformanceSnapshot={ok:true,startDate,endDate,channel,basis,...summary,orderCohort:operations??{returnsCount:0,exchangeCount:0,cashRefunds:0},expenses:{dds:(dds.results||[]).map(r=>({category:r.category||'Не указана',article:r.article||'Не указана',amount:r.amount})),workshop:workshop??{charged:0,paid:0,unpriced:0},target:target.results||[]}}
  if(includeAutomatic){snapshot.revenueBridge=await readOrderRevenueBridge(db,orders,startDate,endDate,channel,snapshot.retainedOrders)}
  if(includeAutomatic&&channel==='all'){
   const delivery=deliveryReady?(await readDeliveryExpensesForPeriod(db,startDate,endDate,'all')).reduce((n,r)=>n+r.amount,0):null
   const payments=await db.prepare("SELECT p.method,SUM(p.amount) AS amount FROM payments p WHERE p.order_id IN(SELECT CAST(value AS INTEGER) FROM json_each(?)) GROUP BY p.method").bind(JSON.stringify(orders.map(o=>o.id))).all<FeePayment>()
   const fees=estimateBusinessFees(payments.results||[],snapshot.orderRevenue)
   snapshot.automaticProfit=automaticProfit(snapshot,{delivery,fees,partialOrders:0,returnsCount:operations?.returnsCount||0,exchangeCount:operations?.exchangeCount||0})
  }
  return snapshot
 }
 if(includeAutomatic&&basis==='shipment'){
  const realized=await readRealizedPerformance(db,startDate,endDate,channel)
  if(!realized.ok)return realized
  const [retained,dds,workshop,target,deliveryReady]=await Promise.all([
   db.prepare("SELECT COUNT(*) n,COALESCE(SUM(total_amount),0) revenue FROM retained_sales_finance_only WHERE order_date BETWEEN ?1 AND ?2 AND (?3='all' OR sales_channel=?3)").bind(startDate,endDate,channel).first<{n:number;revenue:number}>(),
   db.prepare(performanceDdsSql).bind(startDate,endDate).all<{category:string;article:string;amount:number}>(),
   db.prepare(performanceWorkshopSql).bind(startDate,endDate).first<{charged:number;paid:number;unpriced:number}>(),
   readPerformanceTarget(db,startDate,endDate),
   channel==='all'?deliveryExpenseSchemaAvailable(db):Promise.resolve(false)
  ])
  const snapshot:PerformanceSnapshot={ok:true,startDate,endDate,channel,basis,...realized.summary,retainedOrders:retained?.n??0,retainedRevenue:retained?.revenue??0,expenses:{dds:(dds.results||[]).map(r=>({category:r.category||'Не указана',article:r.article||'Не указана',amount:r.amount})),workshop:workshop??{charged:0,paid:0,unpriced:0},target:target.results||[]}}
  if(channel==='all'){
   const delivery=deliveryReady?(await readDeliveryExpensesForPeriod(db,startDate,endDate,'all')).reduce((n,r)=>n+r.amount,0):null
   snapshot.automaticProfit=automaticProfit(snapshot,{delivery,partialOrders:realized.summary.realization!.unresolvedShipments,returnsCount:realized.summary.realization!.unresolvedReturns,exchangeCount:realized.summary.realization!.unresolvedExchanges})
  }
  return snapshot
 }
 const orders=(await db.prepare(performanceOrdersByShipmentSql).bind(startDate,endDate,channel).all<PerformanceOrder>()).results||[]
 if(orders.length>3000)return {ok:false,message:'Для полной оценки выберите более короткий период (до 3000 отправленных заказов).'}
 const captureAvailable=await db.prepare("SELECT 1 AS n FROM sqlite_master WHERE type='table' AND name='retail_dispatch_cost_snapshots'").first()
 const [lineResult,invalid,retained,dds,workshop,target]=await Promise.all([
  db.prepare(captureAvailable?performanceLinesWithSnapshotsSql:performanceLinesSql).bind(JSON.stringify(orders.map(o=>o.id))).all<PerformanceLine>(),
  invalidWholesaleMarginOrders(db,orders.filter(o=>o.sales_channel==='wholesale').map(o=>o.id)),
  db.prepare("SELECT COUNT(*) n,COALESCE(SUM(total_amount),0) revenue FROM retained_sales_finance_only WHERE order_date BETWEEN ?1 AND ?2 AND (?3='all' OR sales_channel=?3)").bind(startDate,endDate,channel).first<{n:number;revenue:number}>(),
  db.prepare(performanceDdsSql).bind(startDate,endDate).all<{category:string;article:string;amount:number}>(),
  db.prepare(performanceWorkshopSql).bind(startDate,endDate).first<{charged:number;paid:number;unpriced:number}>(),
  readPerformanceTarget(db,startDate,endDate)
 ])
 const lines=lineResult.results||[]
 if(lines.length>12000)return {ok:false,message:'Для полной оценки выберите более короткий период (до 12 000 позиций).'}
 const snapshot:PerformanceSnapshot={ok:true,startDate,endDate,channel,basis,...summarizePerformance(orders,lines,invalid),
 retainedOrders:retained?.n??0,retainedRevenue:retained?.revenue??0,
 expenses:{dds:(dds.results||[]).map(r=>({category:r.category||'Не указана',article:r.article||'Не указана',amount:r.amount})),workshop:workshop??{charged:0,paid:0,unpriced:0},target:target.results||[]}}
 if(includeAutomatic&&channel==='all'){
  const [deliveryReady,counts]=await Promise.all([deliveryExpenseSchemaAvailable(db),db.prepare(automaticProfitCountsSql).bind(startDate,endDate).first<{partialOrders:number;returnsCount:number;exchangeCount:number}>()])
  const delivery=deliveryReady?(await readDeliveryExpensesForPeriod(db,startDate,endDate,'all')).reduce((n,r)=>n+r.amount,0):null
  snapshot.automaticProfit=automaticProfit(snapshot,{delivery,partialOrders:counts?.partialOrders||0,returnsCount:counts?.returnsCount||0,exchangeCount:counts?.exchangeCount||0})
 }
 return snapshot
}

export const automaticProfitCountsSql=String.raw`SELECT
 (SELECT COUNT(DISTINCT d.order_id) FROM order_dispatches d JOIN orders o ON o.id=d.order_id WHERE d.dispatch_date BETWEEN ?1 AND ?2 AND d.status<>'cancelled' AND o.order_status<>'deleted' AND (o.shipping_status<>'sent' OR SUBSTR(COALESCE(o.shipping_date,''),1,10) NOT BETWEEN ?1 AND ?2)) AS partialOrders,
 (SELECT COUNT(*) FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.return_date BETWEEN ?1 AND ?2 AND COALESCE(r.status,'completed')<>'cancelled' AND o.order_status<>'deleted') AS returnsCount,
 (SELECT COUNT(*) FROM exchanges e JOIN orders o ON o.id=e.order_id WHERE e.exchange_date BETWEEN ?1 AND ?2 AND COALESCE(e.status,'completed')<>'cancelled' AND o.order_status<>'deleted') AS exchangeCount`

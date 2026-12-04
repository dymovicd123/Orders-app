import {canonicalPaymentMethodName} from '../core/text.ts'
import {invalidWholesaleMarginOrders,wholesaleHistorySql} from './wholesale-lifecycle-margin.ts'
type CostRow={id:number;total_amount:number;quantity:number;cost:number;line_revenue:number;unknown_lines:number;changed:number}
type MethodRow={sales_channel:'retail'|'wholesale';method:string;payments:number;refunds:number;delivery:number}
const maxCostOrders=3000
export async function readWholesaleReportExtras(db:D1Database,from:string,to:string){
 const costs=await db.prepare(`
  WITH selected AS (
    SELECT o.id,o.total_amount,${wholesaleHistorySql} changed FROM orders o
    WHERE o.sales_channel='wholesale' AND o.order_status<>'deleted' AND o.order_date BETWEEN ? AND ?
    ORDER BY o.id LIMIT ?
  )
  SELECT selected.*,COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.line_total),0) line_revenue,
   COALESCE(SUM(i.quantity*i.wholesale_unit_cost_snapshot),0) cost,
   COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND (i.wholesale_unit_cost_snapshot IS NULL OR i.line_total IS NULL) THEN 1 ELSE 0 END),0) unknown_lines
  FROM selected LEFT JOIN order_items i ON i.order_id=selected.id AND i.quantity>0 GROUP BY selected.id
 `).bind(from,to,maxCostOrders+1).all<CostRow>()
 const rows=costs.results||[],tooMany=rows.length>maxCostOrders
 let verifiedCount=0,unverifiedCount=0,verifiedRevenue=0,verifiedCost=0
 if(!tooMany){
  const invalid=await invalidWholesaleMarginOrders(db,rows.map(r=>r.id))
  for(const r of rows){
   if(invalid.has(r.id)||r.unknown_lines||r.line_revenue!==r.total_amount||(!r.quantity&&!r.changed)){unverifiedCount++;continue}
   verifiedCount++;verifiedRevenue+=r.total_amount;verifiedCost+=r.cost
  }
 }
 const archived=await db.prepare(`SELECT COUNT(*) n,COUNT(cost) verified,COALESCE(SUM(CASE WHEN cost IS NOT NULL THEN total_amount ELSE 0 END),0) revenue,COALESCE(SUM(cost),0) cost
  FROM retained_sales_finance_only WHERE sales_channel='wholesale' AND order_date BETWEEN ? AND ?`).bind(from,to).first<{n:number;verified:number;revenue:number;cost:number}>()
 verifiedCount+=Number(archived?.verified||0);unverifiedCount+=Number(archived?.n||0)-Number(archived?.verified||0)
 verifiedRevenue+=Number(archived?.revenue||0);verifiedCost+=Number(archived?.cost||0)
 const complete=!tooMany&&unverifiedCount===0
 const grossProfit=complete?verifiedRevenue-verifiedCost:null
 const margin={complete,tooMany,verifiedCount,unverifiedCount,cost:complete?verifiedCost:null,grossProfit,
  marginPercent:grossProfit===null||!verifiedRevenue?null:grossProfit/verifiedRevenue*100}
 const methods=await db.prepare(`
 WITH selected_returns AS (
  SELECT r.id,r.amount,r.payment_method,o.sales_channel FROM returns r JOIN orders o ON o.id=r.order_id
   WHERE o.order_status<>'deleted' AND COALESCE(r.status,'completed')<>'cancelled' AND r.return_date BETWEEN ?1 AND ?2 AND r.amount>0
 ), split_parts AS (
  SELECT r.id return_id,fe.payment_method,-fe.amount_delta amount
   FROM selected_returns r JOIN critical_operations co ON co.target_id=r.id AND co.target_type='return' AND co.operation_type='return_create'
   JOIN financial_events fe ON fe.source_ref='critical-operation:'||co.request_id AND fe.event_type='order_refund'
   WHERE instr(r.payment_method,' + ')>0
  UNION ALL
  SELECT r.id,fe.payment_method,-fe.amount_delta FROM selected_returns r JOIN exchanges e ON e.refund_return_id=r.id
   JOIN financial_events fe ON fe.source_type='exchange' AND fe.source_id=e.id AND fe.event_type='exchange_refund' AND fe.event_key LIKE '1901:%:exchange-set-refund%'
   WHERE instr(r.payment_method,' + ')>0
 UNION ALL
 SELECT r.id,fe.payment_method,-fe.amount_delta FROM selected_returns r
 JOIN financial_events fe ON fe.source_type='return' AND fe.source_id=r.id AND fe.event_type='order_refund' AND fe.reason='return_v2_unified'
 WHERE instr(r.payment_method,' + ')>0
 ), verified_split AS (
  SELECT p.return_id FROM split_parts p JOIN selected_returns r ON r.id=p.return_id GROUP BY p.return_id
   HAVING COUNT(*)>1 AND SUM(p.amount)=MAX(r.amount) AND MIN(p.amount)>0 AND MIN(LENGTH(TRIM(COALESCE(p.payment_method,''))))>0
 ), events AS (
  SELECT o.sales_channel,p.method,SUM(p.amount) payments,0 refunds,0 delivery FROM payments p JOIN orders o ON o.id=p.order_id
   WHERE o.order_status<>'deleted' AND p.payment_date BETWEEN ?1 AND ?2 GROUP BY 1,2
  UNION ALL
  SELECT r.sales_channel,CASE WHEN instr(r.payment_method,' + ')>0 THEN 'Не распределено' ELSE r.payment_method END,0,SUM(r.amount),0
   FROM selected_returns r WHERE NOT EXISTS(SELECT 1 FROM verified_split s WHERE s.return_id=r.id) GROUP BY 1,2
  UNION ALL
  SELECT r.sales_channel,p.payment_method,0,SUM(p.amount),0 FROM split_parts p JOIN verified_split s ON s.return_id=p.return_id
   JOIN selected_returns r ON r.id=p.return_id GROUP BY 1,2
  UNION ALL
  SELECT o.sales_channel,json_extract(p.value,'$.method'),0,0,SUM(json_extract(p.value,'$.amount'))
   FROM order_delivery_expense_versions v JOIN orders o ON o.id=v.order_id JOIN json_each(v.entries_json) p
   WHERE o.order_status<>'deleted' AND v.min_date<=?2 AND v.max_date>=?1
    AND NOT EXISTS(SELECT 1 FROM order_delivery_expense_versions n WHERE n.order_id=v.order_id AND n.revision>v.revision)
    AND json_extract(p.value,'$.date') BETWEEN ?1 AND ?2 GROUP BY 1,2
  UNION ALL
  SELECT a.sales_channel,json_extract(e.value,'$.method'),SUM(COALESCE(json_extract(e.value,'$.payments'),0)),SUM(COALESCE(json_extract(e.value,'$.refunds'),0)),SUM(COALESCE(json_extract(e.value,'$.delivery'),0))
   FROM retained_sales_finance_only a JOIN json_each(a.events_json) e WHERE a.min_event_date<=?2 AND a.max_event_date>=?1
    AND json_extract(e.value,'$.date') BETWEEN ?1 AND ?2 GROUP BY 1,2
 )
 SELECT sales_channel,COALESCE(method,'') method,SUM(payments) payments,SUM(refunds) refunds,SUM(delivery) delivery FROM events GROUP BY 1,2
 `).bind(from,to).all<MethodRow>()
 const map=new Map<string,MethodRow>()
 for(const row of methods.results||[]){
  const method=canonicalPaymentMethodName(row.method)||'Не указан',key=row.sales_channel+'|'+method
  const current=map.get(key)||{sales_channel:row.sales_channel,method,payments:0,refunds:0,delivery:0}
  current.payments+=row.payments;current.refunds+=row.refunds;current.delivery+=row.delivery;map.set(key,current)
 }
 const methodRows=[...map.values()].sort((a,b)=>a.sales_channel.localeCompare(b.sales_channel)||b.payments-a.payments)
  .map(row=>({...row,netCash:row.payments-row.refunds-row.delivery}))
 const retained=await db.prepare(`SELECT COUNT(*) n FROM retained_order_summaries s WHERE s.order_date BETWEEN ? AND ?
   AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=s.original_order_id)
   AND NOT EXISTS(SELECT 1 FROM retained_sales_finance a WHERE a.order_ref=s.external_id)`).bind(from,to).first<{n:number}>()
 return {margin,methodRows,retainedOrderCount:Number(retained?.n||0),scope:'live_and_retained_finance' as const}
}

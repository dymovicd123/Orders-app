import {invalidWholesaleMarginOrders,wholesaleHistorySql} from './wholesale-lifecycle-margin.ts'

type Snapshot={id:number;external_id:string;sales_channel:'retail'|'wholesale';order_date:string;total_amount:number;debt_amount:number;quantity:number;line_revenue:number;unknown_lines:number;cost:number;changed:number;evidence:string}
type Event={order_id:number;date:string;method:string|null;payments:number;refunds:number;delivery:number}
type Prior={order_ref:string;cost:number|null;margin_evidence:string}
export async function retainedFinanceSchemaAvailable(db:D1Database){
 const row=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='retained_sales_finance'").first<{name:string}>()
 return !!row
}
// Same method allocation as the live finance report. No inference of historical
// method or date where the original financial evidence is unavailable.
export async function readRetainedFinanceEvents(db:D1Database,ids:number[]){
 const result=await db.prepare(`
 WITH selected AS (SELECT id FROM orders WHERE id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND order_status<>'deleted'),
 selected_returns AS (
 SELECT r.id,r.order_id,r.return_date,r.amount,r.payment_method FROM returns r JOIN selected s ON s.id=r.order_id
 WHERE COALESCE(r.status,'completed')<>'cancelled' AND r.amount>0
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
 SELECT p.order_id,p.payment_date date,p.method,SUM(p.amount) payments,0 refunds,0 delivery
 FROM payments p JOIN selected s ON s.id=p.order_id GROUP BY 1,2,3
 UNION ALL
 SELECT r.order_id,r.return_date,CASE WHEN instr(r.payment_method,' + ')>0 THEN 'Не распределено' ELSE r.payment_method END,0,SUM(r.amount),0
 FROM selected_returns r WHERE NOT EXISTS(SELECT 1 FROM verified_split s WHERE s.return_id=r.id) GROUP BY 1,2,3
 UNION ALL
 SELECT r.order_id,r.return_date,p.payment_method,0,SUM(p.amount),0 FROM split_parts p JOIN verified_split s ON s.return_id=p.return_id
 JOIN selected_returns r ON r.id=p.return_id GROUP BY 1,2,3
 UNION ALL
 SELECT v.order_id,json_extract(p.value,'$.date'),json_extract(p.value,'$.method'),0,0,SUM(json_extract(p.value,'$.amount'))
 FROM order_delivery_expense_versions v JOIN selected s ON s.id=v.order_id JOIN json_each(v.entries_json) p
 WHERE NOT EXISTS(SELECT 1 FROM order_delivery_expense_versions n WHERE n.order_id=v.order_id AND n.revision>v.revision) GROUP BY 1,2,3
 )
 SELECT order_id,date,method,SUM(payments) payments,SUM(refunds) refunds,SUM(delivery) delivery
 FROM events GROUP BY 1,2,3 ORDER BY 1,2,3
 `).bind(JSON.stringify(ids)).all<Event>()
 return result.results||[]
}
export async function prepareRetainedFinanceStatements(db:D1Database,ids:number[],beforeMovementCleanup:boolean){
 if(!ids.length)return []
 const selected=JSON.stringify(ids)
 const result=await db.prepare(`
 SELECT o.id,o.external_id,o.sales_channel,o.order_date,o.total_amount,o.debt_amount,
  COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.line_total),0) line_revenue,
  COALESCE(SUM(i.quantity*i.wholesale_unit_cost_snapshot),0) cost,
  COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND (i.wholesale_unit_cost_snapshot IS NULL OR i.line_total IS NULL) THEN 1 ELSE 0 END),0) unknown_lines,
  ${wholesaleHistorySql} changed,
  COALESCE((SELECT json_group_array(json_array(x.id,x.quantity,x.line_total,x.wholesale_unit_cost_snapshot))
    FROM (SELECT id,quantity,line_total,wholesale_unit_cost_snapshot FROM order_items WHERE order_id=o.id AND quantity>0 ORDER BY id) x),'[]') evidence
 FROM orders o LEFT JOIN order_items i ON i.order_id=o.id AND i.quantity>0
 WHERE o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?)) AND o.order_status<>'deleted' GROUP BY o.id
 `).bind(selected).all<Snapshot>()
 const rows=result.results||[]
 const events=await readRetainedFinanceEvents(db,ids)
 const prior=await db.prepare(`SELECT order_ref,cost,margin_evidence FROM retained_sales_finance
  WHERE original_order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))`).bind(selected).all<Prior>()
 const previous=new Map((prior.results||[]).map(row=>[row.order_ref,row]))
 const invalid=await invalidWholesaleMarginOrders(db,rows.filter(r=>r.sales_channel==='wholesale').map(r=>r.id))
 const now=new Date().toISOString()
 return rows.map(row=>{
  const old=previous.get(row.external_id)
  const money=events.filter(e=>e.order_id===row.id).map(({order_id,...e})=>e)
  const dates=money.map(e=>e.date).filter(Boolean).sort()
  const evidence=JSON.stringify([row.total_amount,row.evidence])
  const lineFactsValid=row.sales_channel==='wholesale'&&!row.unknown_lines&&row.line_revenue===row.total_amount&&(row.quantity>0||(row.changed===1&&row.total_amount===0))
  // Movement cleanup can remove the proof used by Return V2. Keep an earlier
  // verified margin only if all sale/item/cost facts are still identical.
  const cost=lineFactsValid
   ?(!invalid.has(row.id)?row.cost:(!beforeMovementCleanup&&old?.margin_evidence===evidence?old.cost:null))
   :null
  return db.prepare(`INSERT INTO retained_sales_finance(order_ref,original_order_id,sales_channel,order_date,total_amount,debt_amount,cost,margin_evidence,events_json,min_event_date,max_event_date,captured_at)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(order_ref) DO UPDATE SET
   original_order_id=excluded.original_order_id,sales_channel=excluded.sales_channel,order_date=excluded.order_date,total_amount=excluded.total_amount,
   debt_amount=excluded.debt_amount,cost=excluded.cost,margin_evidence=excluded.margin_evidence,events_json=excluded.events_json,
   min_event_date=excluded.min_event_date,max_event_date=excluded.max_event_date,captured_at=excluded.captured_at`)
   .bind(row.external_id,row.id,row.sales_channel,row.order_date,row.total_amount,row.debt_amount,cost,evidence,JSON.stringify(money),dates[0]||null,dates.at(-1)||null,now)
 })
}
export async function prepareRetainedFinanceBeforeCleanup(db:D1Database,ids:number[]){
 if(!await retainedFinanceSchemaAvailable(db))return
 const statements=await prepareRetainedFinanceStatements(db,ids,true)
 if(statements.length)await db.batch(statements)
}

import {canAccessWholesale,canManageWholesaleCosts,isWholesaleManager} from '../../shared/wholesaleAccess.ts'
import type {AuthUser} from '../core/types.ts'
import {json} from '../core/http.ts'
import {listOrders} from './orders-read.ts'
import {correctWholesaleCost,readWholesaleCostHistory} from './wholesale-cost-correction.ts'
import {readWholesaleReportExtras} from './wholesale-finance-report.ts'
import {readWholesaleOrderMargin} from './wholesale-margin.ts'
import {invalidWholesaleMarginOrders,wholesaleHistorySql} from './wholesale-lifecycle-margin.ts'
const allowed=canAccessWholesale
function dateValue(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Некорректная дата.')
 const day=new Date(value+'T00:00:00Z')
 if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==value)throw Error('Некорректная дата.')
 return value
}
function period(url:URL){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const from=dateValue(url.searchParams.get('from')||today.slice(0,7)+'-01'),to=dateValue(url.searchParams.get('to')||today)
 if(from>to)throw Error('Проверьте период.')
 return {from,to}
}
type ListRow={id:number;external_id:string;order_date:string;customer_name:string|null;customer_phone:string|null;city:string|null;total_amount:number;received_amount:number;debt_amount:number;shipping_status:string;quantity:number;cost:number|null;unknown_lines:number;line_revenue:number;changed:number}
export async function listWholesaleOrders(db:D1Database,url:URL){
 const {from,to}=period(url),offset=Number(url.searchParams.get('offset')||0),limit=50
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw Error('Некорректная страница.')
 const result=await db.prepare(`
 WITH page AS (
  SELECT o.id,o.external_id,o.order_date,COALESCE(o.customer_name_override,c.display_name) customer_name,
   c.phone_normalized customer_phone,o.city,o.total_amount,o.received_amount,o.debt_amount,o.shipping_status,
   ${wholesaleHistorySql} changed
  FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
  WHERE o.sales_channel='wholesale' AND o.order_status NOT IN ('deleted','archived') AND o.order_date BETWEEN ? AND ?
  ORDER BY o.order_date DESC,o.id DESC LIMIT ? OFFSET ?
 )
 SELECT page.*,COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.line_total),0) line_revenue,
  COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND (i.wholesale_unit_cost_snapshot IS NULL OR i.line_total IS NULL) THEN 1 ELSE 0 END),0) unknown_lines,
  SUM(i.quantity*i.wholesale_unit_cost_snapshot) cost
 FROM page LEFT JOIN order_items i ON i.order_id=page.id AND i.quantity>0
 GROUP BY page.id ORDER BY page.order_date DESC,page.id DESC
 `).bind(from,to,limit+1,offset).all<ListRow>()
 const rows=result.results||[]
 const page=rows.slice(0,limit)
 const invalid=await invalidWholesaleMarginOrders(db,page.map(r=>r.id))
 return {ok:true,from,to,offset,limit,hasMore:rows.length>limit,orders:page.map(r=>{
  const reconciled=!invalid.has(r.id)&&(r.quantity>0||(r.changed===1&&r.total_amount===0))&&r.line_revenue===r.total_amount
  const cost=reconciled&&r.unknown_lines===0?(r.cost??0):null
  const grossProfit=cost===null?null:r.total_amount-cost
  return {...r,cost,grossProfit,marginPercent:grossProfit===null||r.total_amount===0?null:grossProfit/r.total_amount*100,reconciled}
 })}
}
// Reuse the operational list projection, including item cards, payments and lifecycle flags.
export async function listWholesaleOperationalOrders(db:D1Database,url:URL){
 const {from,to}=period(url),offset=Number(url.searchParams.get('offset')||0)
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw Error('Некорректная страница.')
 const params=new URL(url)
 params.search=new URLSearchParams({salesChannel:'wholesale',archiveMode:'active',dateFrom:from,dateTo:to,limit:'50',offset:String(offset),includePeriodStats:'0',includePaymentCount:'0',q:(url.searchParams.get('q')||'').slice(0,120),shippingStatus:url.searchParams.get('shippingStatus')||'all'}).toString()
 const result=await listOrders(db,params)
 const orders=result.orders.filter(o=>o.sales_channel==='wholesale'&&!('retained_only' in o&&o.retained_only)&&o.order_status!=='archived')
 const ids=orders.map(o=>o.id)
 const invalid=await invalidWholesaleMarginOrders(db,ids)
 const rows=ids.length?(await db.prepare(`
  SELECT o.id,o.total_amount,${wholesaleHistorySql} changed,
   COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.line_total),0) line_revenue,
   COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND (i.wholesale_unit_cost_snapshot IS NULL OR i.line_total IS NULL) THEN 1 ELSE 0 END),0) unknown_lines,
   SUM(i.quantity*i.wholesale_unit_cost_snapshot) cost
  FROM orders o LEFT JOIN order_items i ON i.order_id=o.id AND i.quantity>0
  WHERE o.sales_channel='wholesale' AND o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
  GROUP BY o.id`).bind(JSON.stringify(ids)).all<ListRow>()).results||[]:[]
 const margins=new Map(rows.map(r=>{
  const reconciled=!invalid.has(r.id)&&(r.quantity>0||(r.changed===1&&r.total_amount===0))&&r.line_revenue===r.total_amount
  const cost=reconciled&&r.unknown_lines===0?(r.cost??0):null
  const grossProfit=cost===null?null:r.total_amount-cost
  return [r.id,{cost,grossProfit,marginPercent:grossProfit===null||r.total_amount===0?null:grossProfit/r.total_amount*100,reconciled}]
 }))
 return {ok:true,from,to,offset,limit:result.limit,totalCount:orders.length!==result.orders.length?0:result.totalCount,hasMore:orders.length!==result.orders.length?false:result.hasMore,hasPrevious:result.hasPrevious,orders:orders.map(o=>({...o,wholesaleMargin:margins.get(o.id)||null}))}
}
export async function readWholesaleDetails(db:D1Database,id:number){
 if(!Number.isSafeInteger(id)||id<=0)return null
 const row=await db.prepare(`SELECT o.id,
  ${wholesaleHistorySql} changed
  FROM orders o WHERE o.id=? AND o.sales_channel='wholesale' AND o.order_status NOT IN ('deleted','archived')`).bind(id).first<{id:number;changed:number}>()
 if(!row)return null
 const detail=await readWholesaleOrderMargin(db,id)
 if(!detail)return null
 const invalid=await invalidWholesaleMarginOrders(db,[id])
 return invalid.has(id)||!detail.reconciled||(!detail.lines.length&&!row.changed)?{orderId:id,reconciled:false,lines:[],totals:null}:detail
}
type SummaryRow={sales_channel:'retail'|'wholesale';order_count:number;sales:number;debt:number;payments:number;refunds:number;delivery:number}
export async function readSalesChannelSummary(db:D1Database,url:URL){
 const {from,to}=period(url)
 const result=await db.prepare(`
 WITH channels(channel) AS (VALUES('retail'),('wholesale')),
 order_totals AS (
  SELECT sales_channel,COUNT(*) order_count,SUM(total_amount) sales,SUM(debt_amount) debt FROM (
   SELECT sales_channel,total_amount,debt_amount FROM orders WHERE order_status<>'deleted' AND order_date BETWEEN ?1 AND ?2
   UNION ALL SELECT sales_channel,total_amount,debt_amount FROM retained_sales_finance_only WHERE order_date BETWEEN ?1 AND ?2
  ) GROUP BY sales_channel
 ), archive_events AS (
  SELECT a.sales_channel,SUM(COALESCE(json_extract(e.value,'$.payments'),0)) payments,SUM(COALESCE(json_extract(e.value,'$.refunds'),0)) refunds,SUM(COALESCE(json_extract(e.value,'$.delivery'),0)) delivery
  FROM retained_sales_finance_only a JOIN json_each(a.events_json) e WHERE a.min_event_date<=?2 AND a.max_event_date>=?1
   AND json_extract(e.value,'$.date') BETWEEN ?1 AND ?2 GROUP BY a.sales_channel
 ), payment_totals AS (
  SELECT o.sales_channel,SUM(p.amount) payments FROM payments p JOIN orders o ON o.id=p.order_id
  WHERE o.order_status<>'deleted' AND p.payment_date BETWEEN ?1 AND ?2 GROUP BY o.sales_channel
 ), refund_totals AS (
  SELECT o.sales_channel,SUM(r.amount) refunds FROM returns r JOIN orders o ON o.id=r.order_id
  WHERE o.order_status<>'deleted' AND COALESCE(r.status,'completed')<>'cancelled'
   AND r.return_date BETWEEN ?1 AND ?2 GROUP BY o.sales_channel
 ), delivery_totals AS (
  SELECT o.sales_channel,SUM(json_extract(p.value,'$.amount')) delivery
  FROM order_delivery_expense_versions v JOIN orders o ON o.id=v.order_id JOIN json_each(v.entries_json) p
  WHERE o.order_status<>'deleted' AND v.min_date<=?2 AND v.max_date>=?1
   AND NOT EXISTS(SELECT 1 FROM order_delivery_expense_versions n WHERE n.order_id=v.order_id AND n.revision>v.revision)
   AND json_extract(p.value,'$.date') BETWEEN ?1 AND ?2 GROUP BY o.sales_channel
 )
 SELECT channel sales_channel,COALESCE(a.order_count,0) order_count,COALESCE(a.sales,0) sales,COALESCE(a.debt,0) debt,
  COALESCE(b.payments,0)+COALESCE(h.payments,0) payments,COALESCE(c.refunds,0)+COALESCE(h.refunds,0) refunds,COALESCE(d.delivery,0)+COALESCE(h.delivery,0) delivery
 FROM channels LEFT JOIN order_totals a ON a.sales_channel=channel LEFT JOIN payment_totals b ON b.sales_channel=channel
 LEFT JOIN refund_totals c ON c.sales_channel=channel LEFT JOIN delivery_totals d ON d.sales_channel=channel
 LEFT JOIN archive_events h ON h.sales_channel=channel
 `).bind(from,to).all<SummaryRow>()
 const rows=(result.results||[]).map(r=>({...r,netCash:r.payments-r.refunds-r.delivery}))
 const all=rows.reduce((a,r)=>({order_count:a.order_count+r.order_count,sales:a.sales+r.sales,debt:a.debt+r.debt,payments:a.payments+r.payments,refunds:a.refunds+r.refunds,delivery:a.delivery+r.delivery,netCash:a.netCash+r.netCash}),{order_count:0,sales:0,debt:0,payments:0,refunds:0,delivery:0,netCash:0})
 return {ok:true,from,to,rows,all}
}
export async function handleWholesaleRead(db:D1Database,request:Request,user:AuthUser|null,createEnabled=false){
 const url=new URL(request.url)
 if(!allowed(user))return json({ok:false,message:'Нет доступа.'},{status:403})
 try{
  const costMatch=url.pathname.match(/^\/api\/wholesale\/orders\/(\d+)\/items\/(\d+)\/cost$/)
  if(costMatch&&request.method==='PUT'){
   if(!canManageWholesaleCosts(user))return json({ok:false,message:'Нет доступа.'},{status:403})
   if(!createEnabled)return json({ok:false,message:'Коррекция пока недоступна.'},{status:409})
   return json(await correctWholesaleCost(db,Number(costMatch[1]),Number(costMatch[2]),await request.json(),user))
  }
  if(request.method!=='GET')return json({ok:false,message:'Операция недоступна.'},{status:405})
  if(url.pathname==='/api/wholesale/capabilities')return json({ok:true,createEnabled},{headers:{'Cache-Control':'no-store'}})
  if(url.pathname==='/api/wholesale/orders'){
   if(isWholesaleManager(user)){const page=await listWholesaleOperationalOrders(db,url);return json({...page,orders:page.orders.map(o=>({...o,wholesaleMargin:null}))})}
   return json(await (url.searchParams.get('view')==='operational'?listWholesaleOperationalOrders(db,url):listWholesaleOrders(db,url)))
  }
  const match=url.pathname.match(/^\/api\/wholesale\/orders\/(\d+)$/)
  if(match){const id=Number(match[1]),result=await readWholesaleDetails(db,id);return result?json({ok:true,...result,...(canManageWholesaleCosts(user)&&createEnabled?{costHistory:await readWholesaleCostHistory(db,id,user)}:{})}):json({ok:false,message:'Заказ не найден.'},{status:404})}
  if(url.pathname==='/api/wholesale/report'){
   if(user?.role!=='admin')return json({ok:false,message:'Нет доступа.'},{status:403})
   const summary=await readSalesChannelSummary(db,url)
   return json({...summary,...await readWholesaleReportExtras(db,summary.from,summary.to)})
  }
  if(url.pathname==='/api/wholesale/summary'){
   if(user?.role!=='admin')return json({ok:false,message:'Нет доступа.'},{status:403})
   return json(await readSalesChannelSummary(db,url))
  }
  return json({ok:false,message:'Маршрут не найден.'},{status:404})
 }catch(e){return json({ok:false,message:e instanceof Error?e.message:'Не удалось загрузить данные.'},{status:typeof (e as {status?:unknown})?.status==='number'?Number((e as {status:number}).status):400})}
}

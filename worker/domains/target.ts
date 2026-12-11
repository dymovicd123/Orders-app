import {creativeTargetAllowed} from './target-creatives.ts'
import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {monthDates,validDate,validateMetrics,metricKeys,summarize,type Campaign,type Daily} from '../../shared/targetMetrics.ts'
export const isTargetUser=(user:AuthUser|null)=>user?.role!=='admin'&&user?.employeeRole==='Таргетолог'
export const targetAllowedPath=(path:string,method:string)=>(
 creativeTargetAllowed(path,method)||
 (path==='/api/target/month'&&method==='GET')||
 (path==='/api/target/day'&&method==='PUT')||
 (path==='/api/auth/me'&&method==='GET')||
 (path==='/api/auth/change-password'&&method==='POST')
)
export function targetAccessDenied(user:AuthUser|null,path:string,method:string){
 if(isTargetUser(user)&&!targetAllowedPath(path,method))return json({ok:false,message:'Доступен только раздел «Таргет».'},{status:403})
 if(path.startsWith('/api/target/')&&user?.role!=='admin'&&!isTargetUser(user))return json({ok:false,message:'Нет доступа к рекламной статистике.'},{status:403})
 return null
}
const selection=`business_date AS date,budget_kzt_minor AS budgetKzt,budget_usd_minor AS budgetUsd,impressions,all_clicks AS allClicks,link_clicks AS linkClicks,whatsapp,revision`
const campaign=(v:unknown):Campaign=>{if(v!=='messages'&&v!=='traffic'&&v!=='wholesale')throw Error('Выберите направление рекламы.');return v}
export const wholesaleTargetTable='target_wholesale_daily_metrics'
export const wholesaleTargetReady=async(db:D1Database)=>!!(await db.prepare("SELECT 1 AS n FROM sqlite_master WHERE type='table' AND name='target_wholesale_daily_metrics'").first())
const targetTable=(type:Campaign)=>type==='wholesale'?wholesaleTargetTable:'target_daily_metrics'
export async function readTargetCampaignRows(db:D1Database,start:string,end:string){
 const sql=(table:string)=>db.prepare(`SELECT campaign_type AS type,${selection} FROM ${table} WHERE business_date BETWEEN ? AND ? ORDER BY business_date`).bind(start,end).all<Daily&{type:Campaign}>()
 const [retail,ready]=await Promise.all([sql('target_daily_metrics'),wholesaleTargetReady(db)])
 const wholesale=ready?await sql(wholesaleTargetTable):null
 return [...(retail.results||[]),...(wholesale?.results||[])].sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type))
}
export const targetPurchaseDaysSql=`WITH history AS (
 SELECT customer_id,order_date FROM orders
 WHERE sales_channel='retail' AND order_status<>'deleted' AND total_amount>0 AND received_amount>return_amount
 UNION ALL
 SELECT customer_id,order_date FROM retained_order_summaries s
 WHERE s.sales_channel='retail' AND COALESCE(order_status,'archived')<>'deleted' AND total_amount>0 AND received_amount>return_amount
 AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=s.original_order_id)
 ), firsts AS (
 SELECT customer_id,MIN(order_date) AS first_date FROM history
 WHERE customer_id IS NOT NULL AND customer_id>0 GROUP BY customer_id
 ), sales AS (
 SELECT order_date AS date,COUNT(*) AS orders,
 SUM(CASE WHEN customer_id IS NULL OR customer_id<=0 THEN 1 ELSE 0 END) AS anonymousOrders
 FROM history WHERE order_date BETWEEN ?1 AND ?2 GROUP BY order_date
 ), new_buyers AS (
 SELECT first_date AS date,COUNT(*) AS newCustomers FROM firsts
 WHERE first_date BETWEEN ?1 AND ?2 GROUP BY first_date
 ), keys AS (SELECT date FROM sales UNION SELECT date FROM new_buyers)
 SELECT k.date,COALESCE(s.orders,0) AS orders,COALESCE(s.anonymousOrders,0) AS anonymousOrders,
 COALESCE(n.newCustomers,0) AS newCustomers FROM keys k
 LEFT JOIN sales s ON s.date=k.date LEFT JOIN new_buyers n ON n.date=k.date`
type LeadRow={date:string;records:number;accepted:number;bad:number;qualified:number;invalid:number}
export async function readTargetBusiness(db:D1Database,dates:string[],today:string,channel:'retail'|'wholesale'='retail'){
 const wholesale=channel==='wholesale'
 const start=dates[0],end=dates.at(-1)!
 const eligible=dates.filter(date=>date<=today)
 const [leadRows,salesRows,adRows]=await Promise.all([
  wholesale?Promise.resolve({results:[] as LeadRow[]}):db.prepare(`SELECT lead_date AS date,COUNT(*) AS records,SUM(accepted_count) AS accepted,
   SUM(bad_count) AS bad,SUM(MAX(0,accepted_count-bad_count)) AS qualified,
   SUM(CASE WHEN bad_count>accepted_count THEN 1 ELSE 0 END) AS invalid
   FROM lead_records WHERE lead_date BETWEEN ? AND ? GROUP BY lead_date`).bind(start,end).all<{date:string;records:number;accepted:number;bad:number;qualified:number;invalid:number}>(),
  db.prepare(wholesale?targetPurchaseDaysSql.replaceAll("'retail'","'wholesale'"):targetPurchaseDaysSql).bind(start,end).all<{date:string;orders:number;anonymousOrders:number;newCustomers:number}>(),
  readTargetCampaignRows(db,start,end),
 ])
 const days=eligible.map(date=>{
  const lead=leadRows.results?.find(r=>r.date===date),sales=salesRows.results?.find(r=>r.date===date)
  const messages=adRows.find(r=>r.date===date&&r.type===(wholesale?'wholesale':'messages'))
  const traffic=wholesale?undefined:adRows.find(r=>r.date===date&&r.type==='traffic')
  const values=[messages?.budgetKzt??null,traffic?.budgetKzt??null]
  const known=values.filter((v):v is number=>v!==null)
  const budget=known.length?known.reduce((a,b)=>a+b,0):null
  const complete=known.length===(wholesale?1:2)
  return {date,budget,complete,knownBudgets:known.length,messagesBudget:values[0],trafficBudget:values[1],
    whatsappMessages:messages?.whatsapp??null,whatsappTraffic:traffic?.whatsapp??null,
    lead:lead||null,orders:sales?.orders||0,newCustomers:sales?.newCustomers||0,anonymousOrders:sales?.anonymousOrders||0}
 })
 const sum=(fn:(d:typeof days[number])=>number)=>days.reduce((a,d)=>a+fn(d),0)
 const knownBudgets=sum(d=>d.knownBudgets),expectedBudgets=days.length*(wholesale?1:2)
 const budget=knownBudgets?sum(d=>d.budget??0):null
 const complete=expectedBudgets>0&&knownBudgets===expectedBudgets
 const leadRecords=sum(d=>d.lead?.records||0),accepted=sum(d=>d.lead?.accepted||0),bad=sum(d=>d.lead?.bad||0),qualified=sum(d=>d.lead?.qualified||0),invalid=sum(d=>d.lead?.invalid||0)
 const newCustomers=sum(d=>d.newCustomers),anonymousOrders=sum(d=>d.anonymousOrders)
 const calculateCost=(qualifiedOnly:boolean)=>{
  const usable=days.filter(d=>d.budget!==null&&(!qualifiedOnly||(d.lead!==null&&d.lead.invalid===0)))
  const full=usable.filter(d=>d.complete)
  const selected=full.length?full:usable
  const spend=selected.reduce((n,d)=>n+(d.budget??0),0)
  const count=selected.reduce((n,d)=>n+(qualifiedOnly?(d.lead?.qualified??0):d.newCustomers),0)
  return {value:count>0?spend/100/count:null,dates:selected.map(d=>d.date),complete:selected.length>0&&selected.every(d=>d.complete),budget:spend,count}
 }
 const customerCost=calculateCost(false),qualifiedCost=calculateCost(true)
 const alignedLeadDays=days.filter(d=>d.lead!==null&&d.lead.invalid===0)
 const alignedBuyers=alignedLeadDays.reduce((n,d)=>n+d.newCustomers,0),alignedQualified=alignedLeadDays.reduce((n,d)=>n+(d.lead?.qualified??0),0)
 return {channel,days,lead:{records:leadRecords,accepted,bad,qualified,invalid,reportedDays:days.filter(d=>d.lead).length},
   sales:{orders:sum(d=>d.orders),newCustomers,anonymousOrders},
   budget,complete,knownBudgets,expectedBudgets,
   messagesBudget:days.some(d=>d.messagesBudget!==null)?sum(d=>d.messagesBudget??0):null,
   trafficBudget:days.some(d=>d.trafficBudget!==null)?sum(d=>d.trafficBudget??0):null,
   costPerCustomer:customerCost.value,customerCost,
   costPerQualified:qualifiedCost.value,qualifiedCost,
   buyerLeadCoverage:{days:alignedLeadDays.length,expectedDays:days.length,buyers:alignedBuyers,qualified:alignedQualified},buyerLeadRatio:alignedQualified>0&&invalid===0?alignedBuyers/alignedQualified*100:null}
}
export async function handleTargetRoute(db:D1Database,request:Request,user:AuthUser|null){
 const url=new URL(request.url)
 if(!url.pathname.startsWith('/api/target/'))return null
 const denied=targetAccessDenied(user,url.pathname,request.method);if(denied)return denied
 if(!user)return json({ok:false,message:'Войдите в систему.'},{status:401})
 try{
  if(url.pathname==='/api/target/month'&&request.method==='GET'){
   const type=campaign(url.searchParams.get('type')),month=url.searchParams.get('month')||'',dates=monthDates(month)
   const ready=type!=='wholesale'||await wholesaleTargetReady(db)
   const result=ready?await db.prepare(`SELECT ${selection} FROM ${targetTable(type)} WHERE campaign_type=? AND business_date BETWEEN ? AND ? ORDER BY business_date`).bind(type,dates[0],dates.at(-1)).all<Daily>():null
   const rows=result?.results||[]
   // Only daily/monthly aggregate counts and entered advertising spend leave this route.
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
   const business=await readTargetBusiness(db,dates,today,type==='wholesale'?'wholesale':'retail')
   let wholesaleOverview
   if(type!=='wholesale'&&url.searchParams.get('overview')==='1'&&await wholesaleTargetReady(db)){
    const [wholesaleBusiness,wholesaleRows]=await Promise.all([
     readTargetBusiness(db,dates,today,'wholesale'),
     db.prepare(`SELECT ${selection} FROM ${wholesaleTargetTable} WHERE business_date BETWEEN ? AND ? ORDER BY business_date`).bind(dates[0],dates.at(-1)).all<Daily>()
    ])
    wholesaleOverview={business:wholesaleBusiness,summary:summarize(wholesaleRows.results||[])}
   }
   return json({ok:true,month,type,rows,summary:summarize(rows),business,ready,wholesaleOverview})
  }
  if(url.pathname==='/api/target/day'&&request.method==='PUT'){
   const input=await request.json() as Record<string,unknown>,type=campaign(input.type),date=String(input.date||''),rev=input.revision
   if(!validDate(date)||typeof rev!=='number'||!Number.isSafeInteger(rev)||rev<0)throw Error('Некорректная дата или версия записи.')
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
   if(date>today)throw Error('Нельзя вносить фактические расходы за будущую дату.')
   if(type==='wholesale'&&!await wholesaleTargetReady(db))return json({ok:false,message:'Хранилище оптовой рекламы ещё не обновлено.'},{status:503})
   const metrics=validateMetrics(input.metrics),values=metricKeys.map(k=>metrics[k]),stamp=new Date().toISOString()
   const saved=rev===0?await db.prepare(`INSERT INTO ${targetTable(type)}(campaign_type,business_date,budget_kzt_minor,budget_usd_minor,impressions,all_clicks,link_clicks,whatsapp,revision,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,1,?,?) ON CONFLICT(campaign_type,business_date) DO NOTHING`).bind(type,date,...values,stamp,user.id).run():
    await db.prepare(`UPDATE ${targetTable(type)} SET budget_kzt_minor=?,budget_usd_minor=?,impressions=?,all_clicks=?,link_clicks=?,whatsapp=?,revision=revision+1,updated_at=?,updated_by=? WHERE campaign_type=? AND business_date=? AND revision=?`).bind(...values,stamp,user.id,type,date,rev).run()
   if(saved.meta?.changes!==1)return json({ok:false,message:'Данные уже изменились. Обновите месяц перед повторным сохранением.'},{status:409})
   return json({ok:true,row:{date,...metrics,revision:rev+1}})
  }
  return json({ok:false,message:'Неизвестный маршрут.'},{status:404})
 }catch(e){return json({ok:false,message:e instanceof Error?e.message:'Проверьте данные.'},{status:400})}
}

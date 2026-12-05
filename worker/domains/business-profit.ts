import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {readBusinessPerformance,performanceDdsSql,performanceWorkshopSql,performanceTargetSql} from './business-performance.ts'
import {readDeliveryExpensesForPeriod} from './delivery-expenses.ts'
import {calculateBusinessProfit,validProfitAmounts} from '../../shared/business-profit.ts'
import type {ProfitAmounts,ProfitClosing,ProfitSources} from '../../shared/business-profit.ts'
const date=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s
export function validProfitPeriod(start:unknown,end:unknown):boolean{
 return date(start)&&date(end)&&String(start)<=String(end)&&Date.parse(String(end))-Date.parse(String(start))<=366*86400000
}
export function completedProfitPeriod(end:string,now=new Date()){
 const today=new Date(now.getTime()+5*3600000).toISOString().slice(0,10)
 return end<today
}
type ClosingRow={id:number;revision:number;inputs_json:string;sources_json:string;note:string;created_at:string;actor_user_id:number}
function decode(r:ClosingRow):ProfitClosing{
 const amounts=JSON.parse(r.inputs_json) as ProfitAmounts,result=calculateBusinessProfit(amounts)
 if(!result)throw Error('Некорректный сохранённый отчёт.')
 return {id:r.id,revision:r.revision,amounts,result,sources:JSON.parse(r.sources_json),note:r.note,createdAt:r.created_at,actorId:r.actor_user_id}
}
export const profitCountsSql=String.raw`
 SELECT
 (SELECT COUNT(DISTINCT d.order_id) FROM order_dispatches d JOIN orders o ON o.id=d.order_id
  WHERE d.dispatch_date BETWEEN ?1 AND ?2 AND d.status<>'cancelled' AND o.order_status<>'deleted' AND o.shipping_status<>'sent') AS partiallyShippedOrders,
 (SELECT COUNT(*) FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.return_date BETWEEN ?1 AND ?2 AND COALESCE(r.status,'completed')<>'cancelled' AND o.order_status<>'deleted') AS returnsCount,
 (SELECT COUNT(*) FROM exchanges e JOIN orders o ON o.id=e.order_id WHERE e.exchange_date BETWEEN ?1 AND ?2 AND COALESCE(e.status,'completed')<>'cancelled' AND o.order_status<>'deleted') AS exchangeCount
`
export async function readProfitSources(db:D1Database,start:string,end:string):Promise<ProfitSources>{
 const url=new URL('https://internal.invalid/?'+new URLSearchParams({startDate:start,endDate:end,salesChannel:'all'}))
 const [performance,delivery,counts,dds,workshop,target]=await Promise.all([
  readBusinessPerformance(db,url,'shipment'),
  readDeliveryExpensesForPeriod(db,start,end,'all'),
  db.prepare(profitCountsSql).bind(start,end).first<{partiallyShippedOrders:number;returnsCount:number;exchangeCount:number}>(),
  db.prepare(performanceDdsSql).bind(start,end).all<{category:string;article:string;amount:number}>(),
  db.prepare(performanceWorkshopSql).bind(start,end).first<{charged:number;paid:number;unpriced:number}>(),
  db.prepare(performanceTargetSql).bind(start,end).all<{type:string;kztMinor:number|null;usdMinor:number|null;days:number}>()
 ])
 const p=performance.ok?performance:null
 const ads=target.results||[],knownAds=ads.filter(r=>r.kztMinor!==null)
 const full=p&&p.unallocatedOrders===0&&p.unknownQuantity===0&&p.retainedOrders===0&&counts?.partiallyShippedOrders===0&&counts.returnsCount===0&&counts.exchangeCount===0
 const hist=p?p.historical.cost+(p.retailHistorical?.cost||0):null,est=p?p.estimated.cost:null
 return {shipmentRevenue:p?.orderRevenue??null,shipmentOrders:p?.orderCount??null,historicalCost:hist,estimatedCost:est,completeCostEstimate:full&&hist!==null&&est!==null?hist+est:null,
 missingRevenue:p?p.unallocatedRevenue+p.unknownRevenue:null,unallocatedOrders:p?.unallocatedOrders??null,retainedOrders:p?.retainedOrders??null,
 partiallyShippedOrders:counts?.partiallyShippedOrders||0,returnsCount:counts?.returnsCount||0,exchangeCount:counts?.exchangeCount||0,
 dds:(dds.results||[]).map(r=>({category:r.category||'Не указана',article:r.article||'Не указана',amount:r.amount})).sort((a,b)=>a.category.localeCompare(b.category,'ru')||a.article.localeCompare(b.article,'ru')),
 delivery:delivery.reduce((n,r)=>n+Number(r.amount||0),0),workshopCharged:workshop?.charged||0,workshopPaid:workshop?.paid||0,
 advertisingKztMinor:knownAds.length?knownAds.reduce((n,r)=>n+Number(r.kztMinor),0):null,adDays:knownAds.reduce((n,r)=>n+r.days,0),warning:performance.ok?null:performance.message}
}
const closingSelect='SELECT id,revision,inputs_json,sources_json,note,created_at,actor_user_id FROM business_profit_closings'
export async function readProfitPeriod(db:D1Database,start:string,end:string){
 const [sources,history]=await Promise.all([readProfitSources(db,start,end),db.prepare(closingSelect+' WHERE period_start=? AND period_end=? ORDER BY revision DESC LIMIT 20').bind(start,end).all<ClosingRow>()])
 const rows=(history.results||[]).map(decode),closing=rows[0]||null
 return {ok:true as const,startDate:start,endDate:end,completePeriod:completedProfitPeriod(end),sources,closing,history:rows,sourcesChanged:!!closing&&JSON.stringify(closing.sources)!==JSON.stringify(sources)}
}
export async function handleProfitPeriod(db:D1Database,request:Request,actor:AuthUser|null){
 if(actor?.role!=='admin')return json({ok:false,message:'Нет доступа.'},{status:403})
 const url=new URL(request.url),start=url.searchParams.get('startDate')||'',end=url.searchParams.get('endDate')||''
 if(!validProfitPeriod(start,end))return json({ok:false,message:'Проверьте период (не более одного года).'},{status:400})
 if(request.method==='GET')return json(await readProfitPeriod(db,start,end),{headers:{'Cache-Control':'no-store'}})
 if(request.method!=='POST')return json({ok:false,message:'Операция недоступна.'},{status:405})
 if(!completedProfitPeriod(end))return json({ok:false,message:'Подтверждать можно только завершённый период.'},{status:409})
 const body=await request.json() as {amounts?:unknown;requestId?:unknown;expectedRevision?:unknown;note?:unknown;confirmed?:unknown;sources?:unknown}
 const amounts=body.amounts,requestId=typeof body.requestId==='string'?body.requestId:'',note=typeof body.note==='string'?body.note.trim():'',revision=body.expectedRevision
 if(!validProfitAmounts(amounts)||!/^[-a-zA-Z0-9_]{16,100}$/.test(requestId)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||revision>100000||!note||note.length>500||body.confirmed!==true)
  return json({ok:false,message:'Заполните все суммы, укажите основание и подтвердите сверку.'},{status:400})
 const canonical=JSON.stringify(Object.fromEntries(Object.keys(amounts).sort().map(k=>[k,amounts[k as keyof ProfitAmounts]])))
 const replay=await db.prepare('SELECT period_start,period_end,inputs_json,note,actor_user_id,revision FROM business_profit_closings WHERE request_id=?').bind(requestId).first<{period_start:string;period_end:string;inputs_json:string;note:string;actor_user_id:number;revision:number}>()
 if(replay){
  if(replay.period_start!==start||replay.period_end!==end||replay.inputs_json!==canonical||replay.note!==note||replay.actor_user_id!==actor.id||replay.revision!==revision+1)return json({ok:false,message:'Запрос уже использован.'},{status:409})
  return json(await readProfitPeriod(db,start,end))
 }
 const sources=await readProfitSources(db,start,end)
 if(JSON.stringify(sources)!==JSON.stringify(body.sources))return json({ok:false,message:'Исходные данные изменились. Обновите отчёт и повторите сверку.'},{status:409})
 await db.prepare(`INSERT OR IGNORE INTO business_profit_closings(period_start,period_end,revision,request_id,inputs_json,sources_json,note,actor_user_id,created_at)
 SELECT ?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(revision) FROM business_profit_closings WHERE period_start=? AND period_end=?),0)=?`)
 .bind(start,end,revision+1,requestId,canonical,JSON.stringify(sources),note,actor.id,new Date().toISOString(),start,end,revision).run()
 const written=await db.prepare('SELECT actor_user_id,inputs_json,note,revision,period_start,period_end FROM business_profit_closings WHERE request_id=?').bind(requestId).first<{actor_user_id:number;inputs_json:string;note:string;revision:number;period_start:string;period_end:string}>()
 if(!written||written.actor_user_id!==actor.id||written.inputs_json!==canonical||written.note!==note||written.revision!==revision+1||written.period_start!==start||written.period_end!==end)return json({ok:false,message:'Отчёт уже обновлён. Перезагрузите данные.'},{status:409})
 return json(await readProfitPeriod(db,start,end))
}

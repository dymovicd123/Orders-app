import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {monthDates,validDate,validateMetrics,metricKeys,summarize,type Campaign,type Daily} from '../../shared/targetMetrics.ts'
export const isTargetUser=(user:AuthUser|null)=>user?.role!=='admin'&&user?.employeeRole==='Таргетолог'
export const targetAllowedPath=(path:string,method:string)=>(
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
const campaign=(v:unknown):Campaign=>{if(v!=='messages'&&v!=='traffic')throw Error('Выберите направление рекламы.');return v}
export async function handleTargetRoute(db:D1Database,request:Request,user:AuthUser|null){
 const url=new URL(request.url)
 if(!url.pathname.startsWith('/api/target/'))return null
 const denied=targetAccessDenied(user,url.pathname,request.method);if(denied)return denied
 if(!user)return json({ok:false,message:'Войдите в систему.'},{status:401})
 try{
  if(url.pathname==='/api/target/month'&&request.method==='GET'){
   const type=campaign(url.searchParams.get('type')),month=url.searchParams.get('month')||'',dates=monthDates(month)
   const result=await db.prepare(`SELECT ${selection} FROM target_daily_metrics WHERE campaign_type=? AND business_date BETWEEN ? AND ? ORDER BY business_date`).bind(type,dates[0],dates.at(-1)).all<Daily>()
   const rows=result.results||[]
   // Business totals are intentionally visible only to admin. They are not
   // attributed to either advertising direction.
   let business=null
   if(user.role==='admin'){
    const start=dates[0],end=dates.at(-1)
    const lead=await db.prepare('SELECT COUNT(*) AS records,COALESCE(SUM(accepted_count),0) AS accepted,COALESCE(SUM(bad_count),0) AS bad FROM lead_records WHERE lead_date BETWEEN ? AND ?').bind(start,end).first<{records:number;accepted:number;bad:number}>()
    const sales=await db.prepare(`WITH history AS (
      SELECT customer_id,order_date FROM orders WHERE order_status<>'deleted' AND total_amount>0
      UNION ALL SELECT customer_id,order_date FROM retained_order_summaries s WHERE total_amount>0
      AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=s.original_order_id)
    ), firsts AS (SELECT customer_id,MIN(order_date) AS first_date FROM history WHERE customer_id IS NOT NULL GROUP BY customer_id)
    SELECT (SELECT COUNT(*) FROM history WHERE order_date BETWEEN ? AND ?) AS orders,
     (SELECT COUNT(*) FROM firsts WHERE first_date BETWEEN ? AND ?) AS newCustomers`).bind(start,end,start,end).first<{orders:number;newCustomers:number}>()
    const budgets=await db.prepare('SELECT campaign_type AS type,COUNT(budget_kzt_minor) AS n,SUM(budget_kzt_minor) AS amount FROM target_daily_metrics WHERE business_date BETWEEN ? AND ? GROUP BY campaign_type').bind(start,end).all<{type:string;n:number;amount:number|null}>()
    business={lead,sales,budgets:budgets.results||[]}
   }
   return json({ok:true,month,type,rows,summary:summarize(rows),business})
  }
  if(url.pathname==='/api/target/day'&&request.method==='PUT'){
   const input=await request.json() as Record<string,unknown>,type=campaign(input.type),date=String(input.date||''),rev=input.revision
   if(!validDate(date)||typeof rev!=='number'||!Number.isSafeInteger(rev)||rev<0)throw Error('Некорректная дата или версия записи.')
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
   if(date>today)throw Error('Нельзя вносить фактические расходы за будущую дату.')
   const metrics=validateMetrics(input.metrics),values=metricKeys.map(k=>metrics[k]),stamp=new Date().toISOString()
   const saved=rev===0?await db.prepare(`INSERT INTO target_daily_metrics(campaign_type,business_date,budget_kzt_minor,budget_usd_minor,impressions,all_clicks,link_clicks,whatsapp,revision,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,1,?,?) ON CONFLICT(campaign_type,business_date) DO NOTHING`).bind(type,date,...values,stamp,user.id).run():
    await db.prepare(`UPDATE target_daily_metrics SET budget_kzt_minor=?,budget_usd_minor=?,impressions=?,all_clicks=?,link_clicks=?,whatsapp=?,revision=revision+1,updated_at=?,updated_by=? WHERE campaign_type=? AND business_date=? AND revision=?`).bind(...values,stamp,user.id,type,date,rev).run()
   if(saved.meta?.changes!==1)return json({ok:false,message:'Данные уже изменились. Обновите месяц перед повторным сохранением.'},{status:409})
   return json({ok:true,row:{date,...metrics,revision:rev+1}})
  }
  return json({ok:false,message:'Неизвестный маршрут.'},{status:404})
 }catch(e){return json({ok:false,message:e instanceof Error?e.message:'Проверьте данные.'},{status:400})}
}

import {progressReport} from './crm-progress-report.ts'
import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm,crmStages,type CrmStage} from '../../shared/crm.ts'
import {crmTaskToday} from '../../shared/crm-tasks.ts'
import {parseAnalyticsFilter,analyticsBounds,analyticsDays,emptyMetric,emptyMoney,type AnalyticsMetric,type AnalyticsRow,type AnalyticsMoney,type CrmAnalytics} from '../../shared/crm-analytics.ts'
const fail=(message:string,status=400)=>json({ok:false,message},{status})
type Group=AnalyticsRow&{dimension:'total'|'source'|'owner'|'day'}
const fields=Object.keys(emptyMetric()) as (keyof AnalyticsMetric)[]
const selectMetrics=fields.map(k=>'COALESCE(SUM('+k+'),0) AS '+k).join(',')
function metric(row?:Partial<AnalyticsMetric>):AnalyticsMetric{const result=emptyMetric();for(const k of fields)result[k]=Number(row?.[k]||0);return result}
const orderFacts=`order_facts AS (
 SELECT x.lead_id,x.order_id,
 CASE WHEN o.id IS NOT NULL THEN CASE WHEN o.external_id=x.order_ref AND o.sales_channel='retail' AND o.order_status<>'deleted' AND o.customer_id=x.customer_id THEN 1 ELSE 0 END
      WHEN s.original_order_id IS NOT NULL AND s.external_id=x.order_ref AND s.sales_channel='retail' AND s.customer_id=x.customer_id THEN 1 ELSE 0 END AS valid,
 CASE WHEN o.id IS NOT NULL THEN o.order_date ELSE s.order_date END AS orderDate,
 CASE WHEN o.id IS NOT NULL THEN o.total_amount ELSE s.total_amount END AS totalAmount,
 CASE WHEN o.id IS NOT NULL THEN o.received_amount ELSE s.received_amount END AS receivedAmount,
 CASE WHEN o.id IS NOT NULL THEN o.debt_amount ELSE s.debt_amount END AS debtAmount,
 CASE WHEN o.id IS NOT NULL THEN o.return_amount ELSE s.return_amount END AS returnAmount
 FROM crm_order_links x JOIN scoped l ON l.id=x.lead_id
 LEFT JOIN orders o ON o.id=x.order_id
 LEFT JOIN retained_order_summaries s ON o.id IS NULL AND s.original_order_id=x.order_id
)`
const moneyProjection="COUNT(*) AS orders,COALESCE(SUM(totalAmount),0) AS totalAmount,COALESCE(SUM(receivedAmount),0) AS receivedAmount,COALESCE(SUM(debtAmount),0) AS debtAmount,COALESCE(SUM(returnAmount),0) AS returnAmount"
export async function handleCrmAnalytics(db:D1Database,request:Request,user:AuthUser):Promise<Response>{
 if(!canUseCrm(user))return fail('Нет доступа к CRM.',403)
 if(request.method!=='GET')return fail('Действие не поддерживается.',405)
 const filter=parseAnalyticsFilter(new URL(request.url).searchParams)
 if(!filter)return fail('Укажите корректный период до 366 дней, не позже сегодняшнего дня.')
 if(user.role!=='admin'&&filter.owner&&filter.owner!==String(user.id))return fail('Доступна только ваша аналитика CRM.',403)
 const {start,end}=analyticsBounds(filter),today=crmTaskToday(),now=new Date().toISOString(),clauses=['1=1'],args:(string|number)[]=[]
 if(user.role!=='admin'){clauses.push('l.owner_user_id=?');args.push(user.id)}
 else if(filter.owner==='unassigned')clauses.push('l.owner_user_id IS NULL')
 else if(filter.owner){clauses.push('l.owner_user_id=?');args.push(Number(filter.owner))}
 if(filter.source){clauses.push('l.source=?');args.push(filter.source)}
 const pipeline=new URL(request.url).searchParams.get('pipeline')
 if(pipeline){clauses.push('l.pipeline_id=?');args.push(pipeline)}
 const scoped=`WITH scoped AS (SELECT l.*,CASE WHEN l.owner_user_id IS NULL THEN 'Без ответственного' ELSE COALESCE(NULLIF(u.display_name,''),u.login,'Сотрудник #'||l.owner_user_id) END AS ownerName FROM crm_leads l LEFT JOIN app_users u ON u.id=l.owner_user_id WHERE ${clauses.join(' AND ')})`
 const cohort=scoped+", cohort AS (SELECT * FROM scoped WHERE created_at>=? AND created_at<? AND created_at<=?)"
 const cohortArgs=[...args,start,end,now]
 const firstReplies=` first_in AS (
  SELECT c.id AS conversationId,c.lead_id,m.seq,m.occurred_at,ROW_NUMBER() OVER(PARTITION BY c.id ORDER BY m.occurred_at,m.seq) AS rn
  FROM cohort l JOIN crm_conversations c ON c.lead_id=l.id JOIN crm_messages m ON m.conversation_id=c.id
  WHERE m.direction='in' AND m.merged_into_id IS NULL AND m.occurred_at>=? AND m.occurred_at<? AND m.occurred_at<=?
 ),
 first_match AS (
  SELECT f.conversationId,f.lead_id,f.occurred_at,
   (SELECT m.seq FROM crm_messages m WHERE m.conversation_id=f.conversationId AND m.direction='out' AND m.merged_into_id IS NULL AND m.status IN ('sent','delivered','read') AND (m.occurred_at>f.occurred_at OR (m.occurred_at=f.occurred_at AND m.seq>f.seq)) AND m.occurred_at<? AND m.occurred_at<=? ORDER BY m.occurred_at,m.seq LIMIT 1) AS replySeq
  FROM first_in f WHERE f.rn=1
 ),
 replies AS (
  SELECT f.conversationId,f.lead_id,f.occurred_at,m.occurred_at AS replyAt,CASE WHEN m.origin='crm' THEN m.actor_id END AS responder
  FROM first_match f LEFT JOIN crm_messages m ON m.seq=f.replySeq
 )`
 const authors=cohort+','+firstReplies+`
 SELECT r.responder AS id,CASE WHEN r.responder IS NULL THEN 'Вне CRM' ELSE COALESCE(NULLIF(u.display_name,''),u.login,'Сотрудник #'||r.responder) END AS name,
  COUNT(*) AS answered,SUM(unixepoch(r.replyAt)-unixepoch(r.occurred_at)) AS replySeconds
 FROM replies r LEFT JOIN app_users u ON u.id=r.responder WHERE r.replyAt IS NOT NULL
 GROUP BY r.responder ORDER BY answered DESC,name,r.responder`
 const aggregation=cohort+','+orderFacts+`,
 order_totals AS (
  SELECT o.lead_id,SUM(CASE WHEN valid=1 THEN 1 ELSE 0 END) AS orders,SUM(CASE WHEN valid=0 THEN 1 ELSE 0 END) AS excludedOrders,
   SUM(CASE WHEN valid=1 THEN COALESCE(totalAmount,0) ELSE 0 END) AS totalAmount,SUM(CASE WHEN valid=1 THEN COALESCE(receivedAmount,0) ELSE 0 END) AS receivedAmount,
   SUM(CASE WHEN valid=1 THEN COALESCE(debtAmount,0) ELSE 0 END) AS debtAmount,SUM(CASE WHEN valid=1 THEN COALESCE(returnAmount,0) ELSE 0 END) AS returnAmount
  FROM order_facts o JOIN cohort l ON l.id=o.lead_id GROUP BY o.lead_id
 ),
 task_totals AS (
  SELECT t.lead_id,SUM(CASE WHEN t.state='open' THEN 1 ELSE 0 END) AS tasksOpen,SUM(CASE WHEN t.state='open' AND t.due_date<? THEN 1 ELSE 0 END) AS tasksOverdue,SUM(CASE WHEN t.state='done' THEN 1 ELSE 0 END) AS tasksDone FROM crm_tasks t JOIN cohort l ON l.id=t.lead_id GROUP BY t.lead_id
 ),
${firstReplies},
 response_totals AS (
  SELECT lead_id,COUNT(*) AS threads,COUNT(replyAt) AS answered,COALESCE(SUM(unixepoch(replyAt)-unixepoch(occurred_at)),0) AS replySeconds FROM replies GROUP BY lead_id
 ),
 facts AS (
  SELECT l.id,l.source,COALESCE(CAST(l.owner_user_id AS TEXT),'unassigned') AS ownerKey,l.ownerName,date(l.created_at,'+5 hours') AS localDay,1 AS leads,
   CASE WHEN l.stage NOT IN ('won','lost') THEN 1 ELSE 0 END AS open,CASE WHEN l.stage='won' THEN 1 ELSE 0 END AS won,CASE WHEN l.stage='lost' THEN 1 ELSE 0 END AS lost,
   CASE WHEN COALESCE(o.orders,0)>0 THEN 1 ELSE 0 END AS withOrders,COALESCE(o.orders,0) AS orders,COALESCE(o.excludedOrders,0) AS excludedOrders,
   COALESCE(o.totalAmount,0) AS totalAmount,COALESCE(o.receivedAmount,0) AS receivedAmount,COALESCE(o.debtAmount,0) AS debtAmount,COALESCE(o.returnAmount,0) AS returnAmount,
   COALESCE(t.tasksOpen,0) AS tasksOpen,COALESCE(t.tasksOverdue,0) AS tasksOverdue,COALESCE(t.tasksDone,0) AS tasksDone,
   CASE WHEN l.stage NOT IN ('won','lost') AND l.due_date<>'' AND l.due_date<? THEN 1 ELSE 0 END AS contactsOverdue,
   COALESCE(r.threads,0) AS threads,COALESCE(r.answered,0) AS answered,COALESCE(r.replySeconds,0) AS replySeconds
  FROM cohort l LEFT JOIN order_totals o ON o.lead_id=l.id LEFT JOIN task_totals t ON t.lead_id=l.id LEFT JOIN response_totals r ON r.lead_id=l.id
 ),
 groups AS (
  SELECT 'total' AS dimension,'all' AS key,'Все' AS label,f.* FROM facts f
  UNION ALL SELECT 'source',source,source,f.* FROM facts f
  UNION ALL SELECT 'owner',ownerKey,ownerName,f.* FROM facts f
  UNION ALL SELECT 'day',localDay,localDay,f.* FROM facts f
 )
 SELECT dimension,key,label,`+selectMetrics+' FROM groups GROUP BY dimension,key,label'
 try{
  const stagesSql=cohort+`, visited AS (
   SELECT l.id,COALESCE(l.custom_stage,l.stage) AS stage FROM cohort l
   UNION SELECT e.lead_id,COALESCE(m.to_stage,e.to_stage) FROM crm_events e JOIN cohort l ON l.id=e.lead_id
   LEFT JOIN crm_position_events m ON m.event_id=e.id
   WHERE (m.event_id IS NOT NULL OR e.kind='created' OR e.from_stage IS NOT e.to_stage)
   AND (COALESCE(m.to_pipeline,'default')=l.pipeline_id OR ? IS NULL) AND e.kind IN ('created','changed') AND e.to_stage IS NOT NULL AND e.created_at<=?
  ), reach AS (SELECT stage,COUNT(*) AS reached FROM visited GROUP BY stage), current AS (SELECT COALESCE(custom_stage,stage) AS stage,COUNT(*) AS current FROM cohort GROUP BY COALESCE(custom_stage,stage))
  SELECT reach.stage AS id,reach.reached,COALESCE(current.current,0) AS current FROM reach LEFT JOIN current ON current.stage=reach.stage`
  const reasonsSql=cohort+" SELECT CASE WHEN trim(loss_reason)='' THEN 'Не указана' ELSE trim(loss_reason) END AS reason,COUNT(*) AS count FROM cohort WHERE stage='lost' GROUP BY 1 ORDER BY count DESC,reason LIMIT 30"
  const ownerSql="SELECT u.id,COALESCE(NULLIF(u.display_name,''),u.login,'Сотрудник #'||u.id) AS name FROM app_users u WHERE "+(user.role==='admin'?"(EXISTS(SELECT 1 FROM crm_leads l WHERE l.owner_user_id=u.id) OR (u.role='manager' AND u.is_active=1 AND EXISTS(SELECT 1 FROM managers m WHERE m.id=u.manager_id AND m.role='Менеджер' AND m.is_active=1)))":"u.id=?")+" ORDER BY name,id"
  // All SELECTs run in one D1 batch so the report uses a consistent read snapshot.
  const result=await db.batch([
   db.prepare(aggregation).bind(...cohortArgs,today,start,end,now,end,now,today),
   db.prepare(stagesSql).bind(...cohortArgs,pipeline,now),
   db.prepare(reasonsSql).bind(...cohortArgs),
   db.prepare(scoped+','+orderFacts+' SELECT '+moneyProjection+' FROM order_facts WHERE valid=1 AND orderDate>=? AND orderDate<=?').bind(...args,filter.from,filter.to),
   db.prepare(ownerSql).bind(...(user.role==='admin'?[]:[user.id])),
   ...progressReport(db,cohort,cohortArgs,now,firstReplies,start,end,user.role==='admin'),
   ...(user.role==='admin'?[db.prepare(authors).bind(...cohortArgs,start,end,now,end,now)]:[])
  ])
  if(result.some(r=>!r.success))throw Error('Incomplete report')
  const rows=result[0].results as Group[],stageRows=result[1].results as {id:CrmStage;current:number;reached:number}[],reasons=result[2].results as CrmAnalytics['lossReasons']
  const summary=metric(rows.find(r=>r.dimension==='total')),group=(name:Group['dimension'])=>rows.filter(r=>r.dimension===name).map(r=>({key:r.key,label:r.label,...metric(r)}))
  const dayRows=group('day'),byDay=analyticsDays(filter).map(key=>dayRows.find(r=>r.key===key)||{key,label:key,...emptyMetric()})
  const periodOrders=emptyMoney(),moneyRow=result[3].results[0] as Partial<AnalyticsMoney>|undefined
  for(const key of Object.keys(periodOrders) as (keyof AnalyticsMoney)[])periodOrders[key]=Number(moneyRow?.[key]||0)
  const progress={stages:result[5].results,delayed:result[6].results,automation:result[7].results[0],
   accounts:result[8].results,authors:result[9]?.results} as CrmAnalytics['progress']
  const data:CrmAnalytics={ok:true,progress,responders:result[10]?.results as CrmAnalytics['responders'],filter,asOf:now,summary,bySource:group('source').sort((a,b)=>b.leads-a.leads||a.key.localeCompare(b.key)),byOwner:group('owner').sort((a,b)=>b.leads-a.leads||a.key.localeCompare(b.key)),byDay,stages:[...crmStages.map(([id])=>stageRows.find(r=>r.id===id)||{id,current:0,reached:0}),...stageRows.filter(r=>r.id.startsWith('s_'))],lossReasons:reasons,otherLosses:Math.max(0,summary.lost-reasons.reduce((n,r)=>n+r.count,0)),periodOrders,owners:result[4].results as CrmAnalytics['owners']}
  return json(data,{headers:{'Cache-Control':'no-store'}})
 }catch(e){console.error('CRM analytics failed',e instanceof Error?e.message:'unknown');return fail('Не удалось рассчитать аналитику CRM. Попробуйте обновить отчёт.',503)}
}

import {crmStages,crmClosed,type CrmStage,type CrmLead,type CrmEvent,type CrmOwner} from '../../../shared/crm'
import {parseAnalyticsFilter,analyticsBounds,analyticsDays,analyticsDay,emptyMetric,emptyMoney,type AnalyticsMetric,type AnalyticsRow,type CrmAnalytics} from '../../../shared/crm-analytics'
import {crmTaskToday,type CrmTask,type CrmTaskList} from '../../../shared/crm-tasks'
type Thread={leadId:string;messages:{direction:string;createdAt:string}[]}
export function createDemoAnalytics(leads:CrmLead[],owners:CrmOwner[],events:Record<string,CrmEvent[]>,threads:Thread[],tasks:(url:URL,init?:RequestInit)=>Response){
 return async(url:URL)=>{
  const filter=parseAnalyticsFilter(url.searchParams)
  if(!filter)return Response.json({ok:false,message:'Укажите корректный период до 366 дней.'},{status:400})
  const {start,end}=analyticsBounds(filter),today=crmTaskToday(),now=new Date().toISOString()
  const pipeline=url.searchParams.get('pipeline')
  const scoped=leads.filter(l=>(!pipeline||(l.pipelineId??'default')===pipeline)&&(!filter.source||l.source===filter.source)&&(!filter.owner||(filter.owner==='unassigned'?l.ownerId===null:l.ownerId===Number(filter.owner))))
  const cohort=scoped.filter(l=>new Date(l.createdAt).toISOString()>=start&&new Date(l.createdAt).toISOString()<end&&new Date(l.createdAt).toISOString()<=now)
  const allTasks:CrmTask[]=[]
  for(let offset=0;;offset+=50){const d=await tasks(new URL('https://demo.invalid/api/crm/tasks?state=all&offset='+offset)).json() as CrmTaskList;allTasks.push(...d.tasks);if(!d.hasMore)break}
  const summary=emptyMetric(),sources=new Map<string,AnalyticsRow>(),managers=new Map<string,AnalyticsRow>(),days=new Map<string,AnalyticsRow>(),reasons=new Map<string,number>(),stages=[...new Set<CrmStage>([...crmStages.map(([id])=>id),...cohort.flatMap(l=>[l.stage,...(events[l.id]??[]).flatMap(e=>e.toStage?[e.toStage]:[])])])].map(id=>({id,current:0,reached:0}))
  function add(target:AnalyticsMetric,m:AnalyticsMetric){for(const key of Object.keys(m) as (keyof AnalyticsMetric)[])target[key]+=m[key]}
  function group(map:Map<string,AnalyticsRow>,key:string,label:string,m:AnalyticsMetric){let row=map.get(key);if(!row){row={key,label,...emptyMetric()};map.set(key,row)}add(row,m)}
  for(const l of cohort){
   const m=emptyMetric();m.leads=1;m.won=Number(l.stage==='won');m.lost=Number(l.stage==='lost');m.open=Number(!crmClosed(l.stage));m.contactsOverdue=Number(!!m.open&&!!l.dueDate&&l.dueDate<today)
   const ts=allTasks.filter(t=>t.leadId===l.id);m.tasksOpen=ts.filter(t=>t.state==='open').length;m.tasksOverdue=ts.filter(t=>t.state==='open'&&t.dueDate<today).length;m.tasksDone=ts.filter(t=>t.state==='done').length
   // Demo message timestamps are synthetic; real API response samples require confirmed outbound delivery.
   for(const t of threads.filter(t=>t.leadId===l.id)){const msgs=t.messages.map(x=>({...x,at:new Date(x.createdAt).toISOString()})).filter(x=>x.at>=start&&x.at<end&&x.at<=now).sort((a,b)=>a.at.localeCompare(b.at));const first=msgs.findIndex(x=>x.direction==='in');if(first<0)continue;m.threads++;const reply=msgs.slice(first+1).find(x=>x.direction==='out');if(reply){m.answered++;m.replySeconds+=(Date.parse(reply.at)-Date.parse(msgs[first].at))/1000}}
   for(const stage of stages){if(l.stage===stage.id)stage.current++;if(l.stage===stage.id||(events[l.id]||[]).some(e=>e.toStage===stage.id&&e.kind!=='note'&&(!pipeline||(e.toPipeline??'default')===pipeline)))stage.reached++}
   if(m.lost){const reason=l.lossReason.trim()||'Не указана';reasons.set(reason,(reasons.get(reason)||0)+1)}
   add(summary,m);group(sources,l.source,l.source,m);group(managers,l.ownerId===null?'unassigned':String(l.ownerId),l.ownerName||'Без ответственного',m);const day=analyticsDay(l.createdAt);group(days,day,day,m)
  }
  const sort=(map:Map<string,AnalyticsRow>)=>[...map.values()].sort((a,b)=>b.leads-a.leads||a.key.localeCompare(b.key)),lossReasons=[...reasons].map(([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count||a.reason.localeCompare(b.reason)).slice(0,30)
  // Existing demo purchase histories are not CRM order links. Do not count them as attributed sales.
  const data:CrmAnalytics={ok:true,filter,asOf:now,summary,bySource:sort(sources),byOwner:sort(managers),byDay:analyticsDays(filter).map(key=>days.get(key)||{key,label:key,...emptyMetric()}),stages,lossReasons,otherLosses:Math.max(0,summary.lost-lossReasons.reduce((n,r)=>n+r.count,0)),periodOrders:emptyMoney(),owners:owners.map(o=>({...o}))}
  return Response.json(data)
 }
}

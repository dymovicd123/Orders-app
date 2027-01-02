import {crmSources,type CrmStage,type CrmSource} from './crm.ts'
import {crmTaskToday,validCrmTaskDate} from './crm-tasks.ts'
export type AnalyticsFilter={from:string;to:string;source:CrmSource|'';owner:string}
export type AnalyticsMetric={leads:number;open:number;won:number;lost:number;withOrders:number;orders:number;excludedOrders:number;totalAmount:number;receivedAmount:number;debtAmount:number;returnAmount:number;tasksOpen:number;tasksOverdue:number;tasksDone:number;contactsOverdue:number;threads:number;answered:number;replySeconds:number}
export type AnalyticsRow=AnalyticsMetric&{key:string;label:string}
export type AnalyticsStage={id:CrmStage;current:number;reached:number}
export type AnalyticsMoney=Pick<AnalyticsMetric,'orders'|'totalAmount'|'receivedAmount'|'debtAmount'|'returnAmount'>
export type CrmAnalytics={ok:true;progress?:ProgressReport;responders?:{id:number|null;name:string;answered:number;replySeconds:number}[];filter:AnalyticsFilter;asOf:string;summary:AnalyticsMetric;bySource:AnalyticsRow[];byOwner:AnalyticsRow[];byDay:AnalyticsRow[];stages:AnalyticsStage[];lossReasons:{reason:string;count:number}[];otherLosses:number;periodOrders:AnalyticsMoney;owners:{id:number;name:string}[]}
export const emptyMetric=():AnalyticsMetric=>({leads:0,open:0,won:0,lost:0,withOrders:0,orders:0,excludedOrders:0,totalAmount:0,receivedAmount:0,debtAmount:0,returnAmount:0,tasksOpen:0,tasksOverdue:0,tasksDone:0,contactsOverdue:0,threads:0,answered:0,replySeconds:0})
export const emptyMoney=():AnalyticsMoney=>({orders:0,totalAmount:0,receivedAmount:0,debtAmount:0,returnAmount:0})
export const ratio=(n:number,d:number)=>d>0?100*n/d:null
export function defaultAnalyticsFilter():AnalyticsFilter{const today=crmTaskToday(),from=today.slice(0,7)+'-01';return {from,to:today,source:'',owner:''}}
export function parseAnalyticsFilter(p:URLSearchParams):AnalyticsFilter|null{
 const defaults=defaultAnalyticsFilter(),from=p.get('from')??defaults.from,to=p.get('to')??defaults.to,source=p.get('source')||'',owner=p.get('owner')||''
 if(!validCrmTaskDate(from)||!validCrmTaskDate(to)||from<'2026-01-01'||from>to||to>crmTaskToday()||(Date.parse(to)-Date.parse(from))/86400000>365)return null
 if(source&&!crmSources.some(([id])=>id===source))return null
 if(owner&&owner!=='unassigned'&&(!/^\d+$/.test(owner)||!Number.isSafeInteger(Number(owner))||Number(owner)<=0))return null
 return {from,to,source:source as AnalyticsFilter['source'],owner}
}
// All CRM records are from 2026 onward, Kazakhstan uses UTC+05 throughout this range.
export function analyticsBounds(f:AnalyticsFilter){return {start:new Date(f.from+'T00:00:00+05:00').toISOString(),end:new Date(Date.parse(f.to+'T00:00:00+05:00')+86400000).toISOString()}}
export const analyticsDay=(s:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s))
export function analyticsDays(f:AnalyticsFilter){const days:string[]=[];for(let t=Date.parse(f.from);t<=Date.parse(f.to);t+=86400000)days.push(new Date(t).toISOString().slice(0,10));return days}

export type ProgressReport={
 stages:{pipelineId:string;stage:CrmStage;count:number;averageSeconds:number;maxSeconds:number;hours:number|null;overdue:number}[]
 delayed:{id:string;name:string;ownerName:string;pipelineId:string;stage:CrmStage;seconds:number;hours:number}[]
 automation:{assigned:number;waiting:number;replies:number;orders:number;tasks:number;completed:number;wonSeconds:number|null}
 accounts:{id:string;label:string;channel:string;threads:number;answered:number;replySeconds:number}[]
 authors?:{accountId:string;label:string;channel:string;actorId:number|null;actor:string;messages:number;dialogs:number}[]
}

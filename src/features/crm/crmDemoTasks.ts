import type {CrmLead} from '../../../shared/crm'
import {crmClosed} from '../../../shared/crm'
import {crmTaskToday,validCrmTaskDate,type CrmTask,type CrmTaskEvent} from '../../../shared/crm-tasks'
type Stored=Omit<CrmTask,'leadName'|'ownerId'|'ownerName'>
export function createDemoTasks(leads:CrmLead[]){
 const tasks:Stored[]=[],events:Record<string,CrmTaskEvent[]>={}
 const today=crmTaskToday(),now=()=>new Date().toISOString()
 const event=(t:Stored,kind:CrmTaskEvent['kind'])=>(events[t.id]??=[]).unshift({revision:t.revision,kind,actorName:'Демо менеджер',title:t.title,dueDate:t.dueDate,state:t.state,createdAt:t.updatedAt})
 for(const [i,title,dueDate] of [[0,'Проверить наличие в каталоге',today],[4,'Уточнить удобное время звонка','2020-01-01']] as const){const l=leads[i];if(!l)continue;const t:Stored={id:crypto.randomUUID(),leadId:l.id,title,dueDate,state:'open',revision:1,createdAt:now(),updatedAt:now(),completedAt:null};tasks.push(t);event(t,'created')}
 const reply=(body:unknown,status=200)=>Response.json(body,{status})
 const fail=(message:string,status=400)=>reply({ok:false,message},status)
 const project=(t:Stored):CrmTask=>{const l=leads.find(l=>l.id===t.leadId)!;return {...t,leadName:l.name,ownerId:l.ownerId,ownerName:l.ownerName}}
 return (url:URL,init:RequestInit={})=>{
  const method=init.method||'GET',p=url.searchParams,id=url.pathname.split('/')[4],b=init.body?JSON.parse(String(init.body)):{},day=crmTaskToday()
  if(!id&&method==='GET'){
   const all=tasks.filter(t=>!p.get('leadId')||t.leadId===p.get('leadId')),state=p.get('state')||'open',offset=Number(p.get('offset')||0)
   const counts={overdue:all.filter(t=>t.state==='open'&&t.dueDate<day).length,today:all.filter(t=>t.state==='open'&&t.dueDate===day).length,upcoming:all.filter(t=>t.state==='open'&&t.dueDate>day).length,done:all.filter(t=>t.state==='done').length}
   const rows=all.filter(t=>state==='all'||state==='done'&&t.state==='done'||t.state==='open'&&(state==='open'||state==='overdue'&&t.dueDate<day||state==='today'&&t.dueDate===day||state==='upcoming'&&t.dueDate>day)).sort((a,b)=>Number(a.state==='done')-Number(b.state==='done')||a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id))
   return reply({ok:true,tasks:rows.slice(offset,offset+50).map(project),counts,hasMore:rows.length>offset+50,today:day})
  }
  if(!id&&method==='POST'){
   const l=leads.find(l=>l.id===b.leadId),existing=tasks.find(t=>t.id===b.id)
   if(existing)return existing.leadId===b.leadId&&existing.title===String(b.title).trim()&&existing.dueDate===b.dueDate?reply({ok:true,task:project(existing)}):fail('Конфликт задачи.',409)
   if(!l||crmClosed(l.stage)||typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>250||!validCrmTaskDate(b.dueDate))return fail('Проверьте сделку, задачу и срок.')
   const t:Stored={id:b.id,leadId:l.id,title:b.title.trim(),dueDate:b.dueDate,state:'open',revision:1,createdAt:now(),updatedAt:now(),completedAt:null};tasks.push(t);event(t,'created');return reply({ok:true,task:project(t)})
  }
  const t=tasks.find(t=>t.id===id);if(!t)return fail('Задача не найдена.',404)
  if(method==='GET')return reply({ok:true,task:project(t),events:events[t.id]||[]})
  if(method==='PATCH'){
   if(b.revision!==t.revision)return fail('Задача уже изменена.',409)
   const state=b.state??t.state,title=b.title??t.title,dueDate=b.dueDate??t.dueDate
   if(!['open','done'].includes(state)||typeof title!=='string'||!title.trim()||title.trim().length>250||!validCrmTaskDate(dueDate))return fail('Проверьте задачу.')
   if(state===t.state&&title.trim()===t.title&&dueDate===t.dueDate)return reply({ok:true,task:project(t)})
   const kind=state===t.state?'edited':state==='done'?'completed':'reopened';Object.assign(t,{state,title:title.trim(),dueDate,revision:t.revision+1,updatedAt:now(),completedAt:state==='done'?t.completedAt||now():null});event(t,kind);return reply({ok:true,task:project(t)})
  }
  return fail('Действие не поддерживается.',405)
 }
}

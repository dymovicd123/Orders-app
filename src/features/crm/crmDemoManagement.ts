import {crmClosed,type CrmLead,type CrmOwner} from '../../../shared/crm'
import {crmTaskToday,type CrmTaskList} from '../../../shared/crm-tasks'
import {CRM_ALL_PERMISSIONS,validCrmMask,type CrmPermissionRow,type CrmNotification} from '../../../shared/crm-management'
type DemoThread={leadId:string;unread:number;messages:{id:string;direction:string;createdAt:string}[]}
export function createDemoManagement(leads:CrmLead[],owners:CrmOwner[],threads:DemoThread[],tasks:(url:URL,init?:RequestInit)=>Response){
 const permissions=new Map<number,CrmPermissionRow>(),read=new Set<string>()
 const reply=(body:unknown,status=200)=>Response.json(body,{status})
 return async(url:URL,init:RequestInit={})=>{
  const method=init.method||'GET',path=url.pathname
  if(path==='/api/crm/permissions/me')return reply({ok:true,mask:CRM_ALL_PERMISSIONS})
  if(path==='/api/crm/permissions'){
   if(method==='GET')return reply({ok:true,managers:owners.map(o=>permissions.get(o.id)||{...o,mask:31,revision:0})})
   const b=JSON.parse(String(init.body||'{}')),o=owners.find(o=>o.id===b.id)
   if(!o||!validCrmMask(b.mask))return reply({ok:false,message:'Проверьте права.'},400)
   const current=permissions.get(o.id)||{...o,mask:31,revision:0}
   if(b.revision!==current.revision)return reply({ok:false,message:'Права изменены.'},409)
   const manager=current.mask===b.mask?current:{...current,mask:b.mask,revision:current.revision+1};permissions.set(o.id,manager);return reply({ok:true,manager})
  }
  const day=crmTaskToday(),items:CrmNotification[]=[]
  const add=(n:Omit<CrmNotification,'read'>)=>items.push({...n,read:read.has(n.key)})
  for(const l of leads.filter(l=>!crmClosed(l.stage))){
   if(l.dueDate&&l.dueDate<=day)add({key:'contact:'+l.id+':'+l.revision+':'+(l.dueDate<day?'overdue':'today'),kind:'contact',leadId:l.id,conversationId:null,title:l.nextAction||'Связаться с клиентом',detail:l.name+' · срок '+l.dueDate,at:l.updatedAt,priority:l.dueDate<day?1:2})
   if(l.ownerId===null||!owners.some(o=>o.id===l.ownerId))add({key:'distribution:'+l.id+':'+l.revision,kind:'distribution',leadId:l.id,conversationId:null,title:'Нужен ответственный',detail:l.name,at:l.updatedAt,priority:2})
  }
  for(let offset=0;;offset+=50){
   const t=await tasks(new URL('https://demo.invalid/api/crm/tasks?state=open&offset='+offset)).json() as CrmTaskList
   for(const row of t.tasks||[])if(row.dueDate<=day)add({key:'task:'+row.id+':'+row.revision+':'+(row.dueDate<day?'overdue':'today'),kind:'task',leadId:row.leadId,conversationId:null,title:row.title,detail:row.leadName+' · срок '+row.dueDate,at:row.updatedAt,priority:row.dueDate<day?1:2})
   if(!t.hasMore)break
  }
  for(const t of threads){const last=t.messages.filter(m=>m.direction==='in').at(-1),l=leads.find(l=>l.id===t.leadId);if(t.unread&&last&&l)add({key:'message:'+last.id,kind:'message',leadId:l.id,conversationId:l.id,title:'Непрочитанная переписка',detail:l.name,at:last.createdAt,priority:2})}
  if(path.endsWith('/read')&&method==='POST'){const b=JSON.parse(String(init.body||'{}'));if(!Array.isArray(b.keys)||!b.keys.length||b.keys.length>50)return reply({ok:false,message:'Выберите уведомления.'},400);for(const n of items)if(b.keys.includes(n.key))read.add(n.key);return reply({ok:true})}
  items.sort((a,b)=>Number(a.read)-Number(b.read)||a.priority-b.priority||b.at.localeCompare(a.at)||a.key.localeCompare(b.key))
  const offset=Number(url.searchParams.get('offset')||0)
  return reply({ok:true,items:items.slice(offset,offset+50),unread:items.filter(n=>!n.read).length,hasMore:items.length>offset+50})
 }
}

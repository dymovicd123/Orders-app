import {parseDetails,searchableDetails,tagKey} from '../../../shared/crm-details'
import {canPlace} from '../../../shared/crm-pipeline'
import {createDemoAnalytics} from './crmDemoAnalytics'
import {createDemoManagement} from './crmDemoManagement'
import {createDemoPipeline} from './crmDemoPipeline'
import {createDemoDistribution} from './crmDemoDistribution'
import {createDemoTasks} from './crmDemoTasks'
import {createDemoStorage} from './crmDemoStorage'
import {crmMediaKind,type CrmMediaFile} from '../../../shared/crm-media'
import {crmContactPhone,crmClosed,type CrmLead,type CrmEvent,type CrmOwner,type CrmStage,type CrmSource} from '../../../shared/crm'
export type DemoMessage={id:string;direction:'in'|'out';body:string;createdAt:string;attachment?:CrmMediaFile;attachmentUrl?:string}
export type DemoConversation={leadId:string;messages:DemoMessage[];unread:number}
const day=(offset=0)=>{const d=new Date();d.setUTCDate(d.getUTCDate()+offset);return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(d)}
const stamp=(offset=0)=>new Date(Date.now()+offset*60000).toISOString()
const owners:CrmOwner[]=[{id:9001,name:'Менеджер А'},{id:9002,name:'Менеджер Б'},{id:9003,name:'Менеджер В'}]
const examples:[string,string,CrmStage,CrmSource,number|null,string,number|null][]=[
 ['Айгуль','Красный жилет · 48','new','instagram',null,'Ответить на сообщение',0],
 ['Аружан','Бархатный камзол · 44','new','whatsapp',null,'Уточнить размер',0],
 ['Дана','Подарок маме','new','instagram',null,'',null],
 ['Мадина','Жакет на мероприятие','new','whatsapp',9001,'Отправить фото',0],
 ['Алия','Комплект · 46','working','whatsapp',9002,'Проверить наличие',-1],
 ['Сауле','Жилет с вышивкой · 50','working','instagram',9001,'Подобрать цвет',0],
 ['Жанна','Доставка в Астану','working','telegram',9003,'Уточнить адрес',1],
 ['Асем','Синий камзол','contacted','instagram',9001,'Согласовать размер',-2],
 ['Лаура','Платье · 46','contacted','whatsapp',9002,'Отправить варианты',0],
 ['Гульмира','Жилет · 52','contacted','phone',9003,'Перезвонить',1],
 ['Дина','Комплект для торжества','offer','whatsapp',9002,'Подтвердить предложение',0],
 ['Назерке','Жакет · 44','offer','instagram',9001,'Уточнить решение',1],
 ['Меруерт','Красный камзол','decision','whatsapp',9003,'Связаться повторно',-1],
 ['Жазира','Комплект · 48','decision','instagram',9002,'Получить подтверждение',2],
 ['Айнур','Жилет · 46','won','whatsapp',9001,'',null],
 ['Камила','Камзол · 42','lost','instagram',9002,'',null]
]
export function createCrmDemo(){
 const storage=createDemoStorage()
 const urls:string[]=[]
 const leads:CrmLead[]=examples.map(([name,subject,stage,source,ownerId,nextAction,offset],i)=>({id:'demo-'+(i+1),name,subject,stage,source,ownerId,ownerName:owners.find(x=>x.id===ownerId)?.name||'',phone:'demo_'+(i+1),nextAction,dueDate:offset===null?'':day(offset),lossReason:stage==='lost'?'Не подошёл размер':'',revision:1,createdAt:stamp(-1440-i*30),updatedAt:stamp(-i*22)}))
 const events:Record<string,CrmEvent[]>={}
 const conversations:DemoConversation[]=[]
 const demoTasks=createDemoTasks(leads,conversations)
 for(const l of leads){
  events[l.id]=[{id:crypto.randomUUID(),kind:'created',actorName:'Демо CRM',body:'',fromStage:null,toStage:'new',fromOwner:null,toOwner:l.ownerId,createdAt:l.createdAt}]
  if(l.stage!=='new')events[l.id].unshift({id:crypto.randomUUID(),kind:'changed',actorName:l.ownerName||'Демо CRM',body:'',fromStage:'new',toStage:l.stage,fromOwner:l.ownerId,toOwner:l.ownerId,createdAt:stamp(-90)})
  if(['instagram','whatsapp','telegram'].includes(l.source)){
   const messages:DemoMessage[]=[{id:crypto.randomUUID(),direction:'in',body:'Здравствуйте! Интересует '+l.subject.toLowerCase()+'. Можно узнать подробнее?',createdAt:stamp(-160)}]
   if(l.stage!=='new')messages.push({id:crypto.randomUUID(),direction:'out',body:'Здравствуйте! Конечно, подберём подходящий вариант. Уточните, пожалуйста, пожелания.',createdAt:stamp(-140)},{id:crypto.randomUUID(),direction:'in',body:'Спасибо! Хотелось бы посмотреть фото и уточнить наличие.',createdAt:stamp(-110)})
   conversations.push({leadId:l.id,messages,unread:l.stage==='new'?1:0})
  }
 }
 const event=(l:CrmLead,kind:CrmEvent['kind'],body='',old?:CrmLead)=>{(events[l.id]??=[]).unshift({id:crypto.randomUUID(),kind,actorName:'Демо менеджер',body,fromPipeline:old?.pipelineId??'default',toPipeline:l.pipelineId??'default',fromStage:old?.stage??null,toStage:l.stage,fromOwner:old?.ownerId??null,toOwner:l.ownerId,createdAt:stamp()})}
 const result=(body:unknown,status=200)=>Response.json(body,{status})
 const fail=(message:string,status=400)=>result({ok:false,message},status)
 const analytics=createDemoAnalytics(leads,owners,events,conversations,demoTasks)
 const management=createDemoManagement(leads,owners,conversations,demoTasks)
 const pipeline=createDemoPipeline()
 const distribution=createDemoDistribution(leads,owners,(lead,old)=>event(lead,'changed','',old))
 const fetcher=async(input:RequestInfo|URL,init:RequestInit={})=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'https://demo.invalid'),m=init.method||'GET',p=url.searchParams
  if(url.pathname==='/api/crm/contact-matches'&&m==='POST'){
   const contact=crmContactPhone(JSON.parse(String(init.body)).phone)
   return result({ok:true,matches:leads.filter(l=>contact&&crmContactPhone(l.phone)===contact&&!crmClosed(l.stage)).slice(0,5)})
  }
  if(url.pathname==='/api/crm/analytics')return analytics(url)
  if(url.pathname.startsWith('/api/crm/permissions')||url.pathname.startsWith('/api/crm/notifications'))return management(url,init)
  if(url.pathname==='/api/crm/pipeline')return pipeline(url,init)
  if(url.pathname==='/api/crm/distribution')return distribution(url,init)
  if(url.pathname==='/api/crm/tasks'||url.pathname.startsWith('/api/crm/tasks/'))return demoTasks(url,init)
  if(url.pathname.startsWith('/api/crm/media/'))return storage.fetcher(url,init)
  const match=url.pathname.match(/^\/api\/crm\/leads(?:\/([^/]+)(\/notes)?)?$/)
  if(!match)return fail('Действие недоступно в демо.',404)
  const body=init.body?JSON.parse(String(init.body)):{},id=match[1],l=leads.find(x=>x.id===id)
  if((m==='POST'||m==='PATCH')&&body.details!==undefined){
   const details=parseDetails(body.details)
   if(typeof details==='string')return fail(details)
   body.details=details
  }
  if(!id&&m==='GET'){
   const tag=tagKey(p.get('tag')||'')
   const q=(p.get('q')||'').toLowerCase(),status=p.get('status'),source=p.get('source'),owner=p.get('owner'),task=p.get('task'),offset=Number(p.get('offset')||0)
   const rows=leads.filter(x=>(!tag||x.details?.tags.some(t=>tagKey(t)===tag))&&(!p.get('pipeline')||(x.pipelineId??'default')===p.get('pipeline'))&&(!p.get('stage')||x.stage===p.get('stage'))&&(status==='closed'?crmClosed(x.stage):status==='all'||!crmClosed(x.stage))&&(!source||x.source===source)&&(!owner||(owner==='unassigned'?x.ownerId===null:x.ownerId===Number(owner)))&&(!q||[x.name,x.phone,x.subject,...searchableDetails(x.details)].join(' ').toLowerCase().includes(q))&&(!task||!!x.dueDate&&(task==='today'?x.dueDate===day():task==='overdue'?x.dueDate<day():x.dueDate>day()))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
   const counts:Partial<Record<CrmStage,number>>={};rows.forEach(x=>counts[x.stage]=(counts[x.stage]||0)+1)
   return result({ok:true,leads:rows.slice(offset,offset+100),owners,counts,total:rows.length,hasMore:rows.length>offset+100})
  }
  if(!id&&m==='POST'){
   if(!String(body.name||'').trim())return fail('Укажите имя.')
   const existing=leads.find(x=>x.id===body.id);if(existing)return result({ok:true,lead:existing})
   if(!canPlace(pipeline.current(),body.pipelineId??'default','new'))return fail('Воронка недоступна.')
   const created:CrmLead={...body,stage:'new',ownerName:owners.find(x=>x.id===body.ownerId)?.name||'',revision:1,createdAt:stamp(),updatedAt:stamp()}
   leads.unshift(created);event(created,'created');return result({ok:true,lead:created})
  }
  if(!l)return fail('Обращение не найдено.',404)
  if(match[2]&&m==='POST'){
   if(!String(body.body||'').trim())return fail('Введите заметку.')
   if(!(events[l.id]||[]).some(e=>e.id===body.id)){event(l,'note',body.body);events[l.id][0].id=body.id}
   return result({ok:true})
  }
  if(m==='PATCH'){
   if(body.revision!==l.revision)return fail('Обращение изменено. Обновите карточку.',409)
   const old={...l},next={...l,...body}
   if(!canPlace(pipeline.current(),next.pipelineId??'default',next.stage,l))return fail('Этап недоступен.')
   if(!String(next.name||'').trim())return fail('Укажите имя.')
   if(next.stage==='lost'&&!String(next.lossReason||'').trim())return fail('Укажите причину закрытия.')
   Object.assign(l,next,{revision:l.revision+1,ownerName:owners.find(x=>x.id===next.ownerId)?.name||'',updatedAt:stamp(),...(crmClosed(next.stage)?{nextAction:'',dueDate:''}:{}),...(next.stage!=='lost'?{lossReason:''}:{})});event(l,'changed','',old);return result({ok:true,lead:l})
  }
  if(m==='GET'){const offset=Number(p.get('offset')||0),list=events[l.id]||[];return result({ok:true,lead:l,events:list.slice(offset,offset+50),hasMore:list.length>offset+50})}
  return fail('Действие недоступно.',405)
 }
 const resolveMedia=(m:DemoMessage):DemoMessage=>{if(!m.attachment)return m;const f=storage.get(m.attachment.id);return f?.state==='deleted'?{...m,attachment:{...m.attachment,state:'deleted'},attachmentUrl:undefined}:m}
 return {fetcher,storage,conversations:()=>conversations.map(c=>({...c,lead:{...leads.find(l=>l.id===c.leadId)!},messages:c.messages.map(resolveMedia)})),messages:(id:string)=>(conversations.find(c=>c.leadId===id)?.messages||[]).map(resolveMedia),markRead:(id:string)=>{const c=conversations.find(x=>x.leadId===id);if(c)c.unread=0},dispose:()=>{for(const u of urls)URL.revokeObjectURL(u);urls.length=0},send:(id:string,body:string,file?:File|null)=>{const c=conversations.find(x=>x.leadId===id);if(!c||(!body.trim()&&!file))return false;const kind=file?crmMediaKind(file.type):null;let attachment:CrmMediaFile|undefined,attachmentUrl:string|undefined;if(file&&kind){attachment={id:crypto.randomUUID(),name:file.name,mime:file.type,kind,bytes:file.size,state:'ready',createdAt:stamp()};if(!storage.add({...attachment,contactName:leads.find(l=>l.id===id)?.name||'Клиент',conversationId:id,references:1,protected:false}))return false;attachmentUrl=URL.createObjectURL(file);urls.push(attachmentUrl)}c.messages.push({id:crypto.randomUUID(),direction:'out',body:body.trim().slice(0,3000),createdAt:stamp(),attachment,attachmentUrl});return true}}
}
export type CrmDemo=ReturnType<typeof createCrmDemo>

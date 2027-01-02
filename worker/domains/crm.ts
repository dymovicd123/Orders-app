import {customerActivity} from './crm-customer-activity.ts'
import {bulkDeals} from './crm-bulk.ts'
import {handleChannels} from './crm-channels.ts'
import {handleAutomation} from './crm-automation.ts'
import {emptyDetails,parseDetails,searchableDetails,tagKey} from '../../shared/crm-details.ts'
import type {DistributionLead,DistributionOwner,DistributionList} from '../../shared/crm-distribution.ts'
import {handleCrmAnalytics} from './crm-analytics.ts'
import {checkCrmWrite,handleCrmPermissions,handleCrmNotifications} from './crm-management.ts'
import {canPlace} from '../../shared/crm-pipeline.ts'
import {handleCrmPipeline,readPipeline} from './crm-pipeline.ts'
import {handleCrmTasksRoute} from './crm-tasks.ts'
import {handleCrmMediaRoute} from './crm-media.ts'
import {handleCrmInboxRoute} from './crm-inbox.ts'
import {readCrmLeadCustomer} from './crm-customer-history.ts'
import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm,crmContactPhone,crmSources,crmClosed,type CrmStage,type CrmSource,type CrmLead,type CrmEvent,type CrmOwner} from '../../shared/crm.ts'

const leadProjection=`l.id,l.name,l.phone,l.details_json AS detailsJson,l.source,COALESCE(l.custom_stage,l.stage) AS stage,l.pipeline_id AS pipelineId,l.owner_user_id AS ownerId,
 COALESCE(NULLIF(u.display_name,''),u.login,'') AS ownerName,l.subject,l.next_action AS nextAction,
 l.due_date AS dueDate,l.loss_reason AS lossReason,l.revision,l.created_at AS createdAt,l.updated_at AS updatedAt`
const leadFrom=' FROM crm_leads l LEFT JOIN app_users u ON u.id=l.owner_user_id '
const ownerSql=`SELECT u.id,COALESCE(NULLIF(u.display_name,''),u.login) AS name FROM app_users u
 JOIN managers m ON m.id=u.manager_id WHERE u.is_active=1 AND u.role='manager' AND m.is_active=1 AND m.role='Менеджер'`
const response=(message:string,status:number)=>json({ok:false,message},{status})
const error=(message:string)=>{throw Object.assign(new Error(message),{status:400})}
const field=(v:unknown,max:number,label:string)=>{if(typeof v!=='string'||v.trim().length>max)error('Проверьте поле «'+label+'».');return (v as string).trim()}
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
const pageOffset=(v:string|null)=>{const n=Number(v||0);if(!Number.isSafeInteger(n)||n<0||n>100000)error('Неверная страница.');return n}
const businessDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const asDate=(v:unknown)=>{const s=field(v,10,'Дата контакта');if(s&&(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s))error('Неверная дата контакта.');return s}
const scope=(user:AuthUser)=>user.role==='admin'?{sql:'1=1',args:[] as number[]}:{sql:'l.owner_user_id=?',args:[user.id]}
type LeadRow=CrmLead&{detailsJson:string}
function decodeLead({detailsJson,...lead}:LeadRow):CrmLead{
 const {tags,fields}=JSON.parse(detailsJson)
 return {...lead,details:{tags,fields}}
}
async function getLead(db:D1Database,user:AuthUser,id:string){const s=scope(user);const row=await db.prepare('SELECT '+leadProjection+leadFrom+'WHERE l.id=? AND '+s.sql).bind(id,...s.args).first<LeadRow>();return row?decodeLead(row):null}
async function owner(db:D1Database,user:AuthUser,v:unknown){
 if(user.role!=='admin')return user.id
 if(v===null||v===undefined)return null
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)error('Выберите ответственного.')
 const found=await db.prepare(ownerSql+' AND u.id=?').bind(v).first<CrmOwner>()
 if(!found)error('Ответственный не является активным менеджером.')
 return v as number
}
async function fields(db:D1Database,input:Record<string,unknown>,previous?:CrmLead){
 const name=field(input.name,160,'Имя'),phone=field(input.phone??'',80,'Контакт'),subject=field(input.subject??'',250,'Запрос'),nextAction=field(input.nextAction??'',250,'Следующее действие'),dueDate=asDate(input.dueDate??''),lossReason=field(input.lossReason??'',250,'Причина закрытия')
 if(!name)error('Укажите имя или название обращения.')
 const stage=input.stage??'new',source=input.source??'manual'
 const cfg=await readPipeline(db),pipelineId=input.pipelineId??'default'
 if(typeof pipelineId!=='string'||!canPlace(cfg,pipelineId,stage as CrmStage,previous))error('Этап или воронка недоступны. Обновите страницу.')
 if(!crmSources.some(s=>s[0]===source))error('Неизвестный источник.')
 const custom=String(stage).startsWith('s_')?String(stage):null
 if(stage==='lost'&&!lossReason)error('Укажите причину закрытия.')
 const details=parseDetails(input.details===undefined?emptyDetails():input.details)
 if(typeof details==='string')return error(details)
 const detailsJson=JSON.stringify({...details,tagKeys:details.tags.map(tagKey)})
 const searchText=[name,phone,subject,...searchableDetails(details)].join(' ').toLowerCase()
 return{searchText,detailsJson,pipelineId,custom,base:custom?'working':stage,configRevision:cfg.revision,name,phone,subject,nextAction,dueDate,lossReason:stage==='lost'?lossReason:'',stage:stage as CrmStage,source:source as CrmSource}
}
export async function handleCrmRoute(db:D1Database,request:Request,user:AuthUser|null,bucket?:R2Bucket):Promise<Response|null>{
 const url=new URL(request.url)
 if(!url.pathname.startsWith('/api/crm/'))return null
 if(!user)return response('Войдите в систему.',401)
 if(!canUseCrm(user))return response('CRM доступна администраторам и менеджерам по продажам.',403)
 if(url.pathname==='/api/crm/channels')return handleChannels(db,request,user)
 if(url.pathname==='/api/crm/automation')return handleAutomation(db,request,user)
 if(url.pathname==='/api/crm/analytics')return handleCrmAnalytics(db,request,user)
 if(url.pathname==='/api/crm/permissions'||url.pathname==='/api/crm/permissions/me')return handleCrmPermissions(db,request,user)
 if(url.pathname==='/api/crm/notifications'||url.pathname==='/api/crm/notifications/read')return handleCrmNotifications(db,request,user)
 const denied=await checkCrmWrite(db,user,url.pathname,request.method);if(denied)return denied
 if(url.pathname==='/api/crm/pipeline')return handleCrmPipeline(db,request,user)
 if(url.pathname==='/api/crm/tasks'||url.pathname.startsWith('/api/crm/tasks/'))return handleCrmTasksRoute(db,request,user)
 if(url.pathname.startsWith('/api/crm/media'))return handleCrmMediaRoute(db,bucket,request,user)
 if(url.pathname.startsWith('/api/crm/inbox'))return handleCrmInboxRoute(db,request,user)
 try{
 const method=request.method,path=url.pathname,s=scope(user)
 const profile=path.match(/^\/api\/crm\/customers\/(\d+)$/)
 if(profile)return await customerActivity(db,user,request,Number(profile[1]),pageOffset(url.searchParams.get('offset')))
 if(path==='/api/crm/bulk'&&method==='PATCH')return await bulkDeals(db,user,request,ownerSql)
 if(path==='/api/crm/contact-matches'&&method==='POST'){
  const b=await request.json() as {phone?:unknown}
  const phone=crmContactPhone(b?.phone)
  if(!phone)return response('Проверьте номер.',400)
  const normalized="replace(replace(replace(replace(replace(replace(trim(l.phone),'+',''),' ',''),'-',''),'(',''),')',''),'.','')"
  const rows=await db.prepare(`SELECT l.id,l.name,l.subject,l.pipeline_id AS pipelineId,COALESCE(l.custom_stage,l.stage) AS stage
    FROM crm_leads l WHERE ${s.sql} AND l.stage NOT IN ('won','lost') AND ${normalized}=?
    ORDER BY l.updated_at DESC,l.id LIMIT 5`).bind(...s.args,phone).all()
  return json({ok:true,matches:rows.results||[]},{headers:{'Cache-Control':'no-store'}})
 }
 if(path==='/api/crm/distribution'&&method==='GET'){
  if(user.role!=='admin')return response('Распределение доступно администратору.',403)
  const p=url.searchParams,filter=p.get('filter')||'waiting',q=(p.get('q')||'').trim().slice(0,160).toLowerCase(),offset=pageOffset(p.get('offset')),ownerId=p.get('owner')||''
  if(!['waiting','unassigned','inactive','assigned','all'].includes(filter))error('Неверный фильтр.')
  const active="l.stage NOT IN ('won','lost')",available='EXISTS('+ownerSql+' AND u.id=l.owner_user_id)',unassigned='l.owner_user_id IS NULL',inactive='(l.owner_user_id IS NOT NULL AND NOT '+available+')'
  const clauses=[active],args:(string|number)[]=[]
  if(filter==='waiting')clauses.push('('+unassigned+' OR '+inactive+')')
  else if(filter==='unassigned')clauses.push(unassigned)
  else if(filter==='inactive')clauses.push(inactive)
  else if(filter==='assigned')clauses.push(available)
  if(ownerId){const n=Number(ownerId);if(!Number.isSafeInteger(n)||n<=0)error('Неверный ответственный.');clauses.push('l.owner_user_id=?');args.push(n)}
  if(q){clauses.push('instr(l.search_text,?)>0');args.push(q)}
  const where=' WHERE '+clauses.join(' AND ')
  const [rows,owners,counts,total]=await Promise.all([
   db.prepare('SELECT '+leadProjection+',CASE WHEN '+available+' THEN 1 ELSE 0 END AS ownerAvailable'+leadFrom+where+' ORDER BY l.created_at,l.id LIMIT 51 OFFSET ?').bind(...args,offset).all<Omit<DistributionLead,'ownerAvailable'>&{ownerAvailable:number;detailsJson:string}>(),
   db.prepare("SELECT staff.id,staff.name,COUNT(l.id) AS active FROM ("+ownerSql+") staff LEFT JOIN crm_leads l ON l.owner_user_id=staff.id AND "+active+" GROUP BY staff.id,staff.name ORDER BY COUNT(l.id),staff.name,staff.id").all<DistributionOwner>(),
   db.prepare('SELECT COALESCE(SUM(CASE WHEN '+unassigned+' THEN 1 ELSE 0 END),0) AS unassigned,COALESCE(SUM(CASE WHEN '+inactive+' THEN 1 ELSE 0 END),0) AS inactive,COALESCE(SUM(CASE WHEN '+available+' THEN 1 ELSE 0 END),0) AS assigned FROM crm_leads l WHERE '+active).first<DistributionList['counts']>(),
   db.prepare('SELECT COUNT(*) AS n FROM crm_leads l'+where).bind(...args).first<{n:number}>()
  ])
  const list=rows.results||[]
  return json({ok:true,leads:list.slice(0,50).map(l=>({...decodeLead(l),ownerAvailable:Boolean(l.ownerAvailable)})),owners:owners.results||[],counts,total:total?.n||0,hasMore:list.length>50})
 }
 if(path==='/api/crm/distribution'&&method==='PATCH'){
  if(user.role!=='admin')return response('Распределение доступно администратору.',403)
  const b=await request.json() as Record<string,unknown>
  if(!b||!isId(b.id)||typeof b.revision!=='number'||!Number.isSafeInteger(b.revision)||b.revision<1||!('ownerId' in b))error('Проверьте сделку и ответственного.')
  const assigned=await owner(db,user,b.ownerId)
  const lead=await getLead(db,user,b.id as string)
  if(!lead||crmClosed(lead.stage)||lead.revision!==b.revision)return response('Сделка изменена или закрыта. Обновите очередь.',409)
  if(lead.ownerId===assigned)return json({ok:true,lead})
  const result=await db.prepare("UPDATE crm_leads AS l SET owner_user_id=?,revision=revision+1,updated_at=?,actor_id=?,actor_name=? WHERE l.id=? AND l.revision=? AND l.stage NOT IN ('won','lost') AND (? IS NULL OR EXISTS("+ownerSql+" AND u.id=?)) RETURNING revision").bind(assigned,new Date().toISOString(),user.id,user.displayName||user.login,b.id,b.revision,assigned,assigned).first<{revision:number}>()
  if(!result)return response('Сделка или доступность менеджера изменились. Обновите очередь.',409)
  return json({ok:true,lead:await getLead(db,user,b.id as string)})
 }
 if(path==='/api/crm/leads'&&method==='GET'){
  const q=(url.searchParams.get('q')||'').trim().slice(0,160),status=url.searchParams.get('status')||'active',source=url.searchParams.get('source')||'',task=url.searchParams.get('task')||'',offset=pageOffset(url.searchParams.get('offset')),ownerFilter=url.searchParams.get('owner')||''
  const clauses=[s.sql],args:(string|number)[]=[...s.args]
  const pipeline=url.searchParams.get('pipeline'),stage=url.searchParams.get('stage')
  const tag=tagKey(url.searchParams.get('tag')||'')
  if(tag){clauses.push("EXISTS (SELECT 1 FROM json_each(l.details_json,'$.tagKeys') WHERE value=?)");args.push(tag)}
  if(pipeline){clauses.push('l.pipeline_id=?');args.push(pipeline)}
  if(stage){clauses.push('COALESCE(l.custom_stage,l.stage)=?');args.push(stage)}
  clauses.push(status==='archived'?'l.archived=1':'l.archived=0')
  if(status==='active')clauses.push("l.stage NOT IN ('won','lost')")
  else if(status==='closed')clauses.push("l.stage IN ('won','lost')")
  else if(status!=='all'&&status!=='archived')error('Неверный статус.')
  if(source){if(!crmSources.some(x=>x[0]===source))error('Неверный источник.');clauses.push('l.source=?');args.push(source)}
  if(ownerFilter){if(user.role!=='admin')return response('Недостаточно прав.',403);if(ownerFilter==='unassigned')clauses.push('l.owner_user_id IS NULL');else{const n=Number(ownerFilter);if(!Number.isSafeInteger(n)||n<=0)error('Неверный ответственный.');clauses.push('l.owner_user_id=?');args.push(n)}}
  if(task){if(!['today','overdue','upcoming'].includes(task))error('Неверный срок.');clauses.push("l.stage NOT IN ('won','lost') AND l.due_date<>'' AND l.due_date "+(task==='today'?'=':task==='overdue'?'<':'>')+' ?');args.push(businessDate())}
  if(q){clauses.push('instr(l.search_text,?)>0');args.push(q.toLowerCase())}
  const where='WHERE '+clauses.join(' AND '),limit=100
  const [rows,counts,owners]=await Promise.all([
   db.prepare('SELECT '+leadProjection+leadFrom+where+' ORDER BY l.updated_at DESC,l.id LIMIT ? OFFSET ?').bind(...args,limit+1,offset).all<LeadRow>(),
   db.prepare('SELECT COALESCE(l.custom_stage,l.stage) AS stage,COUNT(*) AS n FROM crm_leads l '+where+' GROUP BY COALESCE(l.custom_stage,l.stage)').bind(...args).all<{stage:CrmStage;n:number}>(),
   user.role==='admin'?db.prepare(ownerSql+' ORDER BY name,u.id').all<CrmOwner>():Promise.resolve({results:[{id:user.id,name:user.displayName||user.login}]})
  ])
  const result=rows.results||[],byStage=Object.fromEntries((counts.results||[]).map(x=>[x.stage,x.n]))
  return json({ok:true,leads:result.slice(0,limit).map(decodeLead),owners:owners.results||[],counts:byStage,total:(counts.results||[]).reduce((n,x)=>n+x.n,0),hasMore:result.length>limit})
 }
 if(path==='/api/crm/leads'&&method==='POST'){
  const input=await request.json() as Record<string,unknown>;if(!isId(input.id))error('Неверный идентификатор обращения.')
  const f=await fields(db,{...input,stage:'new'}),assigned=await owner(db,user,input.ownerId),now=new Date().toISOString()
  await db.prepare(`INSERT INTO crm_leads(id,name,phone,source,stage,owner_user_id,search_text,subject,next_action,due_date,loss_reason,created_at,updated_at,actor_id,actor_name,pipeline_id,details_json,auto_route)
   SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM crm_pipeline_settings WHERE id=1 AND revision=? ON CONFLICT(id) DO NOTHING`).bind(input.id,f.name,f.phone,f.source,f.stage,assigned,f.searchText,f.subject,f.nextAction,f.dueDate,'',now,now,user.id,user.displayName||user.login,f.pipelineId,f.detailsJson,assigned===null&&input.autoRoute===true?1:0,f.configRevision).run()
  const lead=await getLead(db,user,input.id as string);return lead?json({ok:true,lead}):response('Настройки изменились или обращение недоступно. Обновите страницу.',409)
 }
 const match=path.match(/^\/api\/crm\/leads\/([^/]+)(\/notes|\/customer)?$/)
 if(!match||!isId(match[1]))return response('Обращение не найдено.',404)
 const id=match[1],lead=await getLead(db,user,id)
 if(!lead)return response('Обращение не найдено.',404)
 if(match[2]==='/customer'&&method==='GET')return await readCrmLeadCustomer(db,lead)
 if(match[2]==='/notes'&&method==='POST'){
  const input=await request.json() as Record<string,unknown>;if(!isId(input.id))error('Неверный идентификатор заметки.')
  const body=field(input.body,3000,'Заметка');if(!body)error('Введите заметку.')
  await db.prepare(`INSERT INTO crm_events(id,lead_id,kind,actor_id,actor_name,body,created_at)
   SELECT ?,l.id,'note',?,?,?,? FROM crm_leads l WHERE l.id=? AND `+s.sql+' ON CONFLICT(id) DO NOTHING').bind(input.id,user.id,user.displayName||user.login,body,new Date().toISOString(),id,...s.args).run()
  const saved=await db.prepare('SELECT id FROM crm_events WHERE id=? AND lead_id=? AND actor_id=?').bind(input.id,id,user.id).first()
  return saved?json({ok:true}):response('Заметка не сохранена.',409)
 }
 if(!match[2]&&method==='GET'){
  const offset=pageOffset(url.searchParams.get('offset')),limit=50
  const rows=await db.prepare(`SELECT e.id,e.kind,e.actor_name AS actorName,e.body,COALESCE(m.from_stage,e.from_stage) AS fromStage,COALESCE(m.to_stage,e.to_stage) AS toStage,m.from_pipeline AS fromPipeline,m.to_pipeline AS toPipeline,e.from_owner AS fromOwner,e.to_owner AS toOwner,e.created_at AS createdAt FROM crm_events e LEFT JOIN crm_position_events m ON m.event_id=e.id JOIN crm_leads l ON l.id=e.lead_id WHERE e.lead_id=? AND `+s.sql+' ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?').bind(id,...s.args,limit+1,offset).all<CrmEvent>()
  return json({ok:true,lead,events:(rows.results||[]).slice(0,limit),hasMore:(rows.results||[]).length>limit})
 }
 if(!match[2]&&method==='PATCH'){
  const input=await request.json() as Record<string,unknown>
  if(input.revision!==lead.revision)return response('Обращение уже изменено. Обновите карточку.',409)
  const f=await fields(db,{...lead,...input},lead),assigned=input.ownerId===undefined||input.ownerId===lead.ownerId?lead.ownerId:await owner(db,user,input.ownerId)
  if(user.role!=='admin'&&input.ownerId!==undefined&&input.ownerId!==user.id)return response('Назначение ответственного доступно администратору.',403)
  const result=await db.prepare(`UPDATE crm_leads AS l SET archived=CASE WHEN ? IN ('won','lost') THEN archived ELSE 0 END,name=?,phone=?,source=?,stage=?,custom_stage=?,pipeline_id=?,details_json=?,owner_user_id=?,search_text=?,subject=?,next_action=?,due_date=?,loss_reason=?,revision=revision+1,updated_at=?,actor_id=?,actor_name=? WHERE l.id=? AND l.revision=? AND (SELECT revision FROM crm_pipeline_settings WHERE id=1)=? AND `+s.sql+ ' RETURNING revision').bind(f.base,f.name,f.phone,f.source,f.base,f.custom,f.pipelineId,f.detailsJson,assigned,f.searchText,f.subject,crmClosed(f.stage)?'':f.nextAction,crmClosed(f.stage)?'':f.dueDate,f.lossReason,new Date().toISOString(),user.id,user.displayName||user.login,id,lead.revision,f.configRevision,...s.args).first<{revision:number}>()
  if(!result)return response('Обращение уже изменено. Обновите карточку.',409)
  return json({ok:true,lead:await getLead(db,user,id)})
 }
 return response('Действие не поддерживается.',405)
 }catch(e){if(e instanceof SyntaxError)return response('Неверные данные запроса.',400);if(e instanceof Error&&'status' in e&&e.status===400)return response(e.message,400);console.error('CRM request failed');return response('Не удалось выполнить запрос CRM.',503)}
}

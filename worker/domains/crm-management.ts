import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {crmTaskToday} from '../../shared/crm-tasks.ts'
import {CRM_ALL_PERMISSIONS,hasCrmPermission,validCrmMask,type CrmPermission,type CrmPermissionRow,type CrmNotification} from '../../shared/crm-management.ts'
const reply=(body:unknown,status=200)=>json(body,{status,headers:{'Cache-Control':'no-store'}})
const fail=(message:string,status=400)=>reply({ok:false,message},status)
const activeManagers="SELECT u.id,COALESCE(NULLIF(u.display_name,''),u.login,'') AS name FROM app_users u JOIN managers m ON m.id=u.manager_id WHERE u.is_active=1 AND u.role='manager' AND m.is_active=1 AND m.role='Менеджер'"
export async function readCrmMask(db:D1Database,user:AuthUser):Promise<number>{
 if(user.role==='admin')return CRM_ALL_PERMISSIONS
 const row=await db.prepare('SELECT mask FROM crm_manager_permissions WHERE user_id=?').bind(user.id).first<{mask:number}>()
 if(!row)return CRM_ALL_PERMISSIONS
 if(!validCrmMask(row.mask))throw Error('Invalid CRM permissions')
 return row.mask
}
export function crmWritePermission(path:string,method:string):CrmPermission|null{
 if(path==='/api/crm/bulk'&&method==='PATCH')return 'edit'
 if(path==='/api/crm/leads'&&method==='POST')return 'create'
 if(/^\/api\/crm\/leads\/[^/]+$/.test(path)&&method==='PATCH')return 'edit'
 if(/^\/api\/crm\/leads\/[^/]+\/notes$/.test(path)&&method==='POST')return 'notes'
 if((path==='/api/crm/tasks'&&method==='POST')||(/^\/api\/crm\/tasks\/[^/]+$/.test(path)&&method==='PATCH'))return 'tasks'
 if((path==='/api/crm/media/upload'&&method==='PUT')||(/^\/api\/crm\/inbox\/[^/]+\/(?:messages|retry)$/.test(path)&&method==='POST'))return 'send'
 return null
}
export async function checkCrmWrite(db:D1Database,user:AuthUser,path:string,method:string):Promise<Response|null>{
 const permission=crmWritePermission(path,method)
 if(!permission||user.role==='admin')return null
 try{return hasCrmPermission(await readCrmMask(db,user),permission)?null:fail('Это действие CRM ограничено администратором.',403)}
 catch{return fail('Не удалось проверить права CRM.',503)}
}
async function permissionList(db:D1Database){
 return (await db.prepare('SELECT staff.id,staff.name,COALESCE(p.mask,31) AS mask,COALESCE(p.revision,0) AS revision FROM ('+activeManagers+') staff LEFT JOIN crm_manager_permissions p ON p.user_id=staff.id ORDER BY staff.name,staff.id').all<CrmPermissionRow>()).results||[]
}
export async function handleCrmPermissions(db:D1Database,request:Request,user:AuthUser):Promise<Response>{
 if(!canUseCrm(user))return fail('Нет доступа к CRM.',403)
 const url=new URL(request.url),method=request.method
 try{
  if(url.pathname==='/api/crm/permissions/me'&&method==='GET')return reply({ok:true,mask:await readCrmMask(db,user)})
  if(user.role!=='admin')return fail('Настройки прав доступны администратору.',403)
  if(url.pathname!=='/api/crm/permissions')return fail('Не найдено.',404)
  if(method==='GET')return reply({ok:true,managers:await permissionList(db)})
  if(method!=='PATCH')return fail('Действие не поддерживается.',405)
  const b=await request.json() as Record<string,unknown>
  if(!b||typeof b.id!=='number'||!Number.isSafeInteger(b.id)||b.id<=0||typeof b.revision!=='number'||!Number.isSafeInteger(b.revision)||b.revision<0||!validCrmMask(b.mask))return fail('Проверьте сотрудника и права.')
  const current=await db.prepare('SELECT staff.id,staff.name,COALESCE(p.mask,31) AS mask,COALESCE(p.revision,0) AS revision FROM ('+activeManagers+') staff LEFT JOIN crm_manager_permissions p ON p.user_id=staff.id WHERE staff.id=?').bind(b.id).first<CrmPermissionRow>()
  if(!current)return fail('Активный менеджер не найден.',404)
  if(current.revision!==b.revision)return fail('Права уже изменены. Обновите список.',409)
  if(current.mask===b.mask)return reply({ok:true,manager:current})
  const actor=user.displayName||user.login,now=new Date().toISOString()
  const r=b.revision===0?
   await db.prepare('INSERT INTO crm_manager_permissions(user_id,mask,revision,actor_id,actor_name,updated_at) SELECT staff.id,?,1,?,?,? FROM ('+activeManagers+') staff WHERE staff.id=? ON CONFLICT(user_id) DO NOTHING RETURNING revision').bind(b.mask,user.id,actor,now,b.id).first<{revision:number}>():
   await db.prepare('UPDATE crm_manager_permissions SET mask=?,revision=revision+1,actor_id=?,actor_name=?,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM ('+activeManagers+') staff WHERE staff.id=?) RETURNING revision').bind(b.mask,user.id,actor,now,b.id,b.revision,b.id).first<{revision:number}>()
  if(!r)return fail('Права или доступность менеджера изменились. Обновите список.',409)
  return reply({ok:true,manager:{...current,mask:b.mask,revision:current.revision+1}})
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM permissions request failed');return fail('Не удалось загрузить или сохранить права.',503)}
}
type SqlRow=Omit<CrmNotification,'read'>&{read:number;unreadTotal?:number}
function notificationQuery(user:AuthUser){
 const admin=user.role==='admin',today=crmTaskToday(),since=new Date(Date.now()-14*86400000).toISOString()
 const leadScope=admin?'1=1':'l.owner_user_id=?',threadScope=admin?'1=1':'l.owner_user_id=?',scopeArgs=admin?[]:[user.id]
 const active="l.stage NOT IN ('won','lost')"
 // Alerts are current work items, not an append-only copy of messages. Revision/seq changes create a new read key.
 const parts=[
  "SELECT 'task:'||t.id||':'||t.revision||':'||(CASE WHEN t.due_date<? THEN 'overdue' ELSE 'today' END) AS key,'task' AS kind,l.id AS leadId,NULL AS conversationId,t.title AS title,l.name||' · срок '||t.due_date AS detail,t.updated_at AS at,CASE WHEN t.due_date<? THEN 1 ELSE 2 END AS priority FROM crm_tasks t JOIN crm_leads l ON l.id=t.lead_id WHERE t.state='open' AND t.due_date<=? AND "+leadScope,
  "SELECT 'contact:'||l.id||':'||l.revision||':'||(CASE WHEN l.due_date<? THEN 'overdue' ELSE 'today' END),'contact',l.id,NULL,CASE WHEN l.next_action='' THEN 'Связаться с клиентом' ELSE l.next_action END,l.name||' · срок '||l.due_date,l.updated_at,CASE WHEN l.due_date<? THEN 1 ELSE 2 END FROM crm_leads l WHERE "+active+" AND l.due_date<>'' AND l.due_date<=? AND "+leadScope,
  "SELECT 'message:'||c.id||':'||MAX(m.seq),'message',c.lead_id,c.id,'Непрочитанная переписка',p.name,c.last_at,2 FROM crm_conversations c JOIN crm_contacts p ON p.id=c.contact_id LEFT JOIN crm_leads l ON l.id=c.lead_id LEFT JOIN crm_conversation_reads r ON r.conversation_id=c.id AND r.user_id=? JOIN crm_messages m ON m.conversation_id=c.id AND m.direction='in' AND m.merged_into_id IS NULL AND m.seq>COALESCE(r.last_read_seq,0) WHERE "+threadScope+" GROUP BY c.id",
  "SELECT 'delivery:'||c.id||':'||MAX(m.seq),'delivery',c.lead_id,c.id,'Ошибка или неизвестный статус доставки',p.name,c.last_at,1 FROM crm_conversations c JOIN crm_contacts p ON p.id=c.contact_id LEFT JOIN crm_leads l ON l.id=c.lead_id JOIN crm_messages m ON m.conversation_id=c.id AND m.direction='out' AND m.merged_into_id IS NULL AND m.status IN ('failed','uncertain') WHERE "+threadScope+" GROUP BY c.id"
 ]
 const args:(string|number)[]=[today,today,today,...scopeArgs,today,today,today,...scopeArgs,user.id,...scopeArgs,...scopeArgs]
 if(admin)parts.push("SELECT 'distribution:'||l.id||':'||COALESCE(l.owner_user_id,0)||':'||l.revision,'distribution',l.id,NULL,'Нужен ответственный',l.name,l.updated_at,2 FROM crm_leads l WHERE "+active+" AND (l.owner_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM ("+activeManagers+") staff WHERE staff.id=l.owner_user_id))")
 else{
  parts.push("SELECT 'assignment:'||e.id,'assignment',l.id,NULL,'Вам назначено обращение',l.name,e.created_at,2 FROM crm_leads l JOIN crm_events e ON e.lead_id=l.id WHERE "+active+" AND l.owner_user_id=? AND e.to_owner=? AND e.actor_id<>? AND e.created_at>=? AND (e.kind='created' OR (e.kind='changed' AND e.from_owner IS NOT e.to_owner)) AND e.id=(SELECT x.id FROM crm_events x WHERE x.lead_id=l.id AND x.to_owner IS NOT NULL AND (x.kind='created' OR (x.kind='changed' AND x.from_owner IS NOT x.to_owner)) ORDER BY x.created_at DESC,x.id DESC LIMIT 1)")
  args.push(user.id,user.id,user.id,since)
 }
 // Waiting starts with the first unanswered inbound, even if it was read.
 const threshold=admin?'$.adminMinutes':'$.managerMinutes'
 parts.push(`SELECT 'waiting:'||c.id||':'||first.seq,'waiting',l.id,c.id,'Клиент ждёт ответа',
  l.name||' · '||CAST((unixepoch('now')-unixepoch(first.occurred_at))/60 AS INTEGER)||' мин',first.occurred_at,1
  FROM crm_enabled_rules r JOIN crm_leads l ON l.pipeline_id=r.pipeline_id
  JOIN crm_conversations c ON c.lead_id=l.id
  LEFT JOIN crm_messages last_sent ON last_sent.seq=(
    SELECT o.seq FROM crm_messages o WHERE o.conversation_id=c.id AND o.direction='out'
     AND o.merged_into_id IS NULL AND o.status IN ('sent','delivered','read')
    ORDER BY o.occurred_at DESC,o.seq DESC LIMIT 1)
  JOIN crm_messages first ON first.seq=(
    SELECT i.seq FROM crm_messages i WHERE i.conversation_id=c.id AND i.direction='in' AND i.merged_into_id IS NULL
    AND (i.occurred_at,i.seq)>(COALESCE(last_sent.occurred_at,''),COALESCE(last_sent.seq,0))
    ORDER BY i.occurred_at,i.seq LIMIT 1)
  WHERE ${active} AND ${leadScope} AND json_extract(r.settings,'${threshold}')>0
   AND unixepoch(first.occurred_at)+60*json_extract(r.settings,'${threshold}')<=unixepoch('now')`)
 args.push(...scopeArgs)
 // D1 accepts at most five terms in each compound SELECT.
 const waiting=parts.pop()
 const stalled=`SELECT 'stalled:'||k.entry||':'||t.hours,'stalled',l.id,NULL,
  'Превышен срок этапа «'||t.label||'»',l.name||' · на этапе '||
  CAST((unixepoch('now')-unixepoch(k.entered))/3600 AS INTEGER)||' ч из '||t.hours,
  strftime('%Y-%m-%dT%H:%M:%fZ',k.entered,'+'||t.hours||' hours'),1
  FROM crm_stage_limits t JOIN crm_leads l ON l.pipeline_id=t.pipeline_id AND COALESCE(l.custom_stage,l.stage)=t.stage
  JOIN crm_stage_clock k ON k.id=l.id WHERE ${active} AND ${leadScope}
  AND unixepoch(k.entered)+t.hours*3600<=unixepoch('now')`
 args.push(...scopeArgs)
 const cte='WITH base_alerts AS ('+parts.join(' UNION ALL ')+'), alerts AS (SELECT * FROM base_alerts UNION ALL '+waiting+' UNION ALL '+stalled+')'
 return {cte,args}
}
export async function handleCrmNotifications(db:D1Database,request:Request,user:AuthUser):Promise<Response>{
 if(!canUseCrm(user))return fail('Нет доступа к CRM.',403)
 const url=new URL(request.url),method=request.method
 try{
  const {cte,args}=notificationQuery(user)
  if(url.pathname==='/api/crm/notifications'&&method==='GET'){
   const offset=Number(url.searchParams.get('offset')||0)
   if(!Number.isSafeInteger(offset)||offset<0||offset>100000)return fail('Неверная страница.')
   const [rows,count]=await Promise.all([
    db.prepare(cte+" SELECT a.*,CASE WHEN r.notification_key IS NULL THEN 0 ELSE 1 END AS read FROM alerts a LEFT JOIN crm_notification_reads r ON r.user_id=? AND r.notification_key=a.key ORDER BY read,a.priority,a.at DESC,a.key LIMIT 51 OFFSET ?").bind(...args,user.id,offset).all<SqlRow>(),
    db.prepare(cte+' SELECT COUNT(*) AS n FROM alerts a WHERE NOT EXISTS(SELECT 1 FROM crm_notification_reads r WHERE r.user_id=? AND r.notification_key=a.key)').bind(...args,user.id).first<{n:number}>()
   ])
   const list=rows.results||[]
   return reply({ok:true,items:list.slice(0,50).map(r=>({...r,read:!!r.read})),unread:count?.n||0,hasMore:list.length>50})
  }
  if(url.pathname==='/api/crm/notifications/read'&&method==='POST'){
   const b=await request.json() as {keys?:unknown}
   if(!Array.isArray(b?.keys)||b.keys.length<1||b.keys.length>50||b.keys.some(k=>typeof k!=='string'||k.length<1||k.length>256))return fail('Выберите до 50 уведомлений.')
   const keys=[...new Set(b.keys)] as string[],placeholders=keys.map(()=>'?').join(',')
   await db.prepare(cte+' INSERT INTO crm_notification_reads(user_id,notification_key,read_at) SELECT ?,a.key,? FROM alerts a WHERE a.key IN ('+placeholders+') ON CONFLICT(user_id,notification_key) DO NOTHING').bind(...args,user.id,new Date().toISOString(),...keys).run()
   return reply({ok:true})
  }
  return fail('Действие не поддерживается.',405)
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM notifications request failed');return fail('Не удалось загрузить уведомления.',503)}
}

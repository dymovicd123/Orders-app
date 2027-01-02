import {crmWork} from './crm-work.ts'
import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {crmTaskToday,validCrmTaskDate,type CrmTask,type CrmTaskCounts,type CrmTaskEvent} from '../../shared/crm-tasks.ts'
const fail=(message:string,status=400)=>json({ok:false,message},{status})
const idOk=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
const titleOk=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=250
const from=' FROM crm_tasks t JOIN crm_leads l ON l.id=t.lead_id LEFT JOIN app_users u ON u.id=l.owner_user_id '
const projection="t.id,t.lead_id AS leadId,l.name AS leadName,l.owner_user_id AS ownerId,COALESCE(NULLIF(u.display_name,''),u.login,'') AS ownerName,t.title,t.due_date AS dueDate,t.state,t.revision,t.created_at AS createdAt,t.updated_at AS updatedAt,t.completed_at AS completedAt"
const scope=(u:AuthUser)=>u.role==='admin'?{sql:'1=1',args:[] as number[]}:{sql:'l.owner_user_id=?',args:[u.id]}
async function find(db:D1Database,u:AuthUser,id:string){const s=scope(u);return db.prepare('SELECT '+projection+from+'WHERE t.id=? AND '+s.sql).bind(id,...s.args).first<CrmTask>()}
export async function handleCrmTasksRoute(db:D1Database,request:Request,user:AuthUser|null):Promise<Response>{
 if(!user)return fail('Войдите в систему.',401)
 if(!canUseCrm(user))return fail('Нет доступа к задачам CRM.',403)
 const url=new URL(request.url),path=url.pathname,method=request.method,s=scope(user)
 try{
  if(path==='/api/crm/tasks'&&method==='GET'){
   if(url.searchParams.get('workspace')==='1')return await crmWork(db,user,url.searchParams)
   const p=url.searchParams,leadId=p.get('leadId'),state=p.get('state')||'open',offset=Number(p.get('offset')||0),today=crmTaskToday(),clauses=[s.sql],args:(string|number)[]=[...s.args]
   if(!['open','done','all','overdue','today','upcoming'].includes(state)||!Number.isSafeInteger(offset)||offset<0||offset>100000)return fail('Неверный фильтр.')
   if(leadId){if(!idOk(leadId))return fail('Неверная сделка.');clauses.push('l.id=?');args.push(leadId)}
   const where='WHERE '+clauses.join(' AND ')
   const filter=state==='all'?'':state==='done'?" AND t.state='done'":" AND t.state='open'"+(state==='overdue'?' AND t.due_date<?':state==='today'?' AND t.due_date=?':state==='upcoming'?' AND t.due_date>?':'')
   const dateArgs=['overdue','today','upcoming'].includes(state)?[today]:[]
   const [list,counts]=await Promise.all([
    db.prepare('SELECT '+projection+from+where+filter+" ORDER BY CASE WHEN t.state='open' THEN 0 ELSE 1 END,t.due_date,t.id LIMIT 51 OFFSET ?").bind(...args,...dateArgs,offset).all<CrmTask>(),
    db.prepare("SELECT COALESCE(SUM(CASE WHEN t.state='open' AND t.due_date<? THEN 1 ELSE 0 END),0) AS overdue,COALESCE(SUM(CASE WHEN t.state='open' AND t.due_date=? THEN 1 ELSE 0 END),0) AS today,COALESCE(SUM(CASE WHEN t.state='open' AND t.due_date>? THEN 1 ELSE 0 END),0) AS upcoming,COALESCE(SUM(CASE WHEN t.state='done' THEN 1 ELSE 0 END),0) AS done"+from+where).bind(today,today,today,...args).first<CrmTaskCounts>()
   ])
   const rows=list.results||[]
   return json({ok:true,tasks:rows.slice(0,50),counts,hasMore:rows.length>50,today})
  }
  if(path==='/api/crm/tasks'&&method==='POST'){
   const b=await request.json() as Record<string,unknown>
   if(!b||!idOk(b.id)||!idOk(b.leadId)||!titleOk(b.title)||!validCrmTaskDate(b.dueDate))return fail('Укажите сделку, задачу и корректный срок.')
   const now=new Date().toISOString(),title=b.title.trim(),actor=user.displayName||user.login
   await db.prepare("INSERT INTO crm_tasks(id,lead_id,title,due_date,created_at,updated_at,creator_id,actor_id,actor_name) SELECT ?,l.id,?,?,?,?,?,?,? FROM crm_leads l WHERE l.id=? AND l.stage NOT IN ('won','lost') AND "+s.sql+' ON CONFLICT(id) DO NOTHING').bind(b.id,title,b.dueDate,now,now,user.id,user.id,actor,b.leadId,...s.args).run()
   const saved=await find(db,user,b.id)
   const own=await db.prepare('SELECT creator_id AS creatorId FROM crm_tasks WHERE id=? AND lead_id=?').bind(b.id,b.leadId).first<{creatorId:number}>()
   if(!saved||saved.leadId!==b.leadId||own?.creatorId!==user.id||saved.title!==title||saved.dueDate!==b.dueDate)return fail('Задача не создана: сделка закрыта, недоступна или запрос конфликтует.',409)
   return json({ok:true,task:saved})
  }
  const match=path.match(/^\/api\/crm\/tasks\/([^/]+)$/)
  if(!match||!idOk(match[1]))return fail('Задача не найдена.',404)
  const id=match[1],task=await find(db,user,id)
  if(!task)return fail('Задача не найдена.',404)
  if(method==='GET'){
   const events=await db.prepare('SELECT e.revision,e.kind,e.actor_name AS actorName,e.title,e.due_date AS dueDate,e.state,e.created_at AS createdAt FROM crm_task_events e JOIN crm_tasks t ON t.id=e.task_id JOIN crm_leads l ON l.id=t.lead_id WHERE t.id=? AND '+s.sql+' ORDER BY e.revision DESC LIMIT 100').bind(id,...s.args).all<CrmTaskEvent>()
   return json({ok:true,task,events:events.results||[]})
  }
  if(method==='PATCH'){
   const b=await request.json() as Record<string,unknown>
   if(!b||b.revision!==task.revision)return fail('Задача уже изменена. Обновите список.',409)
   const title=b.title===undefined?task.title:b.title,dueDate=b.dueDate===undefined?task.dueDate:b.dueDate,state=b.state===undefined?task.state:b.state
   if(!titleOk(title)||!validCrmTaskDate(dueDate)||(state!=='open'&&state!=='done'))return fail('Проверьте данные задачи.')
   if(title.trim()===task.title&&dueDate===task.dueDate&&state===task.state)return json({ok:true,task})
   const now=new Date().toISOString()
   const change=await db.prepare('UPDATE crm_tasks AS t SET title=?,due_date=?,state=?,completed_at=?,revision=revision+1,updated_at=?,actor_id=?,actor_name=? WHERE t.id=? AND t.revision=? AND EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=t.lead_id AND '+s.sql+') RETURNING revision').bind(title.trim(),dueDate,state,state==='done'?task.completedAt||now:null,now,user.id,user.displayName||user.login,id,task.revision,...s.args).first<{revision:number}>()
   if(!change)return fail('Задача уже изменена или недоступна.',409)
   const saved=await find(db,user,id);return saved?json({ok:true,task:saved}):fail('Задача недоступна.',404)
  }
  return fail('Действие не поддерживается.',405)
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM tasks request failed');return fail('Не удалось выполнить запрос задач.',503)}
}

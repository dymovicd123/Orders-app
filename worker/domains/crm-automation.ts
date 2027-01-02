import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {readPipeline} from './crm-pipeline.ts'
import {defaultRules,type Automation,type Rules} from '../../shared/crm-automation.ts'
import {crmClosed,type CrmStage} from '../../shared/crm.ts'
import type {Pipeline} from '../../shared/crm-pipeline.ts'

const fail=(message:string,status=400)=>json({ok:false,message},{status})
const validNumber=(v:unknown,max:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=max
function parse(value:unknown,p:Pipeline,data:Automation):Rules|null{
 const v=value as Rules
 if(!v||!['manual','round','load'].includes(v.mode)||typeof v.schedule!=='boolean'
  ||!validNumber(v.managerMinutes,1440)||!validNumber(v.adminMinutes,1440)
  ||!Array.isArray(v.members)||!Array.isArray(v.accounts)||!Array.isArray(v.tasks)
  ||v.members.length>100||v.accounts.length>50||v.tasks.length>40)return null
 const {mode,members,accounts,schedule,managerMinutes,adminMinutes}=v
 if((mode!=='manual'&&!members.length)||new Set(members).size!==members.length||
  members.some(id=>!data.managers.some(m=>m.id===id)))return null
 if(new Set(accounts).size!==accounts.length||accounts.some(id=>!data.accounts.some(a=>a.id===id&&!a.otherPipeline)))return null
 const tasks:Rules['tasks']=[]
 for(const t of v.tasks){
  if(!t||typeof t.title!=='string'||!t.title.trim()||t.title.length>250||!validNumber(t.days,365)
   ||!p.stages.some(([id])=>id===t.stage)||crmClosed(t.stage)
   ||p.hidden.includes(t.stage)||tasks.some(x=>x.stage===t.stage))return null
  tasks.push({stage:t.stage as CrmStage,title:t.title.trim(),days:t.days})
 }
 // Retain advanced settings on writes from a cached client.
 const {replyStage,orderStage,limits:raw}={...data.rules,...v}
 const active=(stage:CrmStage)=>p.stages.some(([key])=>key===stage)&&!p.hidden.includes(stage)
 if(replyStage!==''&&(!active(replyStage)||replyStage==='new'||crmClosed(replyStage)))return null
 if(orderStage!==''&&(!active(orderStage)||orderStage==='new'||orderStage==='lost'))return null
 if(!Array.isArray(raw)||raw.length>40)return null
 const limits:Rules['limits']=[]
 for(const item of raw){
  if(!item||!active(item.stage)||crmClosed(item.stage)||!validNumber(item.hours,8760)||item.hours<1
    ||limits.some(x=>x.stage===item.stage))return null
  limits.push({stage:item.stage,hours:item.hours})
 }
 return {mode,members,schedule,accounts,managerMinutes,adminMinutes,replyStage,orderStage,limits,tasks}
}
export async function handleAutomation(db:D1Database,request:Request,user:AuthUser){
 if(user.role!=='admin')return fail('Настройки доступны администратору.',403)
 if(!['GET','PATCH'].includes(request.method))return fail('Действие не поддерживается.',405)
 try{
  const pipelineId=new URL(request.url).searchParams.get('pipeline')||'default'
  const cfg=await readPipeline(db),p=cfg.pipelines.find(row=>row.id===pipelineId&&!row.archived)
  if(!p)return fail('Воронка недоступна.',404)
  const [row,staff,channels]=await Promise.all([
   db.prepare('SELECT revision,settings FROM crm_rules WHERE pipeline_id=?').bind(pipelineId).first<{revision:number;settings:string}>(),
   db.prepare(`SELECT u.id,COALESCE(NULLIF(u.display_name,''),u.login) AS name FROM app_users u
    JOIN managers m ON m.id=u.manager_id LEFT JOIN crm_manager_permissions perm ON perm.user_id=u.id
    WHERE u.is_active=1 AND u.role='manager' AND m.is_active=1 AND m.role='Менеджер'
    AND (COALESCE(perm.mask,31) & 16)<>0 ORDER BY name,u.id`).all<Automation['managers'][number]>(),
   db.prepare(`SELECT a.id,(CASE a.channel WHEN 'whatsapp' THEN 'WhatsApp' WHEN 'instagram' THEN 'Instagram' WHEN 'telegram' THEN 'Telegram' ELSE 'Другой канал' END)||' · '||a.label AS name,
    (SELECT r.pipeline_id FROM crm_rules r,json_each(r.settings,'$.accounts') j WHERE j.value=a.id AND r.pipeline_id<>?) AS otherPipeline
    FROM crm_channel_status a WHERE a.mode<>'archived' ORDER BY name,a.id`).bind(pipelineId).all<Automation['accounts'][number]>()
  ])
  const data:Automation={pipelineId,revision:row?.revision??0,rules:{...defaultRules(),...row?JSON.parse(row.settings):{}},managers:staff.results,accounts:channels.results}
  const result=()=>json({ok:true,...data},{headers:{'Cache-Control':'no-store'}})
  if(request.method==='GET')return result()
  const b=await request.json() as Partial<Automation>
  const rules=parse(b?.rules,p,data)
  if(!rules)return fail('Проверьте выбранные этапы, сроки, каналы и менеджеров.')
  const settings=JSON.stringify(rules)
  if(validNumber(b.revision,Number.MAX_SAFE_INTEGER)&&settings===JSON.stringify(data.rules))return result()
  const conflict=()=>fail('Настройки воронки или канала изменились. Обновите правила.',409)
  if(b.revision!==data.revision)return conflict()
  const saved=await db.prepare(`INSERT INTO crm_rules(pipeline_id,revision,settings,actor_id,updated_at)
   SELECT ?,?,?,?,? WHERE (SELECT revision FROM crm_pipeline_settings WHERE id=1)=?
    AND COALESCE((SELECT revision FROM crm_rules WHERE pipeline_id=?),0)=?
    AND NOT EXISTS(SELECT 1 FROM crm_rules r,json_each(r.settings,'$.accounts') a
      JOIN json_each(?,'$.accounts') b ON a.value=b.value WHERE r.pipeline_id<>?)
    AND NOT EXISTS(SELECT 1 FROM crm_channel_status a JOIN json_each(?,'$.accounts') b ON b.value=a.id WHERE a.mode='archived')
   ON CONFLICT(pipeline_id) DO UPDATE SET revision=excluded.revision,settings=excluded.settings,
    actor_id=excluded.actor_id,updated_at=excluded.updated_at RETURNING revision`)
   .bind(pipelineId,data.revision+1,settings,user.id,new Date().toISOString(),cfg.revision,pipelineId,data.revision,settings,pipelineId,settings)
   .first<{revision:number}>()
  if(!saved)return conflict()
  data.revision=saved.revision
  data.rules=rules
  return result()
 }catch(e){
  if(e instanceof SyntaxError)return fail('Проверьте настройки.')
  console.error('CRM automation failed')
  return fail('Не удалось загрузить или сохранить правила.',503)
 }
}

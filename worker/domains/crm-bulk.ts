import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {crmClosed,type CrmStage} from '../../shared/crm.ts'
import {parseDetails,searchableDetails,tagKey} from '../../shared/crm-details.ts'
import {canPlace} from '../../shared/crm-pipeline.ts'
import {readPipeline} from './crm-pipeline.ts'

const fail=(message:string,status=400)=>json({ok:false,message},{status})
const stale=()=>fail('Список изменился. Обновите сделки и повторите выбор. Изменения не применены.',409)
type Row={id:string;revision:number;pipeline:string;stage:CrmStage;details:string;name:string;phone:string;subject:string;owner:number|null}
type Change={id:string;revision:number;details?:string;search?:string}

export async function bulkDeals(db:D1Database,user:AuthUser,request:Request,ownerSql:string){
 const b=await request.json() as Record<string,unknown>
 const action=b?.action
 if(!['owner','tags','stage','archive','restore'].includes(String(action))||typeof action!=='string')return fail('Выберите действие.')
 if(user.role!=='admin'&&action!=='tags'&&action!=='stage')return fail('Нужны права администратора.',403)
 if(!Array.isArray(b.items)||!b.items.length||b.items.length>100)return fail('Выберите от 1 до 100 сделок.')
 const ids=new Map<string,number>()
 for(const item of b.items){
  if(typeof item?.id!=='string'||item.id.length!==36||ids.has(item.id)||!Number.isSafeInteger(item.revision)||item.revision<1)return fail('Проверьте список сделок.')
  ids.set(item.id,item.revision)
 }
 const guard=user.role==='admin'?'1=1':'l.owner_user_id=?'
 const scope=user.role==='admin'?[]:[user.id]
 const archived=action==='restore'?1:0
 const {results:rows}=await db.prepare(`SELECT l.id,l.revision,l.pipeline_id AS pipeline,COALESCE(l.custom_stage,l.stage) AS stage,
 l.owner_user_id AS owner,l.details_json AS details,l.name,l.phone,l.subject FROM crm_leads l
 WHERE l.id IN (SELECT value FROM json_each(?)) AND l.archived=? AND ${guard}`).bind(JSON.stringify([...ids.keys()]),archived,...scope).all<Row>()
 if(rows.length!==ids.size||rows.some(r=>ids.get(r.id)!==r.revision||r.pipeline!==rows[0].pipeline))return stale()
 const changes:Change[]=[]
 const params:(string|number|null)[]=[],checks:(string|number)[]=[]
 let set='',check='1=1'
 const add=({id,revision}:Row,extra:Partial<Change>={})=>changes.push({id,revision,...extra})
 if(action==='tags'){
  const tags=parseDetails({tags:b.tags,fields:[]})
  if(typeof tags==='string'||!tags.tags.length)return fail(typeof tags==='string'?tags:'Введите теги.')
  for(const r of rows){
   const previous=JSON.parse(r.details)
   const d=parseDetails({tags:[...previous.tags,...tags.tags],fields:previous.fields})
   if(typeof d==='string')return fail(d)
   if(d.tags.length!==previous.tags.length)add(r,{details:JSON.stringify({...d,tagKeys:d.tags.map(tagKey)}),search:[r.name,r.phone,r.subject,...searchableDetails(d)].join(' ').toLowerCase()})
  }
  set="details_json=json_extract(v.payload,'$.details'),search_text=json_extract(v.payload,'$.search')"
 }else if(action==='stage'){
  const cfg=await readPipeline(db),stage=b.stage as CrmStage
  if(!canPlace(cfg,rows[0].pipeline,stage))return fail('Этап недоступен.')
  const reason=typeof b.lossReason==='string'?b.lossReason.trim():''
  if(stage==='lost'&&(!reason||reason.length>250))return fail('Укажите причину закрытия до 250 символов.')
  const custom=stage.startsWith('s_')
  set="stage=?,custom_stage=?,loss_reason=?"+(crmClosed(stage)?",next_action='',due_date=''":"")
  params.push(custom?'working':stage,custom?stage:null,stage==='lost'?reason:'')
  check='(SELECT revision FROM crm_pipeline_settings WHERE id=1)=?'
  checks.push(cfg.revision)
  for(const r of rows)if(r.stage!==stage)add(r)
 }else if(action==='owner'){
  if(typeof b.ownerId!=='number'||!Number.isSafeInteger(b.ownerId)||b.ownerId<1)return fail('Выберите менеджера.')
  set='owner_user_id=?'
  params.push(b.ownerId)
  check='EXISTS('+ownerSql+' AND u.id=?)'
  checks.push(b.ownerId)
  for(const r of rows)if(r.owner!==b.ownerId)add(r)
 }else{
  if(rows.some(r=>!crmClosed(r.stage)))return fail('В архив можно перенести только закрытые сделки.')
  set='archived=?'
  params.push(1-archived)
  for(const r of rows)add(r)
 }
 if(!changes.length)return json({ok:true,changed:0})
 // Freeze the eligible revisions before the first write, including trigger side effects.
 const pending=rows.map(r=>changes.find(item=>item.id===r.id)??{id:r.id,revision:r.revision,skip:true})
 const result=await db.prepare(`WITH valid AS MATERIALIZED (
   SELECT l.id AS deal,j.value AS payload FROM json_each(?) j JOIN crm_leads l ON l.id=json_extract(j.value,'$.id')
   WHERE l.revision=json_extract(j.value,'$.revision') AND l.archived=? AND ${guard} AND ${check}
 ) UPDATE crm_leads SET ${set},revision=revision+1,updated_at=?,actor_id=?,actor_name=?
 FROM valid v WHERE crm_leads.id=v.deal AND json_extract(v.payload,'$.skip') IS NULL AND (SELECT COUNT(*) FROM valid)=? RETURNING id`)
 .bind(JSON.stringify(pending),archived,...scope,...checks,...params,new Date().toISOString(),user.id,user.displayName||user.login,pending.length).all()
 return result.results.length===changes.length?json({ok:true,changed:changes.length}):stale()
}

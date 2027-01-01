import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {configUpdate,newPipeline,validatePipelines,type PipelineConfig} from '../../shared/crm-pipeline.ts'
const reply=(body:unknown,status=200)=>json(body,{status,headers:{'Cache-Control':'no-store'}})
const fail=(message:string,status=400)=>reply({ok:false,message},status)
export async function readPipeline(db:D1Database):Promise<PipelineConfig>{
 const row=await db.prepare('SELECT revision,stages_json AS stages FROM crm_pipeline_settings WHERE id=1').first<{revision:number;stages:string}>()
 if(!row)throw Error('Missing CRM pipeline settings')
 const saved=JSON.parse(row.stages)
 const pipelines=validatePipelines(Array.isArray(saved)?[{...newPipeline(),stages:saved}]:saved.pipelines)
 if(!pipelines)throw Error('Invalid CRM pipeline settings')
 return {revision:row.revision,pipelines}
}
// Keep the original GET shape available for cached clients.
const result=(config:PipelineConfig)=>reply({ok:true,config:{...config,stages:config.pipelines[0].stages}})
export async function handleCrmPipeline(db:D1Database,request:Request,user:AuthUser|null):Promise<Response>{
 if(!user)return fail('Войдите в систему.',401)
 if(!canUseCrm(user))return fail('Нет доступа к CRM.',403)
 try{
  if(request.method==='GET')return result(await readPipeline(db))
  if(request.method!=='PATCH')return fail('Действие не поддерживается.',405)
  if(user.role!=='admin')return fail('Настройки воронки доступны администратору.',403)
  const b=await request.json() as Record<string,unknown>
  if(typeof b?.revision!=='number'||!Number.isSafeInteger(b.revision)||b.revision<1)return fail('Проверьте настройки.')
  const current=await readPipeline(db)
  if(current.revision!==b.revision){
   // A response can be lost after commit. Accept an exact replay without another write.
   if(b.revision===current.revision-1&&Array.isArray(b.pipelines)&&configUpdate(current,b)?.revision===current.revision)return result(current)
   return fail('Воронки изменились с момента открытия.',409)
  }
  const next=configUpdate(current,b)
  if(!next)return fail('Проверьте названия, цвета и порядок этапов.')
  if(next.revision===current.revision)return result(current)
  const r=await db.prepare('UPDATE crm_pipeline_settings SET stages_json=?,revision=revision+1,updated_at=?,actor_id=?,actor_name=? WHERE id=1 AND revision=? RETURNING revision')
   .bind(JSON.stringify({pipelines:next.pipelines}),new Date().toISOString(),user.id,user.displayName||user.login,b.revision).first<{revision:number}>()
  if(r?.revision!==next.revision)return fail('Настройки уже изменены. Обновите их.',409)
  return result(next)
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM pipeline request failed');return fail('Не удалось загрузить или сохранить настройки воронки.',503)}
}

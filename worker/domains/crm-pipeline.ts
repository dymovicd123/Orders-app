import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {validatePipeline,type PipelineConfig} from '../../shared/crm-pipeline.ts'
const reply=(body:unknown,status=200)=>json(body,{status,headers:{'Cache-Control':'no-store'}})
const fail=(message:string,status=400)=>reply({ok:false,message},status)
async function read(db:D1Database):Promise<PipelineConfig>{
 const row=await db.prepare('SELECT revision,stages_json AS stages FROM crm_pipeline_settings WHERE id=1').first<{revision:number;stages:string}>()
 const stages=row?validatePipeline(JSON.parse(row.stages)):null
 if(!row||!stages)throw Error('Invalid CRM pipeline settings')
 return {revision:row.revision,stages}
}
export async function handleCrmPipeline(db:D1Database,request:Request,user:AuthUser|null):Promise<Response>{
 if(!user)return fail('Войдите в систему.',401)
 if(!canUseCrm(user))return fail('Нет доступа к CRM.',403)
 try{
  if(request.method==='GET')return reply({ok:true,config:await read(db)})
  if(request.method!=='PATCH')return fail('Действие не поддерживается.',405)
  if(user.role!=='admin')return fail('Настройки воронки доступны администратору.',403)
  const b=await request.json() as Record<string,unknown>,stages=validatePipeline(b?.stages)
  if(!stages||typeof b?.revision!=='number'||!Number.isSafeInteger(b.revision)||b.revision<1)return fail('Проверьте названия и порядок этапов.')
  const current=await read(db)
  if(current.revision!==b.revision)return fail('Настройки уже изменены. Обновите их перед сохранением.',409)
  if(JSON.stringify(current.stages)===JSON.stringify(stages))return reply({ok:true,config:current})
  const now=new Date().toISOString(),r=await db.prepare('UPDATE crm_pipeline_settings SET stages_json=?,revision=revision+1,updated_at=?,actor_id=?,actor_name=? WHERE id=1 AND revision=?').bind(JSON.stringify(stages),now,user.id,user.displayName||user.login,b.revision).run()
  if(r.meta.changes!==1)return fail('Настройки уже изменены. Обновите их.',409)
  return reply({ok:true,config:{revision:current.revision+1,stages}})
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM pipeline request failed');return fail('Не удалось загрузить или сохранить настройки воронки.',503)}
}

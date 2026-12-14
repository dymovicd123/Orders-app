import {defaultPipeline,validatePipeline} from '../../../shared/crm-pipeline'
export function createDemoPipeline(){
 let config=defaultPipeline()
 return (_url:URL,init:RequestInit={})=>{
  if((init.method||'GET')==='GET')return Response.json({ok:true,config})
  if(init.method!=='PATCH')return Response.json({ok:false,message:'Действие не поддерживается.'},{status:405})
  const b=JSON.parse(String(init.body||'{}')),stages=validatePipeline(b.stages)
  if(!stages)return Response.json({ok:false,message:'Проверьте названия и порядок этапов.'},{status:400})
  if(b.revision!==config.revision)return Response.json({ok:false,message:'Настройки уже изменены.'},{status:409})
  if(JSON.stringify(config.stages)!==JSON.stringify(stages))config={revision:config.revision+1,stages}
  return Response.json({ok:true,config})
 }
}

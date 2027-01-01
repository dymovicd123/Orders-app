import {defaultPipeline,configUpdate} from '../../../shared/crm-pipeline'
export function createDemoPipeline(){
 let config=defaultPipeline()
 function handle(_url:URL,init:RequestInit={}){
  if((init.method||'GET')==='GET')return Response.json({ok:true,config})
  if(init.method!=='PATCH')return Response.json({ok:false,message:'Действие не поддерживается.'},{status:405})
  const b=JSON.parse(String(init.body||'{}')),next=configUpdate(config,b)
  if(!next)return Response.json({ok:false,message:'Проверьте названия и порядок этапов.'},{status:400})
  if(b.revision!==config.revision)return Response.json({ok:false,message:'Настройки уже изменены.'},{status:409})
  config=next
  return Response.json({ok:true,config})
 }
 return Object.assign(handle,{current:()=>config})
}

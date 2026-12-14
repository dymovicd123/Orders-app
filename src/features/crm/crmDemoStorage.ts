import {CRM_D1_LIMIT_BYTES,type CrmMediaAdminFile,type CrmMediaStats} from '../../../shared/crm-media'
export function createDemoStorage(){
 const stamp=(days:number)=>new Date(Date.now()-days*86400000).toISOString()
 const fixtures:CrmMediaAdminFile[]=[
  {id:'demo-file-1',name:'Видео-пример 01.mp4',mime:'video/mp4',kind:'video',bytes:48000000,contactName:'Айгуль',conversationId:'demo-1',references:3,protected:false,state:'ready',createdAt:stamp(100)},
  {id:'demo-file-2',name:'Фото-пример 01.jpg',mime:'image/jpeg',kind:'image',bytes:2400000,contactName:'Аружан',conversationId:'demo-2',references:1,protected:false,state:'ready',createdAt:stamp(30)},
  {id:'demo-file-3',name:'Голосовое сообщение.ogg',mime:'audio/ogg',kind:'audio',bytes:600000,contactName:'Мадина',conversationId:'demo-4',references:1,protected:false,state:'ready',createdAt:stamp(15)},
  {id:'demo-file-4',name:'Каталог.pdf',mime:'application/pdf',kind:'document',bytes:9000000,contactName:'Алия',conversationId:'demo-5',references:2,protected:true,state:'ready',createdAt:stamp(2)}
 ]
 let budget=65000000,hard=true,retention=90
 const files=new Map(fixtures.map(f=>[f.id,f]))
 const listeners=new Set<()=>void>()
 const changed=()=>{for(const fn of listeners)fn()}
 const stats=():CrmMediaStats=>{const rows=[...files.values()].filter(f=>f.state!=='deleted'),byKind=(['image','video','audio','document'] as const).map(kind=>({kind,bytes:rows.filter(f=>f.kind===kind).reduce((s,f)=>s+f.bytes,0),count:rows.filter(f=>f.kind===kind).length}));return{ok:true,enabled:true,d1Bytes:125000000,d1Limit:CRM_D1_LIMIT_BYTES,usedBytes:rows.reduce((n,f)=>n+f.bytes,0),reservedBytes:0,budgetBytes:budget,hardLimit:hard,retentionDays:retention,byKind}}
 const result=(value:unknown,status=200)=>Response.json(value,{status})
 const fail=(message:string,status=400)=>result({ok:false,message},status)
 function add(file:CrmMediaAdminFile){if(hard&&stats().usedBytes+file.bytes>budget)return false;files.set(file.id,file);changed();return true}
 function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn)}}
 async function fetcher(url:URL,init:RequestInit){
  const path=url.pathname,m=init.method||'GET',p=url.searchParams
  if(path==='/api/crm/media/stats'&&m==='GET')return result(stats())
  if(path==='/api/crm/media/capability'&&m==='GET')return result({ok:true,enabled:true})
  if(path==='/api/crm/media/files'&&m==='GET'){
   const q=(p.get('q')||'').trim().toLowerCase(),kind=p.get('kind'),before=p.get('before'),after=p.get('after'),offset=Math.max(0,Number(p.get('offset'))||0)
   const rows=[...files.values()].filter(f=>f.state!=='deleted'&&(!kind||f.kind===kind)&&(!q||[f.name,f.contactName].join(' ').toLowerCase().includes(q))&&(!before||f.createdAt.slice(0,10)<=before)&&(!after||f.createdAt.slice(0,10)>=after)).sort((a,b)=>p.get('sort')==='date'?b.createdAt.localeCompare(a.createdAt):b.bytes-a.bytes)
   return result({ok:true,files:rows.slice(offset,offset+50),hasMore:rows.length>offset+50})
  }
  if(path==='/api/crm/media/policy'&&m==='PATCH'){
   const b=JSON.parse(String(init.body||'{}'))
   if(!Number.isSafeInteger(b.budgetBytes)||b.budgetBytes<1000000||b.budgetBytes>1000000000000||typeof b.hardLimit!=='boolean'||!Number.isInteger(b.retentionDays)||b.retentionDays<0||b.retentionDays>3650)return fail('Проверьте настройки хранения.')
   budget=b.budgetBytes;hard=b.hardLimit;retention=b.retentionDays;changed();return result({ok:true})
  }
  const id=path.match(/^\/api\/crm\/media\/files\/([^/]+)$/)?.[1]
  if(id&&m==='DELETE'){
   const f=files.get(id);if(!f)return fail('Файл не найден.',404);if(f.protected)return fail('Файл защищён.',409);if(f.state==='deleted')return result({ok:true,freedBytes:0})
   files.set(id,{...f,state:'deleted'});changed();return result({ok:true,freedBytes:f.bytes})
  }
  return fail('Действие недоступно в демо.',404)
 }
 return{fetcher,add,subscribe,get:(id:string)=>files.get(id),stats}
}

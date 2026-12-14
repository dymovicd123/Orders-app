import {crmClosed,type CrmLead,type CrmOwner} from '../../../shared/crm'
export function createDemoDistribution(leads:CrmLead[],owners:CrmOwner[],onAssigned:(lead:CrmLead,old:CrmLead)=>void){
 const result=(body:unknown,status=200)=>Response.json(body,{status})
 return (url:URL,init:RequestInit={})=>{
  if((init.method||'GET')==='PATCH'){
   const b=JSON.parse(String(init.body||'{}')),lead=leads.find(l=>l.id===b.id)
   if(!lead||crmClosed(lead.stage)||lead.revision!==b.revision)return result({ok:false,message:'Сделка изменена или закрыта.'},409)
   if(b.ownerId!==null&&!owners.some(o=>o.id===b.ownerId))return result({ok:false,message:'Выберите активного менеджера.'},400)
   if(lead.ownerId!==b.ownerId){const old={...lead};Object.assign(lead,{ownerId:b.ownerId,ownerName:owners.find(o=>o.id===b.ownerId)?.name||'',revision:lead.revision+1,updatedAt:new Date().toISOString()});onAssigned(lead,old)}
   return result({ok:true,lead})
  }
  const p=url.searchParams,filter=p.get('filter')||'waiting',q=(p.get('q')||'').toLowerCase(),owner=p.get('owner'),offset=Number(p.get('offset')||0)
  const active=leads.filter(l=>!crmClosed(l.stage)),available=(l:CrmLead)=>owners.some(o=>o.id===l.ownerId)
  const counts={unassigned:active.filter(l=>l.ownerId===null).length,inactive:active.filter(l=>l.ownerId!==null&&!available(l)).length,assigned:active.filter(available).length}
  const list=active.filter(l=>(filter==='all'||filter==='waiting'&&!available(l)||filter==='unassigned'&&l.ownerId===null||filter==='inactive'&&l.ownerId!==null&&!available(l)||filter==='assigned'&&available(l))&&(!q||[l.name,l.phone,l.subject].join(' ').toLowerCase().includes(q))&&(!owner||l.ownerId===Number(owner))).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))
  return result({ok:true,leads:list.slice(offset,offset+50).map(l=>({...l,ownerAvailable:available(l)})),owners:owners.map(o=>({...o,active:active.filter(l=>l.ownerId===o.id).length})).sort((a,b)=>a.active-b.active||a.name.localeCompare(b.name)),counts,total:list.length,hasMore:list.length>offset+50})
 }
}

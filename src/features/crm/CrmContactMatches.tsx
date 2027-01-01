import {useEffect,useState} from 'react'
import {crmContactPhone,type CrmStage} from '../../../shared/crm'
import type {OpenMatch} from '../../../shared/crm-details'

type Props={
 phone:string;fetcher:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
 label:(stage:CrmStage,pipelineId?:string)=>string;open:(id:string)=>void
}
export function CrmContactMatches({phone,fetcher,label,open}:Props){
 const contact=crmContactPhone(phone)
 const [matches,setMatches]=useState<OpenMatch[]>([]),[failed,setFailed]=useState(false)
 useEffect(()=>{
  setMatches([]);setFailed(false)
  if(!contact)return
  const controller=new AbortController()
  const timer=setTimeout(async()=>{
   try{
    const res=await fetcher('/api/crm/contact-matches',{method:'POST',cache:'no-store',signal:controller.signal,
     headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:contact})})
    const data=await res.json()
    if(!res.ok||!data.ok||!Array.isArray(data.matches))throw Error()
    if(!controller.signal.aborted)setMatches(data.matches)
   }catch{if(!controller.signal.aborted)setFailed(true)}
  },420)
  return ()=>{clearTimeout(timer);controller.abort()}
 },[contact,fetcher])
 if(failed)return <small className="crm-span">Не удалось проверить номер на совпадения.</small>
 if(!matches.length)return null
 return <div className="crm-span crm-contact-matches" role="status">
  <strong>По этому номеру есть открытые сделки</strong>
  {matches.map(row=><button type="button" key={row.id} className="secondary compact" onClick={()=>open(row.id)}>
   {row.name} · {label(row.stage,row.pipelineId)}{row.subject?' · '+row.subject:''}
  </button>)}
 </div>
}

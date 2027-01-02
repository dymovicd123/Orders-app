import {useEffect,useState} from 'react'
import {crmClosed,crmSourceLabel,type CrmLead,type CrmList} from '../../../shared/crm'

type Props={
  fetcher:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
  choose:(lead:CrmLead)=>void
  cancel:()=>void
}

export function CrmTaskPicker({fetcher,choose,cancel}:Props){
  const [query,setQuery]=useState('')
  const [result,setResult]=useState<CrmList|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    const timer=setTimeout(async()=>{
      try{
        const params=new URLSearchParams({status:'active',q:query.trim()})
        const response=await fetcher('/api/crm/leads?'+params,{cache:'no-store'})
        const data=await response.json()
        if(!response.ok||!data.ok||!Array.isArray(data.leads))throw Error(data.message||'Не удалось найти сделки.')
        if(active)setResult(data)
      }catch(e){
        if(active)setError(e instanceof Error?e.message:'Не удалось найти сделки.')
      }
    },200)
    return ()=>{active=false;clearTimeout(timer)}
  },[query,fetcher])
  const rows=result?.leads.filter(l=>!crmClosed(l.stage))??[]
  return <div className="crm-task-picker">
    <div className="crm-task-head"><strong>Выберите открытую сделку</strong>
      <button type="button" className="secondary" onClick={cancel}>Отмена</button>
    </div>
    <input aria-label="Поиск сделки для задачи" autoFocus placeholder="Имя, телефон или товар"
      value={query} onChange={e=>{setResult(null);setError('');setQuery(e.target.value)}}/>
    {error?<span role="alert">{error}</span>:!result?<small>Поиск…</small>:<>
      <div>{rows.map(lead=><button type="button" key={lead.id} className="secondary" onClick={()=>choose(lead)}>
        <strong>{lead.name}</strong> · {lead.phone||crmSourceLabel(lead.source)}
        <small>{[lead.subject,lead.ownerName].filter(Boolean).join(' · ')}</small>
      </button>)}</div>
      {!rows.length&&<small>Открытых сделок по запросу нет.</small>}
      {result.hasMore&&<small>Показаны первые {rows.length}. Уточните поиск.</small>}
    </>}
  </div>
}

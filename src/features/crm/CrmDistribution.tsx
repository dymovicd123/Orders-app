import {useEffect,useRef,useState} from 'react'
import {crmStageLabel,type CrmStage} from '../../../shared/crm'
import type {DistributionLead,DistributionList} from '../../../shared/crm-distribution'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'
import {CrmSourceBadge} from './CrmSourceBadge'

type Props={
 automation?:()=>void;fetcher:typeof fetch;openLead:(id:string)=>void;openInbox:()=>void
 stageLabel?:(id:CrmStage,pipelineId?:string)=>string;revision:number;demo:boolean
}
const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось обновить распределение.'
const patch=(body:unknown)=>({method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
async function read<T>(r:Response):Promise<T>{
 const result=await r.json()
 if(!r.ok||!result.ok)throw Error(result.message||'Обновите список и попробуйте снова.')
 return result
}

export function CrmDistribution({automation,fetcher,openLead,openInbox,stageLabel=crmStageLabel,revision,demo}:Props){
 const [data,setData]=useState<DistributionList|null>(null)
 const [filter,setFilter]=useState('all'),[owner,setOwner]=useState(''),[q,setQ]=useState(''),[search,setSearch]=useState('')
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true)
 const [error,setError]=useState(''),[notice,setNotice]=useState('')
 const [choices,setChoices]=useState<Record<string,string>>({})
 const [ids,setIds]=useState<string[]>([]),[target,setTarget]=useState(''),[confirm,setConfirm]=useState(false)
 const seq=useRef(0),lock=useRef(false)
 const url='/api/crm/distribution'
 const waiting=loading||q.trim()!==search||busy
 function reset(){setChoices({});setIds([]);setTarget('');setConfirm(false)}
 function show(next:string,id=''){reset();setNotice('');setFilter(next);setOwner(id)}
 async function load(append=false,keepError=false){
  const n=++seq.current
  setLoading(true)
  if(!keepError)setError('')
  const params=new URLSearchParams({filter,owner,q:search,offset:String(append?data?.leads.length||0:0)})
  try{
   const next=await read<DistributionList>(await fetcher(url+'?'+params,{cache:'no-store'}))
   if(n!==seq.current)return
   setData(old=>append&&old?{...next,leads:[...old.leads,...next.leads.filter(l=>!old.leads.some(x=>x.id===l.id))]}:next)
  }catch(e){if(n===seq.current){setError(message(e));if(!append)setData(null)}}
  finally{if(n===seq.current)setLoading(false)}
 }
 useEffect(()=>{const t=setTimeout(()=>setSearch(q.trim()),230);return()=>clearTimeout(t)},[q])
 useEffect(()=>{reset();void load();return()=>{++seq.current}},[fetcher,filter,owner,search,revision])
 const rows=data?.leads??[],owners=data?.owners??[]
 const selected=rows.filter(l=>ids.includes(l.id))
 const changed=selected.filter(l=>l.ownerId!==Number(target))
 const person=owners.find(o=>String(o.id)===target)
 async function assign(list:DistributionLead[],manager:number|null){
  if(!list.length||waiting||lock.current)return
  lock.current=true;setBusy(true);setNotice('');setError('')
  let applied=0
  try{
   // Bulk changes must share a pipeline. The demo supports individual assignments only.
   const groups=new Map<string,DistributionLead[]>()
   for(const row of list){
    const key=demo?row.id:row.pipelineId??'default'
    groups.set(key,[...(groups.get(key)??[]),row])
   }
   for(const group of groups.values()){
    const items=group.map(({id,revision})=>({id,revision}))
    if(items.length===1){
     await read(await fetcher(url,patch({...items[0],ownerId:manager})))
     applied++
    }else{
     const result=await read<{changed:number}>(await fetcher('/api/crm/bulk',patch({items,action:'owner',ownerId:manager})))
     applied+=result.changed
    }
   }
   setNotice(manager===null?'Назначение снято.':'Передано сделок — '+applied+' · '+owners.find(o=>o.id===manager)?.name)
  }catch(e){setError((applied?'Передано '+applied+' из '+list.length+'. ':'')+message(e))}
  finally{reset();await load(false,true);lock.current=false;setBusy(false)}
 }
 const c=data?.counts
 const tabs=[['all','Все открытые',c&&c.assigned+c.unassigned+c.inactive],['unassigned','Без ответственного',c?.unassigned],
  ['assigned','Назначенные',c?.assigned],['inactive','Менеджер недоступен',c?.inactive]] as const
 const options=owners.map(o=><option key={o.id} value={o.id}>{o.name} · в работе {o.active}</option>)
 return <section className="crm-distribution">
  <section className="card crm-distribution-panel">
   <div className="crm-task-head"><h3>Нагрузка менеджеров</h3>
    <div className="crm-group-bar"><button type="button" className="secondary" disabled={busy} onClick={openInbox}>Нераспределённые диалоги</button>
     {automation&&<button type="button" className="secondary" disabled={busy} onClick={automation}>Автоматизация</button>}</div>
   </div>
   <div className="crm-load-team">{owners.map(o=><button key={o.id} type="button" className="secondary" disabled={busy}
    aria-pressed={owner===String(o.id)} onClick={()=>owner===String(o.id)?show('all'):show('assigned',String(o.id))}>
    <span>{o.name}</span><b>{o.active}</b><small>Открытые сделки</small>
   </button>)}{data&&!owners.length&&<span>Нет активных менеджеров</span>}</div>
  </section>
  <section className="card crm-distribution-panel">
   <div className="crm-segment">{tabs.map(([id,label,count])=>
    <button type="button" key={id} disabled={busy} className="secondary" aria-pressed={!owner&&id===filter} onClick={()=>show(id)}>{label} · {count??'…'}</button>)}</div>
   <div className="crm-route-search">
    <input aria-label="Поиск сделки" type="search" value={q} disabled={busy} onChange={e=>{setQ(e.target.value);reset();setNotice('')}} placeholder="Имя, телефон или товар"/>
    {owner&&<button type="button" className="secondary" disabled={busy} onClick={()=>show('all')}>{owners.find(o=>String(o.id)===owner)?.name||'Менеджер'} ×</button>}
    <button type="button" className="secondary" disabled={waiting} onClick={()=>{reset();setNotice('');void load()}}>Обновить</button>
   </div>
   {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {!!rows.length&&<div className="crm-route-selection">
    <label><input type="checkbox" disabled={waiting} checked={ids.length===Math.min(rows.length,100)}
     onChange={e=>setIds(e.target.checked?rows.slice(0,100).map(l=>l.id):[])}/>{ids.length?'Выбрано · '+ids.length:'Выбрать '+Math.min(rows.length,100)+' из '+data?.total}</label>
    {!!ids.length&&<>
     <select value={target} disabled={waiting} aria-label="Новый ответственный" onChange={e=>setTarget(e.target.value)}><option value="">Выберите менеджера</option>{options}</select>
     <button type="button" className="primary" disabled={waiting||!person||!changed.length} onClick={()=>setConfirm(true)}>Передать · {changed.length}</button>
     <button className="secondary" disabled={busy} onClick={reset}>Снять выбор</button>
    </>}
   </div>}
   {loading&&<small>Обновляем список…</small>}
   {!loading&&data&&!rows.length&&<p className="crm-muted">По этим условиям сделок нет.</p>}
   {rows.map(l=>{
    const value=choices[l.id]??String(l.ownerId??'')
    const picked=ids.includes(l.id)
    return <article className="crm-distribution-row" key={l.id}>
     <input type="checkbox" checked={picked} aria-label={'Выбрать сделку '+l.name} disabled={waiting||!picked&&ids.length>=100}
      onChange={()=>setIds(picked?ids.filter(id=>id!==l.id):[...ids,l.id])}/>
     <div><button type="button" disabled={waiting} className="secondary compact" onClick={()=>openLead(l.id)}>{l.name}</button>
      <small><CrmSourceBadge source={l.source}/> · {stageLabel(l.stage,l.pipelineId)}</small>
      {l.subject&&<small>{l.subject}</small>}
     </div>
     <label>Ответственный<select aria-label={'Назначить '+l.name} disabled={waiting||!!ids.length} value={value} onChange={e=>setChoices({...choices,[l.id]:e.target.value})}>
      <option value="">Без ответственного</option>
      {l.ownerId&&!l.ownerAvailable&&<option value={l.ownerId} disabled>{l.ownerName} · недоступен</option>}{options}
     </select></label>
     <button type="button" className="primary compact" disabled={waiting||!!ids.length||String(l.ownerId??'')===value}
      onClick={()=>void assign([l],value?Number(value):null)}>{!value&&l.ownerId?'Снять':l.ownerId?'Передать':'Назначить'}</button>
    </article>
   })}
   {data?.hasMore&&<button className="secondary" disabled={waiting} onClick={()=>void load(true)}>Показать ещё</button>}
  </section>
  <ActionConfirmationModal message={confirm&&person?'Передать сделок — '+changed.length+'. Новый ответственный — '+person.name+'. Он получит доступ к перепискам и задачам.':null}
    onDecision={yes=>{setConfirm(false);if(yes&&person)void assign(changed,person.id)}}/>
 </section>
}

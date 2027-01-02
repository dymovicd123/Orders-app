import {useState} from 'react'
import {crmClosed,crmSourceLabel,type CrmList} from '../../../shared/crm'
import {pipelineLabel,type Pipeline} from '../../../shared/crm-pipeline'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'

type Props={
 data:CrmList; pipeline:Pipeline; admin:boolean; archived:boolean
 fetcher:typeof fetch; finish:(count:number)=>void; refresh:()=>void
}
export function CrmBulk({data,pipeline,admin,archived,fetcher,finish,refresh}:Props){
 const [ids,select]=useState<string[]>([]),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false)
 const [action,choose]=useState(archived?'restore':'tags'),[value,setValue]=useState(''),[reason,setReason]=useState('')
 const [error,setError]=useState('')
 const selected=data.leads.filter(l=>ids.includes(l.id))
 const items=selected.map(({id,revision})=>({id,revision}))
 const closing=action==='stage'&&value==='lost'
 const invalidArchive=action==='archive'&&selected.some(l=>!crmClosed(l.stage))
 const actions=[['tags','Добавить теги'],...(!pipeline.archived?[['stage','Сменить этап']]:[]),
  ...(admin?[['owner','Назначить менеджера'],['archive','В архив']]:[])]
 const label=archived?'Вернуть из архива':actions.find(a=>a[0]===action)?.[1]
 const summary=action==='owner'?data.owners.find(o=>String(o.id)===value)?.name:action==='stage'?pipeline.stages.find(([id])=>id===value)?.[1]:value.trim()
 const ready=items.length>0&&!invalidArchive&&(archived||action==='archive'||summary)&&(!closing||reason.trim())
 const limit=Math.min(100,data.leads.length)
 async function apply(){
  if(!ready||busy)return
  setBusy(true);setError('')
  try{
   const payload={items,action,...(action==='owner'?{ownerId:Number(value)}:action==='tags'?{tags:value.split(',')}:action==='stage'?{stage:value,lossReason:reason}:{})}
   const r=await fetcher('/api/crm/bulk',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
   const d=await r.json()
   if(!r.ok||!d.ok)throw Error(d.message||'Не удалось изменить сделки.')
   finish(d.changed)
  }catch(e){setError(e instanceof Error?e.message:'Не удалось изменить сделки.');setBusy(false)}
 }
 return <section className="crm-bulk">
  <div className="crm-bulk-box">
   <div className="crm-group-bar"><strong>Выбрано {items.length} из {data.leads.length}</strong>
    <button className="secondary compact" disabled={busy} onClick={()=>select(ids.length?[]:data.leads.slice(0,limit).map(l=>l.id))}>{ids.length?'Снять выбор':data.leads.length>100?'Выбрать первые 100':'Выбрать все'}</button>
   </div>
   <div className="crm-group-bar">
    {!archived&&<select aria-label="Действие со сделками" value={action} disabled={busy} onChange={e=>{choose(e.target.value);setValue('');setReason('');setError('')}}>{actions.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>}
    {action==='tags'&&<input aria-label="Новые теги" placeholder="Теги через запятую" value={value} maxLength={528} disabled={busy} onChange={e=>setValue(e.target.value)}/>}
    {action==='stage'&&<select aria-label="Новый этап" disabled={busy} value={value} onChange={e=>setValue(e.target.value)}><option value="">Выберите этап</option>{pipeline.stages.filter(([id])=>!pipeline.hidden.includes(id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}
    {closing&&<input aria-label="Общая причина закрытия" placeholder="Причина закрытия" maxLength={250} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/>}
    {action==='owner'&&<select aria-label="Новый менеджер" disabled={busy} value={value} onChange={e=>setValue(e.target.value)}><option value="">Выберите менеджера</option>{data.owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select>}
    <button className="primary" disabled={!ready||busy} onClick={()=>setConfirm(true)}>{busy?'Сохранение…':archived?label:'Применить'}</button>
   </div>
   {action==='archive'&&<small>В архив можно перенести только закрытые сделки. История сохранится.</small>}
   {error&&<div role="alert" className="error">{error} <button className="secondary compact" onClick={refresh}>Обновить список</button></div>}
  </div>
  {data.leads.map(l=><label className="crm-bulk-row" key={l.id}>
   <input type="checkbox" checked={ids.includes(l.id)} disabled={busy||(!ids.includes(l.id)&&ids.length>=100)}
    onChange={e=>select(e.target.checked?[...ids,l.id]:ids.filter(id=>id!==l.id))}/>
   <span><strong>{l.name}</strong> {l.subject}<small>{crmSourceLabel(l.source)} · {pipelineLabel(pipeline.stages,l.stage)} · {l.ownerName||'Не назначен'}</small></span>
  </label>)}
  <ActionConfirmationModal message={confirm?[label,summary,closing?reason:'','Сделок выбрано — '+items.length,action==='stage'&&['won','lost'].includes(value)?'При закрытии очистится следующий контакт.':''].filter(Boolean).join('\n'):null} onDecision={yes=>{setConfirm(false);if(yes)void apply()}}/>
 </section>
}

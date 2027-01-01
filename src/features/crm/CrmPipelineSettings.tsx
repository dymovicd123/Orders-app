import {useEffect,useRef,useState} from 'react'
import {newPipeline,stageColor,validatePipelines,type PipelineConfig,type Pipeline} from '../../../shared/crm-pipeline'
import {type CrmStage,crmClosed} from '../../../shared/crm'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
async function api(fetcher:Fetcher,init?:RequestInit):Promise<PipelineConfig>{
 const r=await fetcher('/api/crm/pipeline',{cache:'no-store',...init}),d=await r.json(),pipelines=validatePipelines(d?.config?.pipelines)
 if(!r.ok||!d.ok)throw Object.assign(Error(d.message||'Не удалось выполнить запрос.'),{status:r.status})
 if(!pipelines||!Number.isSafeInteger(d.config.revision)||d.config.revision<1)throw Error('Некорректные настройки воронки.')
 return {revision:d.config.revision,pipelines}
}
const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить запрос.'
export function useCrmPipeline(fetcher:Fetcher){
 const [config,setConfig]=useState<PipelineConfig|null>(null),[error,setError]=useState('')
 const seq=useRef(0)
 async function load(){const n=++seq.current;setError('');try{const next=await api(fetcher);if(n===seq.current)setConfig(next)}catch(e){if(n===seq.current)setError(message(e))}}
 useEffect(()=>{setConfig(null);void load();return()=>{++seq.current}},[fetcher])
 function applied(c:PipelineConfig){++seq.current;setConfig(c);setError('')}
 return {config,error,reload:load,applied}
}
type Props={
 fetcher:Fetcher;config:PipelineConfig|null;initialId:string;createNew:boolean
 onSaved:(c:PipelineConfig,id:string)=>void;onClose:()=>void;onReload:()=>void
}
export function CrmPipelineSettings(props:Props){
 if(!props.config)return <button className="secondary" onClick={props.onReload}>Загрузить настройки</button>
 return <PipelineEditor {...props} config={props.config}/>
}

const randomId=()=>crypto.randomUUID().replaceAll('-','')
const fresh=()=>newPipeline('p_'+randomId(),'')
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
function PipelineEditor({fetcher,config,initialId,createNew,onSaved,onClose}:Props&{config:PipelineConfig}){
 const [base,setBase]=useState(config)
 const [p,setP]=useState(()=>createNew?fresh():config.pipelines.find(row=>row.id===initialId)??config.pipelines[0])
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false)
 const [conflict,setConflict]=useState<PipelineConfig|null>(null)
 const original=base.pipelines.find(row=>row.id===p.id)
 const canAdd=base.pipelines.length<16
 const dirty=original?!same(p,original):!same(p,newPipeline(p.id,''))
 function update(patch:Partial<Pipeline>){setError('');setP(old=>({...old,...patch}))}
 function change(next?:Pipeline){
  if(dirty&&!confirm('Отменить несохранённые изменения воронки?'))return
  if(!next){onClose();return}
  setError('');setConflict(null);setP(next)
 }
 function move(i:number,delta:number){
  const stages=p.stages.slice()
  stages.splice(i+delta,0,...stages.splice(i,1))
  update({stages})
 }
 function addStage(){
  const stages=p.stages.slice()
  stages.splice(-2,0,[('s_'+randomId()) as CrmStage,''])
  update({stages})
 }
 function archive(id:CrmStage){
  if(!original?.stages.some(([key])=>key===id)&&id.startsWith('s_')){
   const colors={...p.colors};delete colors[id]
   update({stages:p.stages.filter(([key])=>key!==id),colors});return
  }
  update({hidden:p.hidden.includes(id)?p.hidden.filter(key=>key!==id):[...p.hidden,id]})
 }
 async function save(){
  if(lock.current||conflict)return
  lock.current=true;setBusy(true);setError('')
  try{
   let current=base
   for(let attempt=0;attempt<2;attempt++){
    const existing=current.pipelines.find(row=>row.id===p.id)
    const norm=(s:string)=>s.trim().toLocaleLowerCase('ru-RU')
    if(!norm(p.name))throw Error('Введите название воронки.')
    if(current.pipelines.some(row=>row.id!==p.id&&norm(row.name)===norm(p.name)))throw Error('Воронка «'+p.name.trim()+'» уже есть. Выберите её в списке или укажите другое название.')
    const names=new Set<string>()
    for(const [,name] of p.stages){
     if(!norm(name))throw Error('Заполните название каждого этапа.')
     if(names.has(norm(name)))throw Error('Повторяется этап «'+name.trim()+'». Переименуйте один из этапов.')
     names.add(norm(name))
    }
    const list=existing?current.pipelines.map(row=>row.id===p.id?p:row):[...current.pipelines,p]
    const pipelines=validatePipelines(list,current.pipelines)
    if(!pipelines)throw Error('Проверьте названия и порядок этапов.')
    try{
     const next=await api(fetcher,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:current.revision,pipelines})})
     onSaved(next,p.id);return
    }catch(e){
     if(!(e instanceof Error&&'status' in e&&e.status===409))throw e
     const latest=await api(fetcher)
     const theirs=latest.pipelines.find(row=>row.id===p.id)
     if(same(theirs,pipelines.find(row=>row.id===p.id))){onSaved(latest,p.id);return}
     if(!same(theirs,existing)){setConflict(latest);return}
     current=latest;setBase(latest)
    }
   }
   setError('Список воронок обновился. Ваши изменения остались в форме. Нажмите сохранить ещё раз.')
  }catch(e){setError(message(e))}finally{lock.current=false;setBusy(false)}
 }
 return <section className="card crm-pipeline-settings">
  <form onSubmit={e=>{e.preventDefault();void save()}}>
   <fieldset disabled={busy} className="crm-flow-editor">
    <div className="crm-flow-actions">
     <h3>{original?'Настройки воронки':'Новая воронка'}</h3>
     {original&&canAdd&&<button type="button" className="secondary compact" onClick={()=>change(fresh())}>+ Создать воронку</button>}
    </div>
    {original&&<label>Выберите воронку<select aria-label="Настраиваемая воронка" value={p.id} onChange={e=>change(base.pipelines.find(row=>row.id===e.target.value))}>{base.pipelines.map(row=><option key={row.id} value={row.id}>{row.name}{row.archived?' · Архив':''}</option>)}</select></label>}
    <div className="crm-flow-actions">
     <label>Название воронки<input autoFocus={!original} key={p.id} required placeholder="Например, Примерки" maxLength={48} value={p.name} onChange={e=>update({name:e.target.value})}/></label>
     {original&&p.id!=='default'&&<button type="button" className="secondary compact" onClick={()=>update({archived:!p.archived})}>{p.archived?'Восстановить воронку':'В архив'}</button>}
    </div>
    <h4>Этапы сделки</h4>
    {p.stages.map(([id,name],i)=>{
     const fixed=id==='new'||crmClosed(id),hidden=p.hidden.includes(id)
     const temporary=id.startsWith('s_')&&!original?.stages.some(([k])=>k===id)
     return <div className={'crm-flow-row'+(hidden?' is-archived':'')} key={p.id+id}>
      <input type="color" aria-label={'Цвет этапа '+(name||i+1)} value={stageColor(p,id)} onChange={e=>update({colors:{...p.colors,[id]:e.target.value}})}/>
      <input aria-label={'Название этапа '+id} required autoFocus={temporary&&!name} placeholder="Название этапа" maxLength={48} value={name} onChange={e=>update({stages:p.stages.map(([k,v])=>[k,k===id?e.target.value:v])})}/>
      {fixed?<small>{id==='new'?'Начало':id==='won'?'Успех':'Отказ'}</small>:<div className="crm-flow-tools">
       <button type="button" className="secondary compact" aria-label={'Выше '+id} disabled={i<=1} onClick={()=>move(i,-1)}>↑</button>
       <button type="button" className="secondary compact" aria-label={'Ниже '+id} disabled={i>=p.stages.length-3} onClick={()=>move(i,1)}>↓</button>
       <button type="button" className="secondary compact" onClick={()=>archive(id)}>{temporary?'Убрать':hidden?'Вернуть':original?'В архив':'Скрыть'}</button>
      </div>}
     </div>
    })}
    <button type="button" className="secondary compact" disabled={p.stages.length>=40} onClick={addStage}>+ Добавить этап</button>
    {!!(original&&(p.hidden.length||p.archived))&&<small>Сделки в архиве остаются видны. Их можно перенести в действующий этап.</small>}
    <div className="crm-flow-save">
     {error&&<p className="error" role="alert">{error}</p>}
     {conflict&&<div role="alert">
      <p>Эту воронку изменили в другой вкладке. Ваши правки остались в форме.</p>
      <div className="crm-flow-actions">
       <button type="button" className="secondary compact" onClick={()=>{if(confirm('Заменить ваши правки сохранённой версией?')){setBase(conflict);setP(conflict.pipelines.find(row=>row.id===p.id)!);setConflict(null)}}}>Загрузить сохранённую версию</button>
       {conflict.pipelines.length<16&&<button type="button" className="secondary compact" onClick={()=>{setBase(conflict);setP(copyPipeline(p));setConflict(null)}}>Оставить правки в копии</button>}
      </div>
     </div>}
     <div className="crm-flow-actions">
      <button type="submit" className="primary" disabled={!!conflict}>{busy?'Сохранение…':original?'Сохранить изменения':'Создать воронку'}</button>
      <button type="button" className="secondary" onClick={()=>change()}>Отмена</button>
     </div>
    </div>
   </fieldset>
  </form>
 </section>
}
function copyPipeline(p:Pipeline):Pipeline{
 const copy=newPipeline('p_'+randomId(),(p.name.slice(0,39)+' (копия)').trim())
 copy.stages=p.stages.map(([id,name])=>{
  const key:CrmStage=id.startsWith('s_')?`s_${randomId()}`:id
  if(p.colors[id])copy.colors[key]=p.colors[id]
  if(p.hidden.includes(id))copy.hidden.push(key)
  return [key,name]
 })
 return copy
}

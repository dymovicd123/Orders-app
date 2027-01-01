import {useEffect,useRef,useState} from 'react'
import {newPipeline,stageColor,validatePipelines,type PipelineConfig,type Pipeline} from '../../../shared/crm-pipeline'
import {type CrmStage,crmClosed} from '../../../shared/crm'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
async function api(fetcher:Fetcher,init?:RequestInit):Promise<PipelineConfig>{
 const r=await fetcher('/api/crm/pipeline',{cache:'no-store',...init}),d=await r.json(),pipelines=validatePipelines(d?.config?.pipelines)
 if(!r.ok||!d.ok)throw Error(d.message||'Не удалось выполнить запрос.')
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
export function CrmPipelineSettings({fetcher,config,onSaved,onClose,onReload}:{fetcher:Fetcher;config:PipelineConfig|null;onSaved:(c:PipelineConfig)=>void;onClose:()=>void;onReload:()=>void}){
 if(!config)return <button className="secondary" onClick={onReload}>Загрузить настройки</button>
 return <PipelineEditor key={config.revision} {...{fetcher,config,onSaved,onClose,onReload}}/>
}

const randomId=()=>crypto.randomUUID().replaceAll('-','')
function PipelineEditor({fetcher,config,onSaved,onClose,onReload}:{fetcher:Fetcher;config:PipelineConfig;onSaved:(c:PipelineConfig)=>void;onClose:()=>void;onReload:()=>void}){
 const [draft,setDraft]=useState(config.pipelines),[selected,select]=useState('default')
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false)
 const p=draft.find(row=>row.id===selected)!
 const original=config.pipelines.find(row=>row.id===selected)
 function update(patch:Partial<Pipeline>){
  setError('')
  setDraft(old=>old.map(row=>row.id===selected?{...row,...patch}:row))
 }
 function move(i:number,delta:number){
  const stages=p.stages.slice()
  stages.splice(i+delta,0,...stages.splice(i,1))
  update({stages})
 }
 function create(){
  const next=newPipeline('p_'+randomId(),'')
  setDraft([...draft,next]);select(next.id);setError('')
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
  if(lock.current)return
  const pipelines=validatePipelines(draft,config.pipelines)
  if(!pipelines){setError('Проверьте все воронки. Названия воронок и этапов внутри каждой воронки должны быть уникальными и непустыми.');return}
  lock.current=true;setBusy(true);setError('')
  try{
   const next=await api(fetcher,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:config.revision,pipelines})})
   onSaved(next);onClose()
  }catch(e){setError(message(e))}finally{lock.current=false;setBusy(false)}
 }
 return <section className="card crm-pipeline-settings">
  <div className="crm-task-head"><h3>Воронки и этапы</h3><button type="button" className="secondary compact" disabled={busy} onClick={onClose}>Закрыть настройки</button></div>
  <form onSubmit={e=>{e.preventDefault();void save()}}>
   <fieldset disabled={busy} className="crm-flow-editor">
    <div className="crm-flow-actions">
     <select aria-label="Настраиваемая воронка" value={selected} onChange={e=>select(e.target.value)}>{draft.map((row,i)=><option key={row.id} value={row.id}>{row.name||'Воронка '+(i+1)}{row.archived?' · Архив':''}</option>)}</select>
     <button type="button" className="secondary compact" disabled={draft.length>=16} onClick={create}>+ Воронка</button>
    </div>
    <div className="crm-flow-actions">
     <label>Название воронки<input autoFocus={!original} key={selected} required maxLength={48} value={p.name} onChange={e=>update({name:e.target.value})}/></label>
     {selected!=='default'&&<button type="button" className="secondary compact" onClick={()=>{if(original)update({archived:!p.archived});else {setDraft(draft.filter(row=>row!==p));select('default')}}}>{!original?'Удалить':p.archived?'Восстановить':'В архив'}</button>}
    </div>
    {p.stages.map(([id,name],i)=>{
     const fixed=id==='new'||crmClosed(id),hidden=p.hidden.includes(id)
     const temporary=id.startsWith('s_')&&!original?.stages.some(([k])=>k===id)
     return <div className={'crm-flow-row'+(hidden?' is-archived':'')} key={p.id+id}>
      <input type="color" aria-label={'Цвет этапа '+(name||i+1)} value={stageColor(p,id)} onChange={e=>update({colors:{...p.colors,[id]:e.target.value}})}/>
      <input aria-label={'Название этапа '+id} required autoFocus={temporary&&!name} placeholder="Название этапа" maxLength={48} value={name} onChange={e=>update({stages:p.stages.map(([k,v])=>[k,k===id?e.target.value:v])})}/>
      {fixed?<small>{id==='new'?'Начало':id==='won'?'Успех':'Отказ'}</small>:<div className="crm-flow-tools">
       <button type="button" className="secondary compact" aria-label={'Выше '+id} disabled={i<=1} onClick={()=>move(i,-1)}>↑</button>
       <button type="button" className="secondary compact" aria-label={'Ниже '+id} disabled={i>=p.stages.length-3} onClick={()=>move(i,1)}>↓</button>
       <button type="button" className="secondary compact" onClick={()=>archive(id)}>{temporary?'Убрать':hidden?'Вернуть':'В архив'}</button>
      </div>}
     </div>
    })}
    <button type="button" className="secondary compact" disabled={p.stages.length>=40} onClick={addStage}>+ Этап</button>
    <small>Сделки в архивных этапах остаются видны. Их можно перенести в действующий этап.</small>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="crm-flow-actions">
     <button type="submit" className="primary">Сохранить воронку</button>
     <button type="button" className="secondary compact" onClick={()=>{setDraft(config.pipelines);select('default');setError('');onReload()}}>Отменить изменения</button>
    </div>
   </fieldset>
  </form>
 </section>
}

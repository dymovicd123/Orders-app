import {useEffect,useRef,useState} from 'react'
import {defaultPipeline,validatePipeline,type PipelineConfig,type PipelineStage} from '../../../shared/crm-pipeline'
import {crmStageLabel} from '../../../shared/crm'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
async function api(fetcher:Fetcher,init?:RequestInit):Promise<PipelineConfig>{
 const r=await fetcher('/api/crm/pipeline',{cache:'no-store',...init}),d=await r.json(),stages=validatePipeline(d?.config?.stages)
 if(!r.ok||!d.ok)throw Error(d.message||'Не удалось выполнить запрос.')
 if(!stages||!Number.isSafeInteger(d.config.revision)||d.config.revision<1)throw Error('Некорректные настройки воронки.')
 return {revision:d.config.revision,stages}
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
 const [draft,setDraft]=useState<PipelineStage[]>(()=>config?.stages.map(([id,label])=>[id,label])||defaultPipeline().stages),[error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false)
 useEffect(()=>{if(config)setDraft(config.stages.map(([id,label])=>[id,label]))},[config])
 function move(i:number,delta:number){const target=i+delta;if(i<1||i>4||target<1||target>4)return;setDraft(old=>{const next=[...old];[next[i],next[target]]=[next[target],next[i]];return next})}
 async function save(){if(!config||lock.current)return;const stages=validatePipeline(draft);if(!stages){setError('Названия должны быть уникальными, от 1 до 48 символов.');return}lock.current=true;setBusy(true);setError('');try{const next=await api(fetcher,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:config.revision,stages})});onSaved(next);onClose()}catch(e){setError(message(e))}finally{lock.current=false;setBusy(false)}}
 return <section className="card crm-pipeline-settings"><div className="crm-task-head"><h3>Настройки воронки</h3><button type="button" className="secondary compact" disabled={busy} onClick={onClose}>Закрыть настройки</button></div><p className="crm-muted">Названия можно менять у всех этапов, порядок — у четырёх промежуточных. Начальный и два конечных этапа сохраняют назначение. Сделки и история не удаляются.</p>
 {!config?<div><p>Настройки ещё не загружены.</p><button type="button" className="secondary" onClick={onReload}>Загрузить настройки</button></div>:<form onSubmit={e=>{e.preventDefault();void save()}}>{draft.map(([id,label],i)=><div className="crm-pipeline-stage-setting" key={id}><label>{crmStageLabel(id)}<input aria-label={'Название этапа '+id} required maxLength={48} disabled={busy} value={label} onChange={e=>setDraft(old=>old.map(([key,name])=>[key,key===id?e.target.value:name]))}/></label><div className="crm-task-actions"><button type="button" aria-label={'Выше '+id} className="secondary compact" disabled={busy||i<=1||i>4} onClick={()=>move(i,-1)}>↑ Выше</button><button type="button" aria-label={'Ниже '+id} className="secondary compact" disabled={busy||i<1||i>=4} onClick={()=>move(i,1)}>↓ Ниже</button></div></div>)}{error&&<p role="alert" className="error">{error}</p>}<div className="crm-task-actions"><button className="primary" disabled={busy}>Сохранить воронку</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setDraft(defaultPipeline().stages);setError('')}}>Вернуть стандартные</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setError('');onReload()}}>Перечитать настройки</button></div></form>}
 </section>
}

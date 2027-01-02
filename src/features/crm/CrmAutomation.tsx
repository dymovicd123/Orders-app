import {CrmProgressRules} from './CrmProgressRules'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'
import {useEffect,useState} from 'react'
import type {Automation,Rules} from '../../../shared/crm-automation'
import {crmClosed,type CrmStage} from '../../../shared/crm'
import {pipelineFor,type PipelineConfig} from '../../../shared/crm-pipeline'

type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
const toggle=<T,>(ids:T[],id:T)=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]
const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось загрузить правила.'
async function request(fetcher:Fetcher,id:string,body?:{rules:Rules;revision:number}){
 const res=await fetcher('/api/crm/automation?pipeline='+encodeURIComponent(id),{cache:'no-store',...body?{
  method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
 }:{}})
 const value=await res.json()
 if(!res.ok||!value.ok||value.pipelineId!==id)throw Error(value.message||'Не удалось загрузить правила.')
 return value as Automation
}
export function CrmAutomation({fetcher,config,initialId,channelSetup}:{channelSetup:string;fetcher:Fetcher;config:PipelineConfig;initialId:string}){
 const [id,setId]=useState(initialId),[saved,setSaved]=useState<Automation|null>(null),[rules,setRules]=useState<Rules|null>(null)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0)
 const [pending,setPending]=useState<string|null>(null)
 const pipeline=pipelineFor(config,id)
 const stages=pipeline.stages.filter(([key])=>!crmClosed(key)&&!pipeline.hidden.includes(key))
 useEffect(()=>{
  let active=true
  setSaved(null);setRules(null);setError('');setNotice('')
  request(fetcher,id).then(d=>{if(active){setSaved(d);setRules(d.rules)}}).catch(e=>{if(active)setError(message(e))})
  return()=>{active=false}
 },[id,fetcher,reload])
 const dirty=!!saved&&JSON.stringify(rules)!==JSON.stringify(saved.rules)
 const change=(patch:Partial<Rules>)=>{if(rules){setRules({...rules,...patch});setNotice('');setError('')}}
 const task=(i:number,patch:Partial<Rules['tasks'][number]>)=>change({tasks:rules?.tasks.map((t,n)=>n===i?{...t,...patch}:t)})
 const unused=stages.find(([key])=>!rules?.tasks.some(t=>t.stage===key))
 async function save(){
  if(!saved||!rules||busy)return
  setBusy(true);setError('');setNotice('')
  try{
   const d=await request(fetcher,id,{revision:saved.revision,rules})
   setSaved(d);setRules(d.rules);setNotice('Правила сохранены')
  }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <form className="crm-automation" onSubmit={e=>{e.preventDefault();void save()}}>
  <div className="card crm-rule-head"><label>Воронка<select value={id} disabled={busy} onChange={e=>{
   if(dirty)setPending(e.target.value);else setId(e.target.value)
  }}>{config.pipelines.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <button className="secondary compact" type="button" disabled={busy} onClick={()=>{if(dirty)setPending(id);else setReload(x=>x+1)}}>Обновить</button></div>
  {saved&&rules&&saved.pipelineId===id?<fieldset disabled={busy}>
   {!!saved.accounts.length&&<section className="card crm-account-rules"><h3>Из каких каналов создавать сделки</h3>
    {channelSetup&&<small>Выберите воронку выше, отметьте аккаунт и сохраните правила.</small>}
    {saved.accounts.map(a=><label className="crm-rule-check" data-selected={a.id===channelSetup} key={a.id}><input type="checkbox" disabled={!!a.otherPipeline} checked={rules.accounts.includes(a.id)} onChange={()=>change({accounts:toggle(rules.accounts,a.id)})}/>{a.name}{a.otherPipeline?' · Уже в воронке «'+pipelineFor(config,a.otherPipeline).name+'»':''}</label>)}
   </section>}
   <section className="card crm-half-rule"><h3>Кому назначать новые сделки</h3>
    <label>Способ назначения<select value={rules.mode} onChange={e=>change({mode:e.target.value as Rules['mode']})}>
     <option value="manual">Вручную</option><option value="round">По очереди</option><option value="load">Меньше открытых сделок</option>
    </select></label>
    {rules.mode!=='manual'&&<>
     <strong>Менеджеры с правом ответа</strong>
     <div className="crm-rule-members">{saved.managers.map(m=><label key={m.id}><input type="checkbox" checked={rules.members.includes(m.id)} onChange={()=>change({members:toggle(rules.members,m.id)})}/>{m.name}</label>)}</div>
     {!rules.members.length&&<small>Выберите хотя бы одного менеджера.</small>}
     <label className="crm-rule-check"><input type="checkbox" checked={rules.schedule} onChange={()=>change({schedule:!rules.schedule})}/>Только по графику на сегодня</label>
     <small>Если нет доступных менеджеров, обращение останется в очереди распределения.</small>
    </>}
    {rules.members.filter(m=>!saved.managers.some(x=>x.id===m)).map(m=><button type="button" key={m} className="secondary compact" onClick={()=>change({members:toggle(rules.members,m)})}>Убрать недоступного менеджера №{m}</button>)}
   </section>
   <section className="card crm-half-rule"><h3>Если клиент ждёт ответа</h3>
    <small>В «Задачах» диалог виден сразу. Укажите, через сколько минут прислать уведомление. 0 отключает уведомления.</small>
    <div className="crm-rule-pair">
     <label>Менеджеру<input type="number" min="0" max="1440" required value={Number.isNaN(rules.managerMinutes)?"":rules.managerMinutes} onChange={e=>change({managerMinutes:e.target.valueAsNumber})}/></label>
     <label>Администратору<input type="number" min="0" max="1440" required value={Number.isNaN(rules.adminMinutes)?"":rules.adminMinutes} onChange={e=>change({adminMinutes:e.target.valueAsNumber})}/></label>
    </div>
   </section>
   <CrmProgressRules stages={stages} rules={rules} change={change} won={pipeline.stages.find(([key])=>key==='won')?.[1]||'Успешно'}/>
   <section className="card"><h3>Какие задачи создавать на этапах</h3>
    <small>При переходе на выбранный этап менеджер получит задачу. Для первого этапа она появится при создании сделки. Срок 0 означает сегодня.</small>
    {rules.tasks.map((t,i)=><div key={i} className="crm-rule-task">
     <label>Этап<select value={t.stage} onChange={e=>task(i,{stage:e.target.value as CrmStage})}>
      {!stages.some(([k])=>k===t.stage)&&<option value={t.stage}>Этап в архиве</option>}
      {stages.map(([k,name])=><option key={k} value={k} disabled={rules.tasks.some((x,j)=>j!==i&&x.stage===k)}>{name}</option>)}
     </select></label>
     <label>Задача<input required maxLength={250} placeholder="Перезвонить клиенту" value={t.title} onChange={e=>task(i,{title:e.target.value})}/></label>
     <label>Срок, дней<input type="number" required min="0" max="365" value={Number.isNaN(t.days)?"":t.days} onChange={e=>task(i,{days:e.target.valueAsNumber})}/></label>
     <button type="button" className="secondary compact" onClick={()=>change({tasks:rules.tasks.filter((_,j)=>i!==j)})}>Убрать</button>
    </div>)}
    {unused&&<button type="button" className="secondary compact" onClick={()=>change({tasks:[...rules.tasks,{stage:unused[0],title:'',days:0}]})}>+ Добавить задачу</button>}
   </section>
  </fieldset>:!error&&<p>Загрузка…</p>}
  <div className="card crm-rule-head crm-save-rules"><button type="submit" className="primary" disabled={!dirty||busy||!!(rules&&rules.mode!=='manual'&&!rules.members.length)}>Сохранить правила</button>
  {dirty&&!busy&&!error&&<small>Есть несохранённые изменения</small>}
  {notice&&<span role="status">{notice}</span>}{error&&<span role="alert" className="error">{error}</span>}</div>
  <ActionConfirmationModal message={pending?'Отменить несохранённые изменения правил?':null} onDecision={confirmed=>{
   if(confirmed&&pending){
    if(pending===id)setReload(x=>x+1)
    else setId(pending)
   }
   setPending(null)
  }}/>
 </form>
}

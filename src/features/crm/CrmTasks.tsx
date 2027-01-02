import {WorkFilters,WorkDetails,WorkActions,type Workspace} from './CrmWork'
import type {WorkList,WorkRow} from '../../../shared/crm-tasks'
import {CrmTaskPicker} from './CrmTaskPicker'
import type {CrmLead} from '../../../shared/crm'
import {useEffect,useRef,useState} from 'react'
import {crmTaskToday,type CrmTask,type CrmTaskList,type CrmTaskEvent} from '../../../shared/crm-tasks'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
const labels={created:'Создана',completed:'Выполнена',reopened:'Возвращена в работу',edited:'Изменена'}
const filters=[['open','Открытые'],['overdue','Просроченные'],['today','Сегодня'],['upcoming','Предстоящие'],['done','Выполненные'],['all','Все']] as const
async function api<T>(fetcher:Fetcher,path:string,init?:RequestInit):Promise<T>{const r=await fetcher('/api/crm/tasks'+path,{cache:'no-store',...init}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'Не удалось выполнить действие.');return d as T}
const write=(method:string,body:unknown):RequestInit=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить действие.'
export function CrmTasks({fetcher,leadId,workspace,onChanged,canCreate=true,canEdit=true}:{fetcher:Fetcher;leadId?:string;workspace?:Workspace;onChanged?:()=>void;canCreate?:boolean;canEdit?:boolean}){
 const [owner,setOwner]=useState('')
 const [picking,setPicking]=useState(false)
 const [selection,setSelection]=useState<CrmLead|null>(null)
 const target=leadId||selection?.id
 function chooseDue(days:number){
  const date=new Date(crmTaskToday()+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()+days)
  setDue(date.toISOString().slice(0,10));createId.current=''
 }
 const [state,setState]=useState('open'),[data,setData]=useState<CrmTaskList|WorkList|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false)
 const [title,setTitle]=useState(''),[due,setDue]=useState(crmTaskToday),[editing,setEditing]=useState<CrmTask|null>(null),[history,setHistory]=useState<{id:string;events:CrmTaskEvent[]}|null>(null),[formOpen,setFormOpen]=useState(false)
 const seq=useRef(0),lock=useRef(false),createId=useRef('')
 const work=data&&'owners' in data?data:null
 const paused=workspace?.paused
 const key=(t:CrmTask)=>('kind' in t?t.kind:'task')+':'+t.id
 async function load(append=false,quiet=false){
  const n=++seq.current
  if(!quiet){setLoading(true);setError('')}
  try{
   const p=new URLSearchParams({state,...(leadId?{leadId}:{}),...(workspace?{workspace:'1',owner}:{}),
    ...(append&&data?{offset:String(data.tasks.length)}:{})})
   const next=await api<CrmTaskList|WorkList>(fetcher,'?'+p)
   if(!Array.isArray(next.tasks)||!next.counts||typeof next.today!=='string'||(workspace&&!('owners' in next)))throw Error('Не удалось получить список задач.')
   if(n!==seq.current)return
   if(append&&data){
    const seen=new Set(data.tasks.map(key))
    if('owners' in next&&work)next.tasks=[...work.tasks,...next.tasks.filter(t=>!seen.has(key(t)))]
    else if(!('owners' in next))next.tasks=[...data.tasks,...next.tasks.filter(t=>!seen.has(key(t)))]
   }
   setData(next)
  }catch(e){if(!quiet&&n===seq.current){setData(null);setError(message(e))}}finally{if(n===seq.current)setLoading(false)}
 }
 useEffect(()=>{
  if(!paused){setHistory(null);void load()}
  return()=>{++seq.current}
 },[fetcher,leadId,state,owner,paused])
 useEffect(()=>{
  if(!work||paused||busy||loading||editing||formOpen||picking||history||error||work.tasks.length>50)return
  const refresh=()=>{
   if(document.visibilityState==='visible'&&!lock.current&&!document.querySelector('.crm-work form'))void load(false,true)
  }
  const timer=setInterval(refresh,60000)
  document.addEventListener('visibilitychange',refresh)
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[work,paused,busy,loading,editing,formOpen,picking,history,error,owner,state])
 async function contact(t:WorkRow,dueDate:string){
  if(!workspace?.canEditLead||t.kind!=='contact')return
  const response=await fetcher('/api/crm/leads/'+t.leadId,write('PATCH',{revision:t.revision,dueDate,...(!dueDate?{nextAction:''}:{})}))
  const result=await response.json()
  if(!response.ok||!result.ok)throw Error(result.message||'Не удалось изменить контакт.')
 }
 async function mutate(action:()=>Promise<unknown>,after?:()=>void){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await action();after?.();onChanged?.();setHistory(null);await load()}catch(e){setError(message(e))}finally{lock.current=false;setBusy(false)}}
 function submit(){if(!canEdit||!title.trim())return;const task=editing;if(task){void mutate(()=>api(fetcher,'/'+task.id,write('PATCH',{revision:task.revision,title,dueDate:due})),reset)}else if(target&&canCreate){const id=createId.current||crypto.randomUUID();createId.current=id;void mutate(()=>api(fetcher,'',write('POST',{id,leadId:target,title,dueDate:due})),()=>{reset();setState('open');setOwner('')})}}
 function reset(){setSelection(null);setPicking(false);setFormOpen(false);setTitle('');setDue(crmTaskToday());setEditing(null);createId.current=''}
 async function showHistory(t:CrmTask){if(history?.id===t.id){setHistory(null);return}if(lock.current)return;lock.current=true;setBusy(true);setError('');try{const d=await api<{events:CrmTaskEvent[]}>(fetcher,'/'+t.id);setHistory({id:t.id,events:d.events})}catch(e){setError(message(e))}finally{lock.current=false;setBusy(false)}}
 const add=canEdit&&canCreate&&!formOpen&&!editing&&!picking&&<button type="button" className="primary compact crm-task-add" onClick={()=>leadId?setFormOpen(true):setPicking(true)}>+ Задача</button>
 const blocked=busy||loading||formOpen||picking||!!editing
 return <section className={'card crm-task-panel'+(workspace?' crm-work':'')} aria-busy={loading}>
 <div className="crm-task-head"><h3>{leadId?'Задачи по сделке':workspace?.admin?'Работа команды':'Мои дела'}</h3>
 <div className="crm-task-actions">{workspace&&add}<button type="button" className="secondary compact" disabled={loading||busy} onClick={()=>void load()}>Обновить</button></div></div>
 {workspace&&work&&<WorkFilters list={work} admin={workspace.admin} state={state} owner={owner}
  select={setState} assignFilter={setOwner} disabled={blocked}/>}
 {leadId&&<>
 {data&&<div className="crm-task-counts"><button type="button" className="secondary compact" aria-pressed={state==='overdue'} onClick={()=>setState(state==='overdue'?'open':'overdue')}>Просрочено: {data.counts.overdue}</button><button type="button" className="secondary compact" aria-pressed={state==='today'} onClick={()=>setState(state==='today'?'open':'today')}>Сегодня: {data.counts.today}</button><button type="button" className="secondary compact" aria-pressed={state==='upcoming'} onClick={()=>setState(state==='upcoming'?'open':'upcoming')}>Предстоящие: {data.counts.upcoming}</button><button type="button" className="secondary compact" aria-pressed={state==='done'} onClick={()=>setState(state==='done'?'open':'done')}>Выполнено: {data.counts.done}</button></div>}
 <label>Показать<select value={state} disabled={busy} onChange={e=>setState(e.target.value)}>{filters.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 {add}</>}
 {workspace&&state==='waiting'&&!!work?.tasks.length&&<small className="crm-muted">После успешного ответа диалог исчезнет из списка.</small>}
 {canEdit&&!leadId&&picking&&<CrmTaskPicker fetcher={fetcher} cancel={reset} choose={lead=>{setSelection(lead);setPicking(false);setFormOpen(true)}}/>}
 {selection&&<strong>Сделка · {selection.name} · {selection.subject||selection.phone}</strong>}
 {canEdit&&(target&&canCreate&&formOpen||editing)&&<form className="crm-task-form" onSubmit={e=>{e.preventDefault();submit()}}>{workspace&&editing&&<strong className="crm-span">{editing.leadName} · {('subject' in editing?String(editing.subject):'')}</strong>}<label>{editing?'Изменить задачу':'Новая задача'}<input autoFocus required maxLength={250} value={title} disabled={busy} onChange={e=>{setTitle(e.target.value);createId.current=''}} placeholder="Например, уточнить адрес"/></label><label>Срок<input required type="date" value={due} disabled={busy} onChange={e=>{setDue(e.target.value);createId.current=''}}/></label>
 <div className="crm-task-actions">{[[0,'Сегодня'],[1,'Завтра'],[3,'Через 3 дня']].map(([days,label])=><button type="button" key={days} className="secondary compact" disabled={busy} onClick={()=>chooseDue(Number(days))}>{label}</button>)}</div>
 <div className="crm-task-actions"><button className="primary compact" disabled={busy||!title.trim()||!due}>{editing?'Сохранить':'Добавить задачу'}</button><button type="button" className="secondary compact" disabled={busy} onClick={reset}>Отмена</button></div></form>}
 {!canEdit&&<p className="crm-muted">Изменение задач ограничено администратором.</p>}
 {error&&<p role="alert" className="error">{error}</p>}{loading&&!data&&<p>Загрузка задач…</p>}
 {data?.tasks.map((t:CrmTask|WorkRow)=>{
  const item='kind' in t?t:null
  return <article className="crm-task-row" data-kind={item?.kind} key={key(t)}>
   {workspace&&item?<WorkDetails item={item} workspace={workspace} disabled={blocked}/>:<div>
    <strong>{t.title}</strong><small className={t.state==='open'&&t.dueDate<data.today?'crm-overdue':''}>{t.state==='done'?'Выполнено · ':t.dueDate<data.today?'Просрочено · ':''}{t.dueDate.split('-').reverse().join('.')} · {t.ownerName||'Не назначен'}</small>
   </div>}
   <div className="crm-task-actions">
    {workspace&&item&&item.kind!=='task'?<WorkActions key={item.revision} item={item} today={data.today} workspace={workspace}
     busy={blocked} contact={date=>void mutate(()=>contact(item,date))}/>:<>
    <button type="button" className="secondary compact" disabled={blocked||!canEdit} onClick={()=>void mutate(()=>api(fetcher,'/'+t.id,write('PATCH',{revision:t.revision,state:t.state==='open'?'done':'open'})))}>{t.state==='open'?'Выполнено':'Возобновить'}</button>
    <button type="button" className="secondary compact" disabled={blocked||!canEdit} onClick={()=>{setEditing(t);setTitle(t.title);setDue(t.dueDate)}}>Изменить</button>
    <button type="button" className="secondary compact" disabled={busy} onClick={()=>void showHistory(t)}>История</button>
    </>}
   </div>{(!item||item.kind==='task')&&history?.id===t.id&&<div className="crm-task-history">{history.events.map(e=><div key={e.revision}><strong>{labels[e.kind]}</strong><small>{e.actorName} · {new Date(e.createdAt).toLocaleString('ru-RU',{timeZone:'Asia/Almaty'})}</small><small>{e.title} · {e.dueDate}</small></div>)}</div>}</article>})}
 {!workspace&&data&&!data.tasks.length&&<p className="crm-muted">Нет задач по выбранному фильтру.</p>}{data?.hasMore&&<button type="button" className="secondary" disabled={busy||loading} onClick={()=>void load(true)}>Показать ещё</button>}
 </section>
}

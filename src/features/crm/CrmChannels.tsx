import {CrmSourceBadge} from './CrmSourceBadge'
import {useEffect,useRef,useState} from 'react'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'
import {crmChannels} from '../../../shared/crm-inbox'
import type {ChannelChange,ChannelProfile,ChannelReport} from '../../../shared/crm-channels'
import type {PipelineConfig} from '../../../shared/crm-pipeline'

type Props={
 fetcher:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
 config:PipelineConfig
 open:(conversation:string)=>void
 automate:(pipeline:string,account:string)=>void
}
const label=(id:string)=>crmChannels.find(([c])=>c===id)?.[1]||'Другой канал'
const time=(s:string|null)=>s?new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Almaty',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(s)):'—'
const status=(a:ChannelProfile)=>a.mode==='archived'?'Архив':a.mode==='paused'?'Приостановлен':a.draft?'Ожидает подключения':a.state==='connected'?'Подключён':'Нет связи'
const draft=():ChannelChange=>({id:crypto.randomUUID(),revision:0,label:'',channel:'whatsapp',mode:'enabled'})
const profile=(a:ChannelProfile):ChannelChange=>({id:a.id,label:a.label,channel:a.channel,mode:a.mode,revision:a.revision})
const errorText=(e:unknown)=>e instanceof Error?e.message:'Не удалось загрузить каналы.'
export function CrmChannels({fetcher,config,open,automate}:Props){
 const [data,setData]=useState<ChannelReport|null>(null),[edit,setEdit]=useState<ChannelChange|null>(null)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [account,setAccount]=useState(''),[offset,setOffset]=useState(0),[archive,setArchive]=useState(false)
 const [confirm,setConfirm]=useState<ChannelChange|null>(null)
 const seq=useRef(0),lock=useRef(false)
 async function api(path:string,method='GET',body?:unknown){
  const r=await fetcher('/api/crm/channels'+path,{cache:'no-store',method,...body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}})
  const d=await r.json()
  if(!r.ok||!d.ok)throw Error(d.message||'Не удалось обновить каналы.')
  return d
 }
 async function load(filter='',page=0,check=false){
  const token=++seq.current
  setBusy(true);setError('');setNotice('')
  try{
   const query=new URLSearchParams({account:filter,offset:String(page),...check?{check:'1'}:{}})
   const result:ChannelReport=await api('?'+query,check?'POST':'GET')
   if(token!==seq.current)return
   setData(result);setAccount(filter);setOffset(page)
   if(check)setNotice('Очередь проверена')
  }catch(e){if(token===seq.current)setError(errorText(e))}
  finally{if(token===seq.current)setBusy(false)}
 }
 useEffect(()=>{void load();return()=>{++seq.current}},[fetcher])
 const current=data?.accounts.find(a=>a.id===edit?.id)
 const visible=data?.accounts.filter(a=>(a.mode==='archived')===archive)??[]
 async function save(change:ChannelChange,create=false){
  if(lock.current||busy)return
  lock.current=true;setBusy(true);setError('');setNotice('')
  try{
   await api('',create?'POST':'PATCH',change)
   setEdit(null);setArchive(false);await load()
   setNotice(create?'Аккаунт добавлен. Выберите, куда будут поступать новые сделки.':'Изменения сохранены')
  }catch(e){setError(errorText(e))}finally{setBusy(false);lock.current=false}
 }
 return <section className="crm-channels">
  {!archive&&<ol className="crm-channel-steps">
   <li><b>Добавьте аккаунт</b><small>По одному на каждый номер или страницу.</small></li>
   <li><b>Выберите воронку</b><small>Отметьте аккаунт в правилах и сохраните их.</small></li>
   <li><b>Проверьте связь</b><small>После подключения через сервис обмена сообщениями здесь появится статус «Подключён».</small></li>
  </ol>}
  <div className="crm-channel-bar"><h3>Аккаунты</h3>
   <button type="button" className="primary" disabled={busy||!!edit||!data} onClick={()=>{setEdit(draft());setNotice('');setError('')}}>+ Добавить канал</button>
   <button type="button" className="secondary" disabled={busy||!!edit} onClick={()=>void load(account,0,true)}>Проверить доставку</button>
   {(archive||data?.accounts.some(a=>a.mode==='archived'))&&<button type="button" className="secondary" disabled={busy||!!edit} onClick={()=>setArchive(!archive)}>{archive?'К активным':'Архив'}</button>}
  </div>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {edit&&<form className="card crm-channel-edit" onSubmit={e=>{e.preventDefault();void save(edit,!current)}}>
   <label>Канал<select disabled={busy||!!current} value={edit.channel} onChange={e=>setEdit({...edit,channel:e.target.value as ChannelChange['channel']})}>{crmChannels.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
   <label>Название аккаунта<input required maxLength={64} disabled={busy} placeholder="Например, Розница" value={edit.label} onChange={e=>setEdit({...edit,label:e.target.value})}/></label>
   <button type="submit" className="primary" disabled={busy||!edit.label.trim()}>{current?'Сохранить':'Добавить'}</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>setEdit(null)}>Отмена</button>
   {!current&&<small>Здесь вы задаёте название для команды. Авторизация в мессенджере выполняется отдельно.</small>}
  </form>}
  {!data&&busy&&<p>Загрузка…</p>}
  {data&&!visible.length&&!edit&&<div className="card crm-channel-empty"><h3>{archive?'Архив пуст':'Добавьте первый канал'}</h3>
   {!archive&&<span>Укажите, например, «WhatsApp · Розница», чтобы менеджеры видели, откуда пришло сообщение.</span>}</div>}
  <div className="crm-channel-cards">{visible.map(a=>{
   const p=config.pipelines.find(x=>x.id===a.pipelineId)
   return <article key={a.id} className="card crm-channel-profile">
    <div className="crm-channel-bar"><h3>{a.label}</h3><span className="crm-channel-state" data-on={a.state==='connected'}>{status(a)}</span></div>
    <div><CrmSourceBadge source={a.channel}/> · {p?p.name+(p.archived?' (архив)':''):'Воронка не выбрана'}</div>
    {!archive&&a.draft&&<small>Сообщения пока не поступают. {p?'Осталось подключить аккаунт через сервис обмена сообщениями.':'Сначала выберите воронку для этого аккаунта.'}</small>}
    {!archive&&<>
     {!a.draft&&<><div className="crm-rule-pair"><small>Последнее входящее<br/>{time(a.lastIn)}</small><small>Последнее исходящее<br/>{time(a.lastOut)}</small></div>
     <div className="crm-channel-counts"><span>В очереди <b>{a.pending}</b></span><span>Отправка <b>{a.sending}</b></span><span>Ошибки <b>{a.failed}</b></span><span>Без подтверждения <b>{a.uncertain}</b></span></div></>}
    </>}
    <div className="crm-channel-bar">
     {!archive&&<>
      <button type="button" className={p?'secondary compact':'primary'} disabled={busy||!!edit} onClick={()=>automate(p&&!p.archived?p.id:'default',a.id)}>{p?'Настроить правила':'Выбрать воронку'}</button>
      <button type="button" className="secondary compact" disabled={busy||!!edit} onClick={()=>{setEdit(profile(a));requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.crm-channel-edit input')?.focus());setNotice('');setError('')}}>Переименовать</button>
      {!a.draft&&<button type="button" className="secondary compact" disabled={busy||!!edit} onClick={()=>setConfirm({...profile(a),mode:a.mode==='paused'?'enabled':'paused'})}>{a.mode==='paused'?'Возобновить':'Приостановить'}</button>}
     </>}
     {a.draft&&!a.pipelineId&&<button type="button" className="secondary compact" disabled={busy||!!edit} onClick={()=>void save({...profile(a),mode:archive?'enabled':'archived'})}>{archive?'Восстановить':'В архив'}</button>}
    </div>
   </article>
  })}</div>
  {data&&(data.issues.length>0||data.accounts.some(a=>!a.draft))&&!archive&&<section className="card crm-channel-issues">
   <div className="crm-channel-bar"><h3>Проблемы доставки</h3>
    <select aria-label="Аккаунт для проверки" disabled={busy} value={account} onChange={e=>void load(e.target.value)}><option value="">Все аккаунты</option>{visible.map(a=><option key={a.id} value={a.id}>{label(a.channel)} · {a.label}</option>)}</select>
   </div>
   {data.issues.map(i=><div className="crm-channel-issue" key={i.id}>
    <div><strong>{i.name} · {i.status==='uncertain'?'Нет подтверждения':'Ошибка отправки'}</strong>
     <small>{data.accounts.find(a=>a.id===i.accountId)?.label} · {time(i.occurredAt)} · Попыток {i.attempts}</small>
     {i.reason}</div>
    <button type="button" className="secondary compact" onClick={()=>open(i.conversationId)}>Открыть диалог</button>
   </div>)}
   {!data.issues.length&&<small>{offset?'Больше записей нет':'Ошибок доставки нет'}</small>}
   <div className="crm-channel-bar">{offset>0&&<button className="secondary compact" disabled={busy} onClick={()=>void load(account,Math.max(0,offset-30))}>Назад</button>}{data.hasMore&&<button className="secondary compact" disabled={busy} onClick={()=>void load(account,offset+30)}>Далее</button>}</div>
  </section>}
  <ActionConfirmationModal message={confirm?(confirm.mode==='paused'?'Приостановить приём и отправку сообщений? История сохранится.':'Возобновить работу канала? Сообщения в очереди смогут отправиться.'):null}
   onDecision={yes=>{if(yes&&confirm)void save(confirm);setConfirm(null)}}/>
 </section>
}

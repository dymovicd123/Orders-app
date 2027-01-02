import {CrmReplies} from './CrmReplies'
import {ReplyPreview,useReply,fitReply} from './CrmDrafts'
import {useEffect,useRef,useState} from 'react'
import {crmChannels,inboxStatusLabel,type InboxList,type InboxDetail,type InboxMessage,type InboxConversation} from '../../../shared/crm-inbox'
import type {CrmList} from '../../../shared/crm'
import {MediaPreview,MediaPicker,prepareMedia,uploadMedia} from './CrmMedia'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
const time=(s:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Almaty',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(s))
const label=(channel:string)=>crmChannels.find(c=>c[0]===channel)?.[1]||channel
const errorText=(e:unknown)=>e instanceof Error?e.message:'Не удалось загрузить переписки.'
const send=(body:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
async function api<T>(fetcher:Fetcher,path:string,init?:RequestInit):Promise<T>{const r=await fetcher('/api/crm/'+path,{cache:'no-store',...init}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'Не удалось выполнить запрос.');return d as T}
const mediaLabel={text:'Сообщение',image:'Фото',video:'Видео',audio:'Голосовое сообщение',document:'Документ',unsupported:'Неподдерживаемое сообщение'}
type Retry={fetcher:Fetcher;id:string;refresh:()=>Promise<void>}
function RetryDelivery({m,retry}:{m:InboxMessage;retry:Retry}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[queued,setQueued]=useState(false)
 async function submit(){
  if(busy||queued)return
  setBusy(true);setError('')
  try{
   await api(retry.fetcher,'inbox/'+encodeURIComponent(retry.id)+'/retry',send({id:m.id,attempts:m.attempts}))
   setQueued(true);await retry.refresh()
  }catch(e){setError(errorText(e))}finally{setBusy(false)}
 }
 return <>{queued?<small>Повтор в очереди</small>:<button className="secondary compact" type="button" disabled={busy} onClick={()=>void submit()}>Повторить отправку</button>}{error&&<small role="alert">{error}</small>}</>
}
export function CrmMessageBubble({message:m,onReply,retry}:{message:InboxMessage;retry?:Retry;onReply?:(m:InboxMessage)=>void}){
 return <div className={'crm-message '+(m.direction==='out'?'crm-message-out':'crm-message-in')}>{m.replyToId&&<small className="crm-reply-label">Ответ на сообщение</small>}{m.attachment?<MediaPreview file={m.attachment}/>:m.kind!=='text'&&<strong className="crm-media-placeholder">{mediaLabel[m.kind]} · вложение пока недоступно</strong>}{m.body&&<span>{m.body}</span>}<small>{time(m.occurredAt)}{m.direction==='out'?' · '+(m.origin==='provider'?'Из внешнего приложения':m.actorName||'CRM')+(inboxStatusLabel(m.status)?' · '+inboxStatusLabel(m.status):''):''}</small>{m.reason&&<small className="crm-delivery-error">{m.reason}</small>}{m.status==='failed'&&m.canRetry&&retry&&<RetryDelivery key={m.id+'-'+m.attempts} m={m} retry={retry}/>}{onReply&&['received','sent','delivered','read'].includes(m.status)&&<button type="button" className="crm-reply-button" onClick={()=>onReply(m)}>Ответить</button>}</div>
}
export function useCrmThread(fetcher:Fetcher,id:string,connected:boolean,onRead?:()=>void){
 const [data,setData]=useState<InboxDetail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 const sequence=useRef(0),readThrough=useRef(0),lock=useRef(false),onReadRef=useRef(onRead),loaded=useRef<InboxDetail|null>(null)
 onReadRef.current=onRead
 async function load(older=false,quiet=false){
  if(!id||lock.current)return
  const seq=++sequence.current;lock.current=true;if(!quiet)setLoading(true);setError('')
  try{
   const before=older?loaded.current?.messages[0]?.seq:null
   const d=await api<InboxDetail>(fetcher,'inbox/'+encodeURIComponent(id)+(before?'?before='+before:''))
   if(seq!==sequence.current)return
   const previous=loaded.current
   const combined=older||quiet&&previous?Array.from(new Map([...(previous?.messages||[]),...d.messages].map(m=>[m.id,m])).values()).sort((a,b)=>a.seq-b.seq):d.messages
   // A refreshed page can replace a superseded local echo; retain only older rows outside the refreshed range.
   const messages=quiet&&!older&&d.messages.length?combined.filter(m=>m.seq<d.messages[0].seq||d.messages.some(x=>x.id===m.id)):combined
   const next={...d,messages,hasMore:older?d.hasMore:quiet&&previous?previous.hasMore||d.hasMore:d.hasMore}
   loaded.current=next;setData(next)
   const through=Math.max(0,...d.messages.map(m=>m.seq))
   if(!older&&through>readThrough.current&&document.visibilityState==='visible'){
    await api(fetcher,'inbox/'+encodeURIComponent(id)+'/read',send({throughSeq:through}))
    if(seq===sequence.current){readThrough.current=through;setData(old=>old?{...old,conversation:{...old.conversation,unread:0}}:old);onReadRef.current?.()}
   }
  }catch(e){if(seq===sequence.current){setError(errorText(e));if(!older){setData(null);loaded.current=null}}}finally{if(seq===sequence.current){lock.current=false;setLoading(false)}}
 }
 useEffect(()=>{++sequence.current;lock.current=false;readThrough.current=0;loaded.current=null;setData(null);setError('');setLoading(false);if(id)void load();return()=>{++sequence.current;lock.current=false}},[fetcher,id])
 useEffect(()=>{if(!id||!connected)return;const t=setInterval(()=>{if(document.visibilityState==='visible')void load(false,true)},30000);return()=>clearInterval(t)},[fetcher,id,connected])
 return {data:data?.conversation.id===id?data:null,error,loading,refresh:()=>load(false,true),older:()=>load(true)}
}
export function CrmComposer({fetcher,conversation,onSent,replyTo,onClearReply,canSend=true}:{fetcher:Fetcher;conversation:InboxConversation;onSent:()=>void;replyTo:InboxMessage|null;onClearReply:()=>void;canSend?:boolean}){
 const [body,setBody]=useReply('thread.'+conversation.id),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const requestId=useRef(''),lock=useRef(false),uploadId=useRef('')
 const [mediaEnabled,setMediaEnabled]=useState(false),[file,setFile]=useState<File|null>(null),[preparing,setPreparing]=useState(false),[uploading,setUploading]=useState(false)
 useEffect(()=>{let alive=true;void api<{enabled:boolean}>(fetcher,'media/capability').then(d=>{if(alive)setMediaEnabled(!!d.enabled)}).catch(()=>{});return()=>{alive=false}},[fetcher])
 async function chooseFile(f:File|null){setError('');setPreparing(true);try{setFile(f?await prepareMedia(f):null);requestId.current='';uploadId.current=''}catch(e){setError(errorText(e))}finally{setPreparing(false)}}
 const connected=conversation.accountState==='connected'
 function change(v:string){setBody(v);requestId.current=''}
 useEffect(()=>{requestId.current=''},[replyTo?.id])
 async function submit(){if(lock.current||!canSend||!connected||preparing||(!body.trim()&&!file))return;lock.current=true;setBusy(true);setError('');const id=requestId.current||crypto.randomUUID();requestId.current=id;try{let attachmentId:string|undefined;if(file){if(!mediaEnabled)throw Error('Хранилище не подключено.');setUploading(true);uploadId.current = crypto.randomUUID();attachmentId=(await uploadMedia(fetcher,conversation.id,file,uploadId.current)).id;setUploading(false)}await api(fetcher,'inbox/'+encodeURIComponent(conversation.id)+'/messages',send({id,body,replyToId:replyTo?.id??null,...(attachmentId?{attachmentId}:{})}));change('');setFile(null);uploadId.current='';onClearReply();onSent()}catch(e){setError(errorText(e))}finally{lock.current=false;setUploading(false);setBusy(false)}}
 if(!canSend)return <div className="crm-channel-offline">Отправка сообщений ограничена администратором.</div>
 if(!connected)return <div className="crm-channel-offline">Канал не подключён. История доступна для просмотра.</div>
 return <div className="crm-live-composer">{replyTo&&<div className="crm-reply-draft"><span>Ответ: {replyTo.body||mediaLabel[replyTo.kind]}</span><button type="button" className="secondary compact" disabled={busy} onClick={onClearReply}>Отмена</button></div>}<div className="crm-write-tools"><CrmReplies text={body} change={change} disabled={busy}/>{error&&<p role="alert" className="error">{error}</p>}{mediaEnabled&&<MediaPicker file={file} disabled={busy||preparing} onFile={f=>void chooseFile(f)}/>}</div>{uploading&&<p role="status" className="crm-muted">Загрузка файла…</p>}<form className="crm-composer" onSubmit={e=>{e.preventDefault();void submit()}}><textarea ref={fitReply} onInput={e=>fitReply(e.currentTarget)} aria-label="Сообщение клиенту" rows={2} maxLength={3000} disabled={busy} placeholder="Сообщение…" value={body} onChange={e=>change(e.target.value)}/><button type="submit" className="primary" disabled={busy||preparing||(!body.trim()&&!file)}>Отправить</button></form></div>
}
function LinkDeal({fetcher,conversation,onLinked}:{fetcher:Fetcher;conversation:InboxConversation;onLinked:()=>void}){
 const [query,setQuery]=useState(''),[rows,setRows]=useState<CrmList['leads']>([]),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 useEffect(()=>{let alive=true;setSelected('');setRows([]);setError('');const t=setTimeout(()=>{if(query.trim().length>=2)void api<CrmList>(fetcher,'leads?status=all&q='+encodeURIComponent(query.trim())).then(d=>{if(alive)setRows(d.leads.slice(0,20))}).catch(e=>{if(alive)setError(errorText(e))})},250);return()=>{alive=false;clearTimeout(t)}},[query,fetcher])
 async function link(){setBusy(true);setError('');try{await api(fetcher,'inbox/'+conversation.id+'/lead',send({leadId:selected}));onLinked()}catch(e){setError(errorText(e))}finally{setBusy(false)}}
 return <div className="crm-link-deal"><strong>Связать с существующей сделкой</strong><input aria-label="Поиск сделки для диалога" placeholder="Имя или номер клиента" value={query} onChange={e=>setQuery(e.target.value)}/>{rows.length>0&&<select aria-label="Сделка для диалога" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите сделку</option>{rows.map(l=><option key={l.id} value={l.id}>{l.name} · {l.phone||'Без номера'}</option>)}</select>}{error&&<p className="error">{error}</p>}<button type="button" className="secondary compact" disabled={!selected||busy} onClick={()=>void link()}>Связать</button></div>
}
export function CrmLiveInbox({paused,channels,fetcher,isAdmin,open,initialUnassigned=false,initialConversationId='',canSend=true,renderDeal}:{paused:boolean;channels:()=>void;fetcher:Fetcher;isAdmin:boolean;open:(id:string,threadId:string)=>void;initialUnassigned?:boolean;initialConversationId?:string;canSend?:boolean;renderDeal:(id:string,threadId:string)=>import('react').ReactNode}){
 const [data,setData]=useState<InboxList|null>(null),[channel,setChannel]=useState(''),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[unread,setUnread]=useState(false),[unassigned,setUnassigned]=useState(initialUnassigned&&isAdmin),[selected,setSelected]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[replyTo,setReplyTo]=useState<InboxMessage|null>(null)
 const [account,setAccount]=useState('')
 const [showDeal,setShowDeal]=useState(false)
 const seq=useRef(0),latest=useRef<InboxList|null>(null),initialThread=useRef(initialConversationId)
 async function load(append=false,quiet=false){const token=++seq.current;if(!quiet)setLoading(true);setError('');try{const p=new URLSearchParams({...account?{account}:{},...channel?{channel}:{},...search?{q:search}:{},...unread?{unread:'1'}:{},...unassigned&&isAdmin?{unassigned:'1'}:{},...append?{offset:String(latest.current?.conversations.length||0)}:{}}),d=await api<InboxList>(fetcher,'inbox?'+p);if(token===seq.current){const next=append&&latest.current?{...d,conversations:[...latest.current.conversations,...d.conversations.filter(c=>!latest.current?.conversations.some(x=>x.id===c.id))]}:d;latest.current=next;setData(next)}}catch(e){if(token===seq.current){setError(errorText(e));setData(null);latest.current=null}}finally{if(token===seq.current)setLoading(false)}}
 useEffect(()=>{const t=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(t)},[query])
 useEffect(()=>{latest.current=null;setData(null);setSelected(initialThread.current);initialThread.current='';void load();return()=>{++seq.current}},[fetcher,account,channel,search,unread,unassigned,isAdmin])
 const connected=!!data?.accounts.some(a=>a.state==='connected')
 useEffect(()=>{if(paused||!connected)return;const t=setInterval(()=>{if(document.visibilityState==='visible')void load(false,true)},30000);return()=>clearInterval(t)},[paused,connected,fetcher,account,channel,search,unread,unassigned,isAdmin])
 const thread=useCrmThread(fetcher,selected,connected&&!paused,()=>{void load(false,true)})
 const wasPaused=useRef(false)
 useEffect(()=>{
   if(wasPaused.current&&!paused){void thread.refresh();void load(false,true)}
   wasPaused.current=paused
 },[paused])
 const active=thread.data?.conversation
 useEffect(()=>{setReplyTo(null);setShowDeal(false)},[selected])
 const messages=[...(thread.data?.messages||[])].sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)||a.seq-b.seq)
 const stream=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(stream.current)stream.current.scrollTop=stream.current.scrollHeight},[selected,messages.at(-1)?.id])
 return <section className={'crm-inbox crm-inbox-demo crm-inbox-live'+(selected?' crm-chat-open':'')+(active?.leadId&&showDeal?' crm-inbox-with-deal':'')}><div className="crm-conversations"><header><h3>Диалоги</h3><input aria-label="Поиск диалога" placeholder="Имя или сообщение" value={query} onChange={e=>setQuery(e.target.value)}/><div className="crm-inbox-tools"><button type="button" className={!unread?'primary compact':'secondary compact'} onClick={()=>setUnread(false)}>Все</button><button type="button" className={unread?'primary compact':'secondary compact'} onClick={()=>setUnread(true)}>Новые</button><button type="button" className="secondary compact" disabled={loading} onClick={()=>void load()}>Обновить</button></div><details className="crm-inbox-options" open={unassigned||undefined}><summary>Каналы и фильтры</summary><label>Канал<select value={channel} onChange={e=>{setAccount('');setChannel(e.target.value)}}><option value="">Все каналы</option>{crmChannels.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>{!!data?.accounts.length&&<label>Аккаунт<select value={account} onChange={e=>setAccount(e.target.value)}><option value="">Все аккаунты</option>{data.accounts.filter(a=>!channel||a.channel===channel).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>}{isAdmin&&<label className="crm-check"><input type="checkbox" checked={unassigned} onChange={e=>setUnassigned(e.target.checked)}/> Без ответственного</label>}<small>{crmChannels.map(([id,name])=>name+': '+(data?.accounts.some(a=>a.channel===id&&a.state==='connected')?'подключён':'не подключён')).join(' · ')}</small></details>{!connected&&!loading&&<small className="crm-channel-notice">Не подключён ни один канал</small>}{isAdmin&&<button type="button" className={connected?"secondary compact":"primary"} onClick={channels}>Каналы связи</button>}</header><div className="crm-conversation-list">{error&&<p role="alert" className="error">{error}</p>}{data?.conversations.map(c=><button type="button" key={c.id} className={'crm-conversation '+(selected===c.id?'is-selected':'')} onClick={()=>setSelected(c.id)}><span className="crm-avatar">{c.name.slice(0,1)}</span><span className="crm-conversation-copy"><strong>{c.name}</strong><small>{label(c.channel)} · {c.accountLabel} · {c.ownerName||'Не назначен'}</small><ReplyPreview id={'thread.'+c.id} preview={c.preview}/></span>{c.unread>0&&<b className="crm-unread">{c.unread}</b>}</button>)}{!data?.conversations.length&&!error&&<p className="crm-muted">{loading?'Загрузка…':'Нет переписок'}</p>}{data?.hasMore&&<button type="button" className="secondary" disabled={loading} onClick={()=>void load(true)}>Ещё диалоги</button>}</div></div>{selected?<div className="crm-chat-panel" aria-label="Переписка"><header className="crm-chat-header"><button className="secondary compact crm-mobile-chat-back" onClick={()=>setSelected('')}>← Диалоги</button><div><strong>{active?.name||'Диалог'}</strong>{active&&<small>{label(active.channel)} · {active.accountLabel}</small>}</div>{active?.leadId&&<><button className="secondary compact" aria-expanded={showDeal} onClick={()=>setShowDeal(v=>!v)}>Быстрые действия</button><button className="primary crm-full-deal-link" onClick={()=>{setShowDeal(false);open(active.leadId!,active.id)}}>Открыть сделку</button></>}<button aria-label="Обновить переписку" title="Обновить переписку" className="secondary compact crm-reload" disabled={thread.loading} onClick={()=>void thread.refresh()}>↻</button></header>{thread.error&&<p role="alert" className="error">{thread.error}</p>}{active&&<div className="crm-demo-chat">{isAdmin&&!active.leadId&&<LinkDeal fetcher={fetcher} conversation={active} onLinked={()=>{void thread.refresh();void load(false,true)}}/>}{thread.data?.hasMore&&<button className="secondary compact" disabled={thread.loading} onClick={()=>void thread.older()}>Более ранние сообщения</button>}<div ref={stream} className="crm-chat-stream">{messages.map(m=><CrmMessageBubble key={m.id} message={m} retry={canSend?{fetcher,id:active.id,refresh:thread.refresh}:undefined} onReply={canSend&&active.accountState==='connected'?setReplyTo:undefined}/>)}</div><CrmComposer canSend={canSend} key={active.id} fetcher={fetcher} conversation={active} replyTo={replyTo} onClearReply={()=>setReplyTo(null)} onSent={()=>{void thread.refresh();void load(false,true)}}/></div>}</div>:<div className="crm-chat-empty"><h3>{connected?'Выберите диалог':'Входящие сообщения'}</h3><p>{connected?'Откройте переписку с клиентом.':'После подключения каналов здесь будут отображаться диалоги с клиентами.'}</p></div>}{active?.leadId&&showDeal&&<aside className="crm-inbox-deal" aria-label="Сведения о клиенте"><button className="secondary compact" aria-label="Закрыть сведения" onClick={()=>setShowDeal(false)}>← К переписке</button>{renderDeal(active.leadId,active.id)}</aside>}</section>
}
export function useCrmLeadInbox(fetcher:Fetcher,leadId:string|null,preferredId:string){
 const [rows,setRows]=useState<InboxConversation[]>([]),[selected,setSelected]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let alive=true;setRows([]);setSelected('');setError('');if(leadId)void api<InboxList>(fetcher,'inbox?leadId='+encodeURIComponent(leadId)).then(d=>{if(alive){const matching=d.conversations.filter(row=>row.leadId===leadId)
   setRows(matching)
   const preferred=matching.find(row=>row.id===preferredId)
   setSelected(preferred?.id||(!preferredId&&matching.length===1?matching[0].id:''))
   if(preferredId&&!preferred)setError('Исходный диалог недоступен. Проверьте связь со сделкой.')}}).catch(e=>{if(alive)setError(errorText(e))});return()=>{alive=false}},[fetcher,leadId,preferredId])
 const visible=rows.filter(c=>c.leadId===leadId),active=visible.find(c=>c.id===selected),thread=useCrmThread(fetcher,active?.id||'',active?.accountState==='connected')
 return {rows:visible,selected:active?.id||'',setSelected,error:error||thread.error,thread}
}

import {CrmDealActions} from './CrmDealActions'
import {CrmSourceBadge,ThreadTime} from './CrmSourceBadge'
import {useChatScroll} from './useChatScroll'
import {CrmSettingsHome} from './CrmSettingsHome'
import {CrmImportPreview} from './CrmImportPreview'
import {CrmBulk} from './CrmBulk'
import {CrmChannels} from './CrmChannels'
import {CrmAutomation} from './CrmAutomation'
import {CrmContactMatches} from './CrmContactMatches'
import {CrmReplies} from './CrmReplies'
import {DealDetailsEditor,DealSummary,DealTags} from './CrmDealDetails'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'
import {CrmActor,createReplies,useReply,useCrmStore,ReplyPreview,fitReply} from './CrmDrafts'
import {CrmQuickDeal} from './CrmQuickDeal'
import {CrmAnalytics} from './CrmAnalytics'
import {CrmNotifications,CrmPermissions,useCrmNotifications,useCrmPermissions} from './CrmManagement'
import {hasCrmPermission,type CrmNotification} from '../../../shared/crm-management'
import {CrmPipelineSettings,useCrmPipeline} from './CrmPipelineSettings'
import {defaultPipeline,pipelineLabel,pipelineFor,stageColor,type PipelineConfig} from '../../../shared/crm-pipeline'
import {CrmDistribution} from './CrmDistribution'
import {CrmTasks} from './CrmTasks'
import {useEffect,useState,useMemo,useRef,type ReactNode} from 'react'
import {crmSources,crmSourceLabel,crmClosed,type CrmLead,type CrmStage,type CrmSource,type CrmList,type CrmDetail,type CrmOwner} from '../../../shared/crm'
import '../../styles/crm.css'
import '../../styles/crmWorkspace.css'
import '../../styles/crmOperations.css'
import {CrmStorage,StorageWarning,MediaPreview,MediaPicker,prepareMedia} from './CrmMedia'
import {CrmLiveInbox,CrmMessageBubble,CrmComposer,useCrmLeadInbox} from './CrmLiveInbox'
import type {InboxMessage} from '../../../shared/crm-inbox'
import {createCrmDemo,type CrmDemo,type DemoMessage} from './crmDemo'
import {CrmCustomers,CrmDealCustomerPanel,type CrmOrderSeed,type CrmOrderTarget} from './CrmCustomers'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
type Draft={autoRoute?:boolean}&Pick<CrmLead,'details'|'pipelineId'|'id'|'name'|'phone'|'source'|'stage'|'ownerId'|'subject'|'nextAction'|'dueDate'|'lossReason'|'revision'>
const fresh=():Draft=>({id:crypto.randomUUID(),name:'',phone:'',source:'manual',stage:'new',ownerId:null,subject:'',nextAction:'',dueDate:'',lossReason:'',revision:0})
const dateLabel=(s:string)=>s?s.split('-').reverse().join('.'):''
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const timeLabel=(s:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Almaty',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(s))
async function request<T>(apiFetch:Fetcher,path:string,init?:RequestInit):Promise<T>{const r=await apiFetch('/api/crm/'+path,{cache:'no-store',...init}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'Не удалось загрузить CRM.');return d as T}
const write=(method:string,body:unknown):RequestInit=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const textError=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить действие.'
function LeadFields({draft,change,owners,isAdmin,creating,config,matches}:{draft:Draft;change:(patch:Partial<Draft>)=>void;owners:CrmOwner[];isAdmin:boolean;creating:boolean;config:PipelineConfig;matches?:ReactNode}){
 const p=pipelineFor(config,draft.pipelineId)
 const pipelineStages=p.stages.filter(([id])=>!p.hidden.includes(id)||draft.stage===id)
 return <div className="crm-fields">
 <label>Имя / обращение<input required maxLength={160} value={draft.name} onChange={e=>change({name:e.target.value})} placeholder="Имя клиента"/></label>
 <label>Телефон / контакт<input maxLength={80} value={draft.phone} onChange={e=>change({phone:e.target.value})} placeholder="+7… или @username"/></label>
 {matches}
 <label>Источник<select value={draft.source} onChange={e=>change({source:e.target.value as CrmSource})}>{crmSources.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 {isAdmin&&<label>Ответственный<select value={creating&&draft.autoRoute?'auto':draft.ownerId??''} onChange={e=>change({autoRoute:e.target.value==='auto',ownerId:e.target.value&&e.target.value!=='auto'?Number(e.target.value):null})}>{creating&&draft.autoRoute!==undefined&&<option value="auto">По правилам воронки</option>}<option value="">Не назначен</option>{draft.ownerId&&!owners.some(o=>o.id===draft.ownerId)&&<option value={draft.ownerId}>Прежний ответственный</option>}{owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
 {config.pipelines.length>1&&<label>Воронка<select aria-label="Воронка сделки" value={p.id} onChange={e=>change({pipelineId:e.target.value,stage:crmClosed(draft.stage)?draft.stage:'new'})}>{config.pipelines.filter(row=>!row.archived||row.id===p.id).map(row=><option key={row.id} value={row.id}>{row.name}{row.archived?' · Архив':''}</option>)}</select></label>}
 {!creating&&<label>Этап<select disabled={p.archived} aria-label="Этап сделки"  value={draft.stage} onChange={e=>change({stage:e.target.value as CrmStage})}>{pipelineStages.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}
 <label className="crm-span">Что интересует<input maxLength={250} value={draft.subject} onChange={e=>change({subject:e.target.value})} placeholder="Модель, размер, вопрос…"/></label>
 {!crmClosed(draft.stage)&&<><label>Следующее действие<input maxLength={250} value={draft.nextAction} onChange={e=>change({nextAction:e.target.value})} placeholder="Перезвонить, уточнить размер…"/></label><label>Дата контакта<input type="date" value={draft.dueDate} onChange={e=>change({dueDate:e.target.value})}/></label></>}
 <DealDetailsEditor details={draft.details} change={details=>change({details})}/>
 {draft.stage==='lost'&&<label className="crm-span">Причина закрытия<input required maxLength={250} value={draft.lossReason} onChange={e=>change({lossReason:e.target.value})}/></label>}
 </div>
}
function NavIcon({name}:{name:string}){const paths:Record<string,string>={message:'M4 4h16v12H9l-5 4V4Z',board:'M4 4h5v16H4z M10 4h5v10h-5z M16 4h4v13h-4z',task:'M5 4h14v16H5z M8 9l2 2 4-4 M8 15h8',people:'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 21v-2a8 8 0 0 1 16 0v2',chart:'M4 20V4 M4 20h16 M8 16v-5 M12 16V7 M16 16v-8 M20 16V4',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2',bell:'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5l-2 4Z M10 20h4'};return <svg className="crm-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]||paths.message}/></svg>}
type WorkspaceProps={actorId?:number;apiFetch:Fetcher;isAdmin:boolean;userName?:string;accountControls?:ReactNode;initialLeadId?:string|null;onInitialLeadOpened?:()=>void;onCreateOrder?:(seed:CrmOrderSeed)=>void;onOpenOrder?:(order:CrmOrderTarget)=>void}
export function CrmSection(props:WorkspaceProps){
 const [demo,setDemo]=useState<CrmDemo|null>(null)
 useEffect(()=>()=>demo?.dispose(),[demo])
 const replies=useMemo(createReplies,[props.actorId,demo])
 const enterDemo=()=>setDemo(createCrmDemo())
 return <CrmActor.Provider value={{userId:props.actorId||0,demo:!!demo,replies}}><CrmWorkspace key={String(props.actorId)+(demo?'demo':'live')} {...props} apiFetch={demo?demo.fetcher:props.apiFetch} isAdmin={demo?true:props.isAdmin} demo={demo} onDemo={enterDemo} onExitDemo={()=>setDemo(null)}/></CrmActor.Provider>
}
function DemoChat({demo,id,onChange}:{demo:CrmDemo;id:string;onChange?:()=>void}){
 const [message,setMessage]=useReply('thread.'+id),[version,setVersion]=useState(0),[file,setFile]=useState<File|null>(null),[mediaError,setMediaError]=useState(''),[preparing,setPreparing]=useState(false)
 const end=useRef<HTMLDivElement>(null)
 const messages=demo.messages(id)
 useEffect(()=>{setFile(null);setMediaError('');demo.markRead(id);onChange?.()},[demo,id])
 useEffect(()=>{end.current?.scrollIntoView({block:'nearest'})},[id,version])
 function send(){if(preparing)return;if(demo.send(id,message,file)){setMessage('');setFile(null);setMediaError('');setVersion(v=>v+1);onChange?.()}else if(file)setMediaError('Недостаточно места в демонстрационном хранилище.')}
 async function choose(f:File|null){setPreparing(true);setMediaError('');try{setFile(f?await prepareMedia(f):null)}catch(e){setMediaError(textError(e))}finally{setPreparing(false)}}
 return <div className="crm-demo-chat"><div className="crm-chat-stream">{messages.length===0?<p className="crm-muted">Нет сообщений в демонстрационном диалоге.</p>:messages.map(m=><MessageBubble key={m.id} message={m}/>)}<div ref={end}/></div>{messages.length>0&&<><div className="crm-write-tools"><CrmReplies text={message} change={setMessage} disabled={preparing}/><MediaPicker file={file} disabled={preparing} onFile={f=>void choose(f)}/></div>{mediaError&&<p role="alert" className="error">{mediaError}</p>}<form className="crm-composer" onSubmit={e=>{e.preventDefault();send()}}><textarea ref={fitReply} onInput={e=>fitReply(e.currentTarget)} rows={2} aria-label="Тестовое сообщение" placeholder="Написать тестовое сообщение…" maxLength={3000} value={message} onChange={e=>setMessage(e.target.value)}/><button className="primary" disabled={preparing||(!message.trim()&&!file)}>Отправить в демо</button></form></>}</div>
}
function MessageBubble({message:m}:{message:DemoMessage}){return <div className={'crm-message '+(m.direction==='out'?'crm-message-out':'crm-message-in')}>{m.attachment&&<MediaPreview file={m.attachment} url={m.attachmentUrl}/>}<span>{m.body}</span><small>{timeLabel(m.createdAt)}{m.direction==='out'?' · Демо':''}</small></div>}
function DemoInbox({demo,open,initialUnassigned=false,renderDeal}:{demo:CrmDemo;open:(id:string)=>void;initialUnassigned?:boolean;renderDeal:(id:string)=>ReactNode}){
 const [selected,setSelected]=useState(''),[query,setQuery]=useState(''),[channel,setChannel]=useState(''),[unread,setUnread]=useState(false),[unassigned,setUnassigned]=useState(initialUnassigned),[showDeal,setShowDeal]=useState(false),[,refresh]=useState(0)
 const all=demo.conversations(),rows=all.filter(c=>(!channel||c.lead.source===channel)&&(!unread||c.unread>0)&&(!unassigned||c.lead.ownerId===null&&!crmClosed(c.lead.stage))&&(!query||[c.lead.name,c.lead.subject,...c.messages.map(m=>m.body)].join(' ').toLowerCase().includes(query.toLowerCase())))
 const active=all.find(c=>c.leadId===selected)
 return <section className={'crm-inbox crm-inbox-demo'+(active?' crm-chat-open':'')+(active&&showDeal?' crm-inbox-with-deal':'')}><div className="crm-conversations"><header><h3>Диалоги <small>{rows.length}</small></h3><input aria-label="Поиск диалога" placeholder="Поиск по сообщениям" value={query} onChange={e=>setQuery(e.target.value)}/><div className="crm-inbox-tools"><button type="button" className={!unread?'primary compact':'secondary compact'} onClick={()=>setUnread(false)}>Все</button><button type="button" className={unread?'primary compact':'secondary compact'} onClick={()=>setUnread(true)}>Новые</button></div><details className="crm-inbox-options" open={unassigned||undefined}><summary>Фильтры каналов</summary><label>Канал<select value={channel} onChange={e=>{setChannel(e.target.value);setSelected('')}}>{[['','Все каналы'],['whatsapp','WhatsApp'],['instagram','Instagram'],['telegram','Telegram']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label className="crm-check"><input type="checkbox" checked={unassigned} onChange={e=>{setUnassigned(e.target.checked);setSelected('')}}/> Без ответственного</label></details></header><div className="crm-conversation-list">{rows.map(c=><button key={c.leadId} className={'crm-conversation '+(selected===c.leadId?'is-selected':'')} onClick={()=>{setSelected(c.leadId);setShowDeal(false);demo.markRead(c.leadId);refresh(n=>n+1)}}><span className="crm-avatar">{c.lead.name.slice(0,1)}</span><span className="crm-conversation-copy"><strong>{c.lead.name}<ThreadTime at={c.messages.at(-1)?.createdAt}/></strong><small><CrmSourceBadge source={c.lead.source}/> · {c.lead.ownerName||'Не назначен'}</small><ReplyPreview id={'thread.'+c.leadId} preview={c.messages.at(-1)?.body}/></span>{c.unread>0&&<b className="crm-unread">{c.unread}</b>}</button>)}{!rows.length&&<p className="crm-muted">Нет диалогов по фильтру.</p>}</div></div>{active?<div className="crm-chat-panel" aria-label="Переписка"><header className="crm-chat-header"><button className="secondary compact crm-mobile-chat-back" onClick={()=>setSelected('')}>← Диалоги</button><div><strong>{active.lead.name}</strong><small><CrmSourceBadge source={active.lead.source}/> · Демо</small></div><button className="secondary compact" aria-expanded={showDeal} onClick={()=>setShowDeal(v=>!v)}>Быстрые действия</button><button className="primary crm-full-deal-link" onClick={()=>{setShowDeal(false);open(active.leadId)}}>Открыть сделку</button></header><DemoChat key={active.leadId} demo={demo} id={active.leadId} onChange={()=>refresh(n=>n+1)}/></div>:<div className="crm-chat-empty"><h3>Выберите диалог</h3><p>Здесь отображается демонстрационная переписка.</p></div>}{active&&showDeal&&<aside className="crm-inbox-deal" aria-label="Сведения о клиенте"><button className="secondary compact" aria-label="Закрыть сведения" onClick={()=>setShowDeal(false)}>← К переписке</button>{renderDeal(active.leadId)}</aside>}</section>
}
function CrmWorkspace({apiFetch,isAdmin,userName='',accountControls,initialLeadId,onInitialLeadOpened,onCreateOrder,onOpenOrder,demo,onDemo,onExitDemo}:WorkspaceProps&{demo:CrmDemo|null;onDemo:()=>void;onExitDemo:()=>void}){
 const [tag,setTag]=useState(''),[tagQuery,setTagQuery]=useState('')
 useEffect(()=>{const t=setTimeout(()=>setTagQuery(tag.trim()),230);return()=>clearTimeout(t)},[tag])
 const pendingLead=useRef<Draft|null>(null)
 const [mobileMore,setMobileMore]=useState(false)
 const [leaveDeal,setLeaveDeal]=useState<(()=>void)|null>(null)
 const [resetDraft,setResetDraft]=useState(false)
 const [discardLeadId,setDiscardLeadId]=useState<string|null>(null)
 const [profileOpen,setProfileOpen]=useState(false),[timelineMode,setTimelineMode]=useState<'chat'|'notes'|'all'>('chat')
 const [editingLead,setEditingLead]=useState(false),[showTasks,setShowTasks]=useState(false),[showFilters,setShowFilters]=useState(false),[taskTab,setTaskTab]=useState<'tasks'|'contacts'>('tasks')
 const [demoVersion,setDemoVersion]=useState(0),[demoFile,setDemoFile]=useState<File|null>(null),[demoPreparing,setDemoPreparing]=useState(false),[demoMediaError,setDemoMediaError]=useState('')
 async function chooseDemo(f:File|null){setDemoPreparing(true);setDemoMediaError('');try{setDemoFile(f?await prepareMedia(f):null)}catch(e){setDemoMediaError(textError(e))}finally{setDemoPreparing(false)}}

 const permissions=useCrmPermissions(apiFetch,isAdmin),notifications=useCrmNotifications(apiFetch,!!demo)
 const canCreate=hasCrmPermission(permissions.mask,'create'),canEdit=hasCrmPermission(permissions.mask,'edit'),canNote=hasCrmPermission(permissions.mask,'notes'),canTask=hasCrmPermission(permissions.mask,'tasks'),canSend=hasCrmPermission(permissions.mask,'send')
 const [bulk,setBulk]=useState(false),[bulkNotice,setBulkNotice]=useState('')
 const [initialThread,setInitialThread]=useState('')
 const [channelSetup,setChannelSetup]=useState('')
 const [createPipeline,setCreatePipeline]=useState(false)
 const pipeline=useCrmPipeline(apiFetch)
 const config=pipeline.config??defaultPipeline()
 const [pipelineId,setPipelineId]=useState('default'),[stageFilter,setStageFilter]=useState('')
 const active=pipelineFor(config,pipelineId)
 const pipelineStages=active.stages
 const stageLabel=(id:CrmStage,pid?:string)=>pipelineLabel(pipelineFor(config,pid).stages,id)
 const positionLabel=(id:CrmStage,pid?:string)=>(config.pipelines.length>1?pipelineFor(config,pid).name+' · ':'')+stageLabel(id,pid)
 const [inboxUnassigned,setInboxUnassigned]=useState(false)
 const [view,setView]=useState<'pipeline'|'inbox'|'tasks'|'customers'|'storage'|'distribution'|'notifications'|'permissions'|'analytics'|'settings'|'channels'|'automation'|'amoPreview'|'pipelineSettings'>('pipeline'),[layout,setLayout]=useState<'board'|'list'>(()=>typeof window!=='undefined'&&window.matchMedia('(max-width: 820px)').matches?'list':'board'),[status,setStatus]=useState('active'),[source,setSource]=useState(''),[owner,setOwner]=useState(''),[task,setTask]=useState('today'),[query,setQuery]=useState(''),[search,setSearch]=useState('')
 const [data,setData]=useState<CrmList|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0)
 const [detail,setDetail]=useState<CrmDetail|null>(null),[draft,setDraft]=useState<Draft|null>(null),[creating,setCreating]=useState(false),[note,setNote]=useState(''),[noteId,setNoteId]=useState(''),[busy,setBusy]=useState(false),[detailError,setDetailError]=useState(''),[detailLoading,setDetailLoading]=useState(false)
 const store=useCrmStore()
 const [demoMessage,setDemoMessage]=useReply(detail?'thread.'+detail.lead.id:'')
 const [originThread,setOriginThread]=useState('')
 const liveInbox=useCrmLeadInbox(apiFetch,!demo&&detail?detail.lead.id:null,originThread)
 function openFromChat(id:string,threadId:string){
   setOriginThread(threadId)
   void open(id)
 }
 const [liveReply,setLiveReply]=useState<InboxMessage|null>(null)
 useEffect(()=>setLiveReply(null),[liveInbox.selected,detail?.lead.id])
 const [dragged,setDragged]=useState<string|null>(null),[drop,setDrop]=useState<CrmStage|null>(null)
 const detailRef=useRef<HTMLElement>(null),detailSeq=useRef(0),listSeq=useRef(0),lock=useRef(false)
 useEffect(()=>{
  if (!draft && !detailLoading) return
  if (!window.matchMedia('(max-width:820px)').matches) {
    detailRef.current?.scrollIntoView({block:'nearest'})
    return
  }
  const frame=requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'instant'}))
  return ()=>cancelAnimationFrame(frame)
 },[creating,detail?.lead.id,detailLoading])
 useEffect(()=>{
  if(!showTasks&&!editingLead)return
  const frame=requestAnimationFrame(()=>{
    const control=detailRef.current?.querySelector(editingLead ? '.crm-editing' : '.crm-deal-task-toggle')
    if(window.matchMedia('(max-width:820px)').matches)control?.scrollIntoView({block:'start'})
    else if(editingLead){const pane=detailRef.current?.querySelector('.crm-editing');if(pane)pane.scrollTop=0}
    else control?.scrollIntoView({block:'nearest'})
  })
  return ()=>cancelAnimationFrame(frame)
 },[editingLead,showTasks])
 useEffect(()=>{const t=setTimeout(()=>setSearch(query.trim()),250);return()=>clearTimeout(t)},[query])
 useEffect(()=>{setBulkNotice('');setBulk(false)},[view,pipelineId,status,stageFilter,source,owner,search,tagQuery])
 const params=()=>new URLSearchParams({...(view==='pipeline'?{pipeline:active.id,...(tagQuery?{tag:tagQuery}:{}),...(stageFilter?{stage:stageFilter}:{})}:{}),status:view==='tasks'?'active':status,...(source?{source}:{}),...(owner&&isAdmin?{owner}:{}),...(view==='tasks'?{task}:{}),...(search?{q:search}:{})})
 async function load(append=false){const seq=++listSeq.current;setLoading(true);setError('');try{const p=params();if(append&&data)p.set('offset',String(data.leads.length));const next=await request<CrmList>(apiFetch,'leads?'+p);if(seq===listSeq.current)setData(old=>append&&old?{...next,leads:[...old.leads,...next.leads.filter(l=>!old.leads.some(x=>x.id===l.id))]}:next)}catch(e){if(seq===listSeq.current)setError(textError(e))}finally{if(seq===listSeq.current)setLoading(false)}}
 useEffect(()=>{if(view==='inbox'||view==='customers'||view==='storage'||view==='distribution'||view==='notifications'||view==='permissions'||view==='analytics'||view==='settings'||view==='channels'||view==='automation'||view==='amoPreview'||view==='pipelineSettings'){++listSeq.current;return}setData(null);void load();return()=>{++listSeq.current}},[apiFetch,view,active.id,tagQuery,stageFilter,status,source,owner,task,search,reload])
 const refresh=()=>setReload(n=>n+1)
 function openNotification(n:CrmNotification){close();if(n.conversationId&&!demo){setInboxUnassigned(false);setInitialThread(n.conversationId);setView('inbox')}else if(n.leadId){setView('pipeline');void open(n.leadId);if(n.kind==='task')setShowTasks(true)}else setView('inbox')}
 function close(){setOriginThread('');setEditingLead(false);setShowTasks(false);setDemoFile(null);setDemoMediaError('');setTimelineMode('chat');++detailSeq.current;setDetail(null);setDraft(null);setCreating(false);setNote('');setNoteId('');setDetailError('');setDetailLoading(false)}
 async function open(id:string){setEditingLead(false);setShowTasks(false);setDemoFile(null);setDemoMediaError('');setTimelineMode('chat');demo?.markRead(id);const seq=++detailSeq.current;setDraft(null);setCreating(false);setDetail(null);setNote('');setNoteId('');setDetailError('');setDetailLoading(true);try{const next=await request<CrmDetail>(apiFetch,'leads/'+id);if(seq===detailSeq.current){setDetail(next);setDraft(next.lead);if(!window.matchMedia('(max-width:820px)').matches)detailRef.current?.scrollIntoView({block:'nearest'})}}catch(e){if(seq===detailSeq.current)setDetailError(textError(e))}finally{if(seq===detailSeq.current)setDetailLoading(false)}}
 useEffect(()=>{if(initialLeadId&&!demo){void open(initialLeadId);onInitialLeadOpened?.()}},[initialLeadId,demo])
 function create(){if(!canCreate)return;close();setCreating(true);setEditingLead(true);setDraft(pendingLead.current||store.get<Draft>("new-lead")||{...fresh(),autoRoute:demo?undefined:true,pipelineId:active.archived?"default":active.id})}
 const change=(patch:Partial<Draft>)=>{
   if(!draft)return
   const next={...draft,...patch}
   setDraft(next)
   if(creating){pendingLead.current=next;store.put('new-lead',next)}
 }
 async function save(){if(!draft||lock.current||(creating?!canCreate:!canEdit))return;const seq=detailSeq.current;lock.current=true;setBusy(true);setDetailError('');try{const next=await request<{lead:CrmLead}>(apiFetch,creating?'leads':'leads/'+draft.id,write(creating?'POST':'PATCH',editingLead?draft:{revision:draft.revision,stage:draft.stage,lossReason:draft.lossReason,...(isAdmin?{ownerId:draft.ownerId}:{})}));if(creating){pendingLead.current=null;store.put('new-lead',null)}if(view==='pipeline'&&(creating||next.lead.pipelineId!==detail?.lead.pipelineId)){setPipelineId(next.lead.pipelineId??'default');setStageFilter('');if(creating)setStatus('active')}
 refresh()
 if(seq!==detailSeq.current)return
 if(creating)await open(next.lead.id)
 else{
   setDraft(next.lead);setEditingLead(false)
   setDetail(d=>d?{...d,lead:next.lead}:d)
   const updated=await request<CrmDetail>(apiFetch,'leads/'+next.lead.id)
   if(seq===detailSeq.current){setDetail(updated);setDraft(updated.lead)}
 }}catch(e){if(seq===detailSeq.current)setDetailError(textError(e))}finally{lock.current=false;setBusy(false)}}
 async function addNote(){if(!canNote||!detail||!note.trim()||lock.current)return;lock.current=true;setBusy(true);setDetailError('');const id=noteId||crypto.randomUUID();setNoteId(id);try{await request(apiFetch,'leads/'+detail.lead.id+'/notes',write('POST',{id,body:note}));setNote('');setNoteId('');const next=await request<CrmDetail>(apiFetch,'leads/'+detail.lead.id);setDetail(next)}catch(e){setDetailError(textError(e))}finally{lock.current=false;setBusy(false)}}
 async function move(id:string,stage:CrmStage){if(!canEdit||active.archived||active.hidden.includes(stage))return;const lead=data?.leads.find(l=>l.id===id);if(!lead||lead.stage===stage||lock.current)return;if(stage==='lost'){await open(id);setEditingLead(true);setDraft(d=>d?{...d,stage}:d);return}lock.current=true;setBusy(true);setError('');try{await request(apiFetch,'leads/'+id,write('PATCH',{revision:lead.revision,stage}));if(detail?.lead.id===id)await open(id);refresh()}catch(e){refresh();void pipeline.reload();setError(textError(e))}finally{lock.current=false;setBusy(false)}}
 async function moreEvents(){if(!detail||lock.current)return;const id=detail.lead.id,seq=detailSeq.current;lock.current=true;setBusy(true);try{const next=await request<CrmDetail>(apiFetch,'leads/'+id+'?offset='+detail.events.length);if(seq===detailSeq.current)setDetail(d=>d?{...d,events:[...d.events,...next.events.filter(e=>!d.events.some(x=>x.id===e.id))],hasMore:next.hasMore}:d)}catch(e){setDetailError(textError(e))}finally{lock.current=false;setBusy(false)}}
 const stages=pipelineStages.filter(([id])=>(!active.hidden.includes(id)||data?.counts[id])&&(!stageFilter||id===stageFilter)).filter(([id])=>view==='tasks'?!crmClosed(id):status==='active'?!crmClosed(id):status==='closed'?crmClosed(id):true)
 const due=(l:CrmLead)=>!crmClosed(l.stage)&&l.dueDate
 const leadCard=(l:CrmLead)=><button type="button" className={'crm-lead '+(detail?.lead.id===l.id?'crm-selected':'')} key={l.id} disabled={busy} draggable={status!=='archived'&&!busy&&canEdit&&!active.archived} onDragStart={e=>{e.dataTransfer.setData('text/plain',l.id);e.dataTransfer.effectAllowed='move';setDragged(l.id)}} onDragEnd={()=>{setDragged(null);setDrop(null)}} onClick={()=>void open(l.id)}><span className="crm-lead-top"><strong>{l.name}</strong><small className="crm-source"><CrmSourceBadge source={l.source}/></small></span>{l.subject&&<span className="crm-subject">{l.subject}</span>}<DealTags details={l.details}/><span className="crm-lead-footer"><small>{l.ownerName||'Не назначен'}</small>{due(l)&&<small className={l.dueDate<today()?'crm-overdue':'crm-due'}>{l.dueDate<today()?'Просрочено':l.dueDate===today()?'Сегодня':dateLabel(l.dueDate)}</small>}</span>{l.nextAction&& !crmClosed(l.stage)&&<small className="crm-lead-next">{l.nextAction}</small>}</button>
 const [staff,setStaff]=useState<CrmOwner[]>([])
 const [staffError,setStaffError]=useState('')
 const [staffRetry,retryStaff]=useState(0)
 const needsStaff=isAdmin&&!!detail&&!data?.owners.length
 useEffect(()=>{
   if(!needsStaff)return
   let live=true
   setStaffError('');setStaff([])
   request<CrmList>(apiFetch,'leads?status=active').then(d=>{if(live)setStaff(d.owners)})
    .catch(()=>{if(live)setStaffError('Список менеджеров недоступен.')})
   return ()=>{live=false}
 },[apiFetch,needsStaff,staffRetry])
 const owners=data?.owners.length?data.owners:staff
 const focused=Boolean(draft||detailLoading||detailError)
 const currentIndex=detail&&view==='pipeline'?data?.leads.findIndex(l=>l.id===detail.lead.id)??-1:-1
 const eventRows=detail?.events.filter(e=>timelineMode==='all'||timelineMode==='notes'&&e.kind==='note')||[]
 const demoMessages=demo&&detail&&timelineMode!=='notes'?demo.messages(detail.lead.id):[]
 const liveMessages=!demo&&timelineMode!=='notes'&&liveInbox.thread.data?.conversation.leadId===detail?.lead.id?liveInbox.thread.data?.messages||[]:[]
 const timeline=[...eventRows.map(e=>({kind:'event' as const,at:e.createdAt,e})),...demoMessages.map(m=>({kind:'message' as const,at:m.createdAt,m})),...liveMessages.map(m=>({kind:'liveMessage' as const,at:m.occurredAt,m}))].sort((a,b)=>a.at.localeCompare(b.at))
 const last=timeline.at(-1)
 const chatScroll=useChatScroll(timelineMode==='chat'?(demo?detail?.lead.id||'':liveInbox.selected):'',last&&last.kind!=='event'?last.m:undefined)
 const navigate=(id:typeof view,newFlow=false)=>leave(()=>{setChannelSetup('');setCreatePipeline(newFlow);setMobileMore(false);close();setInboxUnassigned(false);setInitialThread('');setShowFilters(false);setView(id);if(id==='notifications')void notifications.load()})
 const renderDeal=(id:string,threadId=id)=><CrmQuickDeal key={id} id={id} fetcher={apiFetch} demo={demo} config={config} canEdit={canEdit} canTask={canTask} onCreateOrder={onCreateOrder} onOpenOrder={onOpenOrder} onChanged={()=>{refresh();void notifications.load()}} open={id=>openFromChat(id,threadId)}/>
 const settingsActive=['settings','channels','automation','amoPreview','permissions','storage','pipelineSettings'].includes(view)
 const dirty=!!detail&&!!draft&&(JSON.stringify(draft.details)!==JSON.stringify(detail.lead.details)||(['pipelineId','name','phone','stage','ownerId','subject','nextAction','dueDate','source','lossReason'] as const).some(k=>draft[k]!==detail.lead[k]))
 function leave(action:()=>void){
   if((dirty&&!creating)||note.trim())setLeaveDeal(()=>action)
   else action()
 }
 const title=view==='amoPreview'?'Импорт':view==='channels'?'Каналы связи':view==='automation'?'Автоматизация':view==='pipeline'?'Сделки':view==='inbox'?'Сообщения':view==='tasks'?'Задачи':view==='customers'?'Клиенты':view==='analytics'?'Аналитика':view==='distribution'?'Распределение сделок':view==='notifications'?'Уведомления':view==='permissions'?'Права CRM':view==='storage'?'Хранилище':view==='pipelineSettings'?'Воронки и этапы':'Настройки'
 void demoVersion
 return <main className="crm-shell" data-workspace="crm" data-view={view} data-demo={demo?'true':'false'}>
 <aside className="crm-sidebar"><div className="crm-brand"><span className="crm-brand-mark">C</span><div><strong>CRM</strong><small>Работа с клиентами</small></div></div>
 <a className="crm-switch" href="#orders"><span aria-hidden="true">←</span> Система заказов</a>
 <nav className={'crm-nav'+(mobileMore?' crm-mobile-more-open':'')} aria-label="Разделы CRM">{([['inbox','Сообщения','message'],['pipeline','Сделки','board'],['tasks','Задачи','task'],['customers','Клиенты','people'],['analytics','Аналитика','chart']] as const).map(([id,label,icon])=><button type="button" key={id} className={view===id||id==='pipeline'&&view==='distribution'?'crm-nav-active':'secondary'} aria-label={label} aria-pressed={view===id||id==='pipeline'&&view==='distribution'} disabled={busy} onClick={()=>navigate(id)}><NavIcon name={icon}/><span className="crm-nav-label">{label}</span></button>)}{isAdmin&&<button type="button" className={settingsActive?'crm-nav-active':'secondary'} aria-label="Настройки CRM" aria-pressed={settingsActive} disabled={busy} onClick={()=>navigate('settings')}><NavIcon name="settings"/><span className="crm-nav-label">Настройки</span></button>}<button type="button" className="crm-mobile-more secondary" aria-label="Другие разделы CRM" aria-expanded={mobileMore} onClick={()=>setMobileMore(v=>!v)}><NavIcon name="settings"/><span className="crm-nav-label">Ещё</span></button></nav>
 <div className={'crm-sidebar-bottom'+(mobileMore?' crm-mobile-more-open':'')}>{isAdmin&&<StorageWarning fetcher={apiFetch} demo={demo?.storage} onOpen={()=>navigate('storage')}/>}<button type="button" className="crm-demo-toggle" disabled={busy} onClick={demo?onExitDemo:onDemo}>{demo?'Выйти из демо':'Демо-режим'}</button>{userName&&<button className="crm-profile" onClick={()=>setProfileOpen(v=>!v)} aria-expanded={profileOpen}><span className="crm-avatar">{userName.slice(0,1)}</span><span>{userName}</span><span>⌄</span></button>}{accountControls&&profileOpen&&<div className="crm-account-controls">{accountControls}</div>}</div></aside>
 <section className={'crm-workspace'+(focused?' crm-focused':'')}>
 {demo&&<div className="crm-demo-banner"><strong>Демо</strong><span>Вымышленные данные · сообщения не отправляются</span><button className="secondary compact" disabled={busy} onClick={onExitDemo}>Завершить демо</button></div>}
 <header className="crm-top"><div className="crm-page-title">{settingsActive&&view!=='settings'&&<button type="button" className="secondary compact" onClick={()=>navigate(channelSetup?'channels':'settings')}>{channelSetup?'← Каналы связи':'← Настройки'}</button>}{view==='distribution'&&!focused&&<button className="secondary compact" onClick={()=>navigate('pipeline')}>← Сделки</button>}<h1>{focused?(creating?'Новая сделка':detail?.lead.name||'Сделка'):title}</h1></div><div className="crm-top-actions">{view==='pipeline'&&!focused&&isAdmin&&<button type="button" className="secondary crm-route-link" onClick={()=>navigate('distribution')}><NavIcon name="people"/>Распределение сделок</button>}{view==='pipeline'&&!focused&&canCreate&&<button className="primary" disabled={busy||loading||!data||active.archived||!pipeline.config} onClick={create}>{pendingLead.current||store.get('new-lead')?'Продолжить создание':'+ Новая сделка'}</button>}{focused&&<div className="crm-detail-nav">{currentIndex>=0&&data&&<><button className="secondary compact" aria-label="Предыдущая сделка" disabled={busy||currentIndex===0} onClick={()=>leave(()=>void open(data.leads[currentIndex-1].id))}>←</button><span>{currentIndex+1} / {data.leads.length}</span><button className="secondary compact" aria-label="Следующая сделка" disabled={busy||currentIndex===data.leads.length-1} onClick={()=>leave(()=>void open(data.leads[currentIndex+1].id))}>→</button></>}<button className="secondary" disabled={busy} onClick={()=>leave(close)}>{view==='distribution'?'← К распределению':view==='analytics'?'← К отчёту':view==='inbox'?'← К переписке':view==='customers'?'← К клиенту':view==='tasks'?'← К задачам':'← К сделкам'}</button></div>}<button type="button" className="secondary crm-bell" aria-label="Уведомления" title="Уведомления" disabled={busy} onClick={()=>navigate('notifications')}><NavIcon name="bell"/>{!!notifications.data?.unread&&<b className="crm-unread">{notifications.data.unread>99?'99+':notifications.data.unread}</b>}</button></div></header>
 {permissions.error&&<p role="alert" className="error">{permissions.error} <button className="secondary compact" onClick={()=>void permissions.reload()}>Обновить доступ</button></p>}
 {view==='analytics'&&<CrmAnalytics openDeal={id=>{void open(id)}} fetcher={apiFetch} isAdmin={isAdmin} demo={!!demo} config={config}/>}
 {view==='distribution'&&isAdmin&&<CrmDistribution revision={reload} demo={!!demo} automation={demo?undefined:()=>navigate('automation')} stageLabel={positionLabel} fetcher={apiFetch} openLead={id=>{void open(id)}} openInbox={()=>{setInitialThread('');setInboxUnassigned(true);setView('inbox')}}/>}
 {view==='customers'&&<CrmCustomers revision={reload} actions={{admin:isAdmin,position:positionLabel,openThread:id=>{navigate('inbox');setInitialThread(id)},openDeal:id=>void open(id)}} apiFetch={apiFetch} demo={demo} onOpenOrder={onOpenOrder}/>}
 {view==='inbox'&&(demo?<DemoInbox renderDeal={renderDeal} demo={demo} initialUnassigned={inboxUnassigned} open={id=>void open(id)}/>:<CrmLiveInbox paused={focused} channels={()=>navigate('channels')} renderDeal={renderDeal} canSend={canSend} initialConversationId={initialThread} fetcher={apiFetch} isAdmin={isAdmin} initialUnassigned={inboxUnassigned} open={openFromChat}/>)}
 {view==='amoPreview'&&!focused&&isAdmin&&!demo?<CrmImportPreview fetcher={apiFetch} config={pipeline.config}/>:view==='channels'&&!focused&&isAdmin&&!demo?<CrmChannels fetcher={apiFetch} config={config} open={id=>{navigate('inbox');setInitialThread(id)}} automate={(id,account)=>{setPipelineId(id);navigate('automation');setChannelSetup(account)}}/>:view==='automation'&&!focused&&isAdmin&&!demo?<CrmAutomation channelSetup={channelSetup} fetcher={apiFetch} config={config} initialId={active.archived?'default':active.id}/>:view==='settings'&&!focused&&isAdmin?<CrmSettingsHome demo={!!demo} navigate={navigate}/>:view==='pipelineSettings'&&!focused&&isAdmin?<CrmPipelineSettings fetcher={apiFetch} config={pipeline.config} initialId={active.id} createNew={createPipeline}
 onSaved={(cfg,id)=>{pipeline.applied(cfg);setPipelineId(id);setStageFilter('');setStatus('active');setOwner('');setSource('');setTag('');setQuery('');setSearch('');navigate('pipeline');refresh()}}
 onClose={()=>navigate('pipeline')} onReload={()=>void pipeline.reload()}/>:view==='notifications'&&!focused?<CrmNotifications state={notifications} open={openNotification}/>:view==='permissions'&&!focused&&isAdmin?<CrmPermissions fetcher={apiFetch}/>:view==='storage'&&!focused&&isAdmin?<CrmStorage fetcher={apiFetch} demo={!!demo}/>:(view==='inbox'||view==='customers'||view==='distribution'||view==='analytics')&&!focused?null:<>
 {view==='pipeline'&&!focused&&pipeline.error&&<p role="alert" className="error">{pipeline.error} <button className="secondary compact" onClick={()=>void pipeline.reload()}>Обновить этапы</button></p>}
 {view==='tasks'&&!focused&&<><div className="crm-segment"><button className={taskTab==='tasks'?'primary compact':'secondary compact'} onClick={()=>setTaskTab('tasks')}>Задачи</button><button className={taskTab==='contacts'?'primary compact':'secondary compact'} onClick={()=>setTaskTab('contacts')}>Следующие контакты</button></div>{taskTab==='tasks'&&<CrmTasks canEdit={canTask} fetcher={apiFetch} openLead={id=>void open(id)}/>}</>}
 {view==='pipeline'&&!focused&&<div className="crm-flow-bar">
 <label>Воронка<select aria-label="Воронка продаж" value={active.id} onChange={e=>{setPipelineId(e.target.value);setStageFilter('')}}>{config.pipelines.map(p=><option key={p.id} value={p.id}>{p.name}{p.archived?' · Архив':''}</option>)}</select></label>
 <label>Этап<select aria-label="Фильтр по этапу" value={stageFilter} onChange={e=>setStageFilter(e.target.value)}><option value="">Все этапы</option>{pipelineStages.filter(([id])=>status==='all'||status==='archived'||crmClosed(id)===(status==='closed')).map(([id,name])=><option key={id} value={id}>{name}{active.hidden.includes(id)?' · Архив':''}</option>)}</select></label>
 {isAdmin&&<details className="crm-flow-menu"><summary>Управление воронками</summary><div className="crm-flow-actions">
 {config.pipelines.length<16&&<button type="button" className="secondary compact crm-flow-add" disabled={!pipeline.config} onClick={()=>navigate('pipelineSettings',true)}>+ Создать воронку</button>}
 <button type="button" className="secondary compact" onClick={()=>navigate('pipelineSettings')}>Настроить воронки</button>
 </div></details>}
 </div>}
 <div className={'crm-filter crm-filter-new'+(view==='tasks'&&taskTab==='tasks'?' crm-hidden':'')}><label className="crm-search-field"><span className="crm-sr-only">Поиск</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Поиск сделок"/></label>{view==='pipeline'?<div className="crm-segment crm-status-switch">{[['active','Открытые'],['closed','Закрытые'],['all','Все'],...(!demo?[['archived','Архив']]:[])].map(([id,label])=><button key={id} type="button" className={status===id?'primary compact':'secondary compact'} onClick={()=>{setStageFilter('');setStatus(id)}}>{label}</button>)}</div>:<label>Срок<select value={task} onChange={e=>setTask(e.target.value)}><option value="today">Сегодня</option><option value="overdue">Просроченные</option><option value="upcoming">Предстоящие</option></select></label>}<button type="button" className="secondary compact" aria-expanded={showFilters} onClick={()=>setShowFilters(v=>!v)}>Фильтры{source||owner||view==='pipeline'&&tag?' •':''}</button><div className={'crm-extra-filters'+(showFilters?'':' crm-hidden')}>{view==='pipeline'&&<label>Тег<input list="crm-visible-tags" value={tag} maxLength={32} placeholder="Все теги" onChange={e=>setTag(e.target.value)}/><datalist id="crm-visible-tags">{[...new Set(data?.leads.flatMap(l=>l.details?.tags??[]))].map(t=><option value={t} key={t}/>)}</datalist></label>}<label>Источник<select value={source} onChange={e=>setSource(e.target.value)}><option value="">Все источники</option>{crmSources.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>{isAdmin&&<label>Ответственный<select value={owner} onChange={e=>setOwner(e.target.value)}><option value="">Все</option><option value="unassigned">Не назначен</option>{data?.owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}<button className="secondary compact" onClick={()=>{setSource('');setTag('');setOwner('')}}>Сбросить</button></div><button className="secondary crm-reload" aria-label="Обновить" title="Обновить" disabled={loading||busy} onClick={refresh}>↻</button></div>
 {error&&<p className="error" role="alert">{error}</p>}
 <div className={'crm-results-head'+(view==='tasks'&&taskTab==='tasks'?' crm-hidden':'')}><span>{data?'Сделок — '+data.total+(data.hasMore?' · показано '+data.leads.length:''):loading?'Загрузка…':''}</span>{view==='pipeline'&&<div className="crm-tabs">{!demo&&canEdit&&(isAdmin||status!=='archived')&&<button className="secondary compact" disabled={busy||loading||!data?.leads.length} onClick={()=>{setBulk(!bulk);setBulkNotice('')}}>{bulk?'Отменить выбор':'Выбрать сделки'}</button>}<button className={layout==='board'?'primary compact':'secondary compact'} onClick={()=>{setBulk(false);setLayout('board')}}>Доска</button><button className={layout==='list'?'primary compact':'secondary compact'} onClick={()=>{setBulk(false);setLayout('list')}}>Список</button></div>}</div>
 {!focused&&bulkNotice&&<span role="status">{bulkNotice}</span>}
 {!focused&&bulk&&data&&view==='pipeline'&&!demo&&canEdit?<CrmBulk key={params().toString()} admin={isAdmin} data={data} pipeline={active} archived={status==='archived'} fetcher={apiFetch} refresh={refresh} finish={count=>{setBulk(false);setBulkNotice(count?'Изменено сделок — '+count:'Все выбранные сделки уже имеют эти значения.');refresh();void notifications.load()}}/>:view==='tasks'&&taskTab==='tasks'?null:data&&view==='pipeline'&&layout==='board'?<div className="crm-board" aria-label="Воронка продаж">{stages.map(([id,label])=><section key={id} className={'crm-column crm-stage-'+id+(drop===id?' crm-drop':'')} onDragOver={e=>{if(dragged&&!active.hidden.includes(id)){e.preventDefault();e.dataTransfer.dropEffect='move';setDrop(id)}}} onDrop={e=>{e.preventDefault();const key=e.dataTransfer.getData('text/plain');setDragged(null);setDrop(null);if(data.leads.some(l=>l.id===key))void move(key,id)}}><div className="crm-column-head" style={{borderTopColor:stageColor(active,id)}}><strong>{label}{active.hidden.includes(id)?' · Архив':''}</strong><span>{data.counts[id]||0}</span></div><div className="crm-column-body">{data.leads.filter(l=>l.stage===id).map(leadCard)}{!data.leads.some(l=>l.stage===id)&&<p className="crm-column-empty">Нет сделок</p>}</div></section>)}</div>:data?<div className="card table-shell"><table className="data-table crm-list"><thead><tr><th>Клиент</th><th>Источник</th><th>Этап</th><th>Ответственный</th><th>Следующее действие</th></tr></thead><tbody>{data.leads.map(l=><tr key={l.id}><th><button className="secondary compact" disabled={busy} onClick={()=>void open(l.id)}>{l.name}</button><small>{l.phone}</small><DealTags details={l.details}/></th><td><CrmSourceBadge source={l.source}/></td><td><span className="crm-stage-dot" style={{backgroundColor:stageColor(pipelineFor(config,l.pipelineId),l.stage)}}/>{view==='tasks'?positionLabel(l.stage,l.pipelineId):stageLabel(l.stage,l.pipelineId)}<small className="crm-phone-owner">{l.ownerName||'Не назначен'} · <CrmSourceBadge source={l.source}/></small></td><td>{l.ownerName||'Не назначен'}</td><td className={due(l)&&l.dueDate<today()?'crm-overdue':''}>{due(l)?dateLabel(l.dueDate):'—'}<small>{l.nextAction}</small></td></tr>)}</tbody></table>{!data.leads.length&&<p className="crm-column-empty">Нет сделок по выбранным фильтрам.</p>}</div>:null}
 {data?.hasMore&&!(view==='tasks'&&taskTab==='tasks')&&<button className="secondary" disabled={loading||busy} onClick={()=>void load(true)}>Показать ещё</button>}
 {(draft||detailLoading||detailError)&&<section ref={detailRef} className="card crm-detail">{detailError&&<p className="error" role="alert">{detailError}</p>}{detailLoading&&<p>Загрузка…</p>}{draft&&<div className={'crm-detail-grid'+(creating?' crm-detail-create':'')}><div className={'crm-detail-info'+(editingLead?' crm-editing':'')}>
 {staffError&&<span role="alert">{staffError} <button type="button" className="secondary" onClick={()=>retryStaff(n=>n+1)}>Повторить</button></span>}
 <form onSubmit={e=>{e.preventDefault();void save()}}>{detail&&!editingLead&&<div className="crm-deal-summary"><div className="crm-deal-summary-top"><span className="crm-avatar">{detail.lead.name.slice(0,1)}</span><div><strong>{detail.lead.name}</strong><small>{detail.lead.phone||'Контакт не указан'}</small></div></div><CrmDealActions lead={detail.lead} draft={draft} pipeline={pipelineFor(config,detail.lead.pipelineId)} editable={canEdit} admin={isAdmin} owners={owners} busy={busy} dirty={dirty} change={change} reset={()=>setDraft(detail.lead)}/>{detail.lead.subject&&<p>{detail.lead.subject}</p>}{!editingLead&&<DealSummary details={detail.lead.details}/>}{detail.lead.lossReason&&<small>Причина отказа · {detail.lead.lossReason}</small>}{(detail.lead.nextAction||detail.lead.dueDate)&&<small className={detail.lead.dueDate&&detail.lead.dueDate<today()?'crm-overdue':''}>{detail.lead.nextAction||'Следующий контакт'}{detail.lead.dueDate?' · '+dateLabel(detail.lead.dueDate):''}</small>}{canEdit&&<button type="button" className="secondary compact crm-edit-deal" aria-expanded={editingLead} onClick={()=>{setEditingLead(true)}}>Редактировать сделку</button>}</div>}<fieldset className={!creating&&!editingLead?'crm-hidden':'crm-edit-fields'} disabled={!editingLead||busy||(creating?!canCreate:!canEdit)}>{creating&&(pendingLead.current||store.get('new-lead')!=null)&&<div className="crm-task-actions"><strong>Черновик</strong><button className="secondary compact" type="button" onClick={()=>setResetDraft(true)}>Начать заново</button></div>}<LeadFields matches={creating?<CrmContactMatches key={draft.phone} phone={draft.phone} fetcher={apiFetch} label={positionLabel} open={id=>void open(id)}/>:null} config={config} draft={draft} change={change} owners={owners} isAdmin={isAdmin} creating={creating}/><div className="crm-edit-footer">
 <button className="primary" type="submit" disabled={busy}>{creating?'Создать сделку':'Сохранить'}</button>
 {detail&&<button type="button" className="secondary" disabled={busy} onClick={()=>{if(dirty){setDiscardLeadId(detail.lead.id);return}setEditingLead(false)}}>Отмена</button>}
 </div></fieldset></form>{detail&&<CrmDealCustomerPanel key={detail.lead.id} apiFetch={apiFetch} lead={detail.lead} demo={demo} dirty={busy||dirty||Boolean(note.trim())} onCreateOrder={onCreateOrder} onOpenOrder={onOpenOrder}/>}{detail&&<><button type="button" className="secondary crm-deal-task-toggle" aria-expanded={showTasks} onClick={()=>setShowTasks(v=>!v)}>{showTasks?'Скрыть задачи':'Задачи по сделке'}</button>{showTasks&&<CrmTasks canEdit={canTask} key={detail.lead.id} fetcher={apiFetch} leadId={detail.lead.id} canCreate={!crmClosed(detail.lead.stage)}/>}</>}</div>{detail&&<div className="crm-history"><div className="crm-history-title"><h4>Работа с клиентом</h4><small>{demo?'Демо · тестовые сообщения':liveInbox.thread.data?<><CrmSourceBadge source={liveInbox.thread.data.conversation.channel}/> · {liveInbox.thread.data.conversation.accountLabel}</>:'Нет выбранной переписки'}</small></div><div className="crm-tabs crm-timeline-tabs"><button className={timelineMode==='chat'?'primary compact':'secondary compact'} onClick={()=>setTimelineMode('chat')}>Переписка</button><button className={timelineMode==='notes'?'primary compact':'secondary compact'} onClick={()=>setTimelineMode('notes')}>Заметки</button><button className={timelineMode==='all'?'primary compact':'secondary compact'} onClick={()=>setTimelineMode('all')}>История</button></div>{timelineMode!=='notes'&&!demo&&(liveInbox.rows.length>1||liveInbox.rows.length>0&&!liveInbox.selected)&&<div className="crm-deal-thread-select"><label>Переписка<select value={liveInbox.selected} onChange={e=>liveInbox.setSelected(e.target.value)}>{!liveInbox.selected&&<option value="" disabled>Выберите диалог</option>}{liveInbox.rows.map(c=><option key={c.id} value={c.id}>{crmSourceLabel(c.channel)} · {c.accountLabel} · {c.name}</option>)}</select></label><button type="button" className="secondary compact" disabled={liveInbox.thread.loading} onClick={()=>void liveInbox.thread.refresh()}>Обновить</button></div>}{!demo&&liveInbox.error&&<p role="alert" className="error">{liveInbox.error}</p>}{timelineMode!=='notes'&&!demo&&liveInbox.thread.data?.hasMore&&<button type="button" className="secondary compact" disabled={liveInbox.thread.loading} onClick={()=>void liveInbox.thread.older()}>Более ранние сообщения</button>}<div {...chatScroll} className="crm-events">{!timeline.length&&<p className="crm-muted">{timelineMode==='chat'?'Пока нет сообщений.':timelineMode==='notes'?'Пока нет заметок.':'Пока нет событий.'}</p>}{timeline.map(item=>item.kind==='liveMessage'?<CrmMessageBubble key={item.m.id} message={item.m} retry={canSend&&liveInbox.selected?{fetcher:apiFetch,id:liveInbox.selected,refresh:liveInbox.thread.refresh}:undefined} onReply={timelineMode==='chat'&&canSend&&liveInbox.thread.data?.conversation.accountState==='connected'?setLiveReply:undefined}/>:item.kind==='message'?<MessageBubble key={item.m.id} message={item.m}/>:<article key={item.e.id} className={item.e.kind==='note'?'crm-note':'crm-event'}><small>{timeLabel(item.e.createdAt)} · {item.e.actorName}</small><strong>{item.e.kind==='created'?'Сделка создана':item.e.kind==='note'?'Заметка':item.e.fromStage!==item.e.toStage||item.e.fromPipeline!==item.e.toPipeline?positionLabel(item.e.fromStage!,item.e.fromPipeline)+' → '+positionLabel(item.e.toStage!,item.e.toPipeline):item.e.fromOwner!==item.e.toOwner?'Ответственный изменён':'Карточка обновлена'}</strong>{item.e.body&&<p>{item.e.body}</p>}</article>)}</div>{timelineMode!=='chat'&&detail.hasMore&&<button className="secondary compact" disabled={busy} onClick={()=>void moreEvents()}>Более ранние события</button>}{canNote&&<form className={timelineMode==='notes'?'':'crm-hidden'} onSubmit={e=>{e.preventDefault();void addNote()}}><label>Новая заметка<textarea rows={3} maxLength={3000} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setNoteId('')}} placeholder="Результат разговора, пожелания клиента…"/></label><button className="secondary compact" disabled={busy||!note.trim()}>Добавить заметку</button></form>}<div className={timelineMode==='chat'?'crm-deal-composer':'crm-hidden'}>{!demo&&liveInbox.thread.data?.conversation.leadId===detail.lead.id&&<CrmComposer canSend={canSend} key={liveInbox.thread.data.conversation.id} fetcher={apiFetch} conversation={liveInbox.thread.data.conversation} replyTo={liveReply} onClearReply={()=>setLiveReply(null)} onSent={()=>{void liveInbox.thread.refresh();setTimelineMode('chat')}}/>}{demo&&demo.messages(detail.lead.id).length>0&&<><div className="crm-write-tools"><CrmReplies text={demoMessage} change={setDemoMessage} disabled={demoPreparing}/><MediaPicker file={demoFile} disabled={demoPreparing} onFile={f=>void chooseDemo(f)}/></div>{demoMediaError&&<p role="alert" className="error">{demoMediaError}</p>}<form className="crm-composer" onSubmit={e=>{e.preventDefault();if(!demoPreparing&&demo.send(detail.lead.id,demoMessage,demoFile)){setDemoMessage('');setDemoFile(null);setDemoVersion(v=>v+1);setTimelineMode('chat');setDemoMediaError('')}else if(demoFile&&!demoPreparing)setDemoMediaError('Недостаточно места в демонстрационном хранилище.')}}><textarea ref={fitReply} onInput={e=>fitReply(e.currentTarget)} aria-label="Тестовое сообщение" rows={2} maxLength={3000} placeholder="Написать тестовое сообщение…" value={demoMessage} onChange={e=>setDemoMessage(e.target.value)}/><button className="primary" disabled={demoPreparing||(!demoMessage.trim()&&!demoFile)}>Отправить в демо</button></form></>}</div></div>}</div>}</section>}
 </>}
 </section>
 <ActionConfirmationModal message={leaveDeal?'Выйти из сделки и потерять несохранённые изменения?':null} onDecision={yes=>{
   setLeaveDeal(null)
   if(yes)leaveDeal?.()
 }}/>
 <ActionConfirmationModal message={resetDraft?'Удалить черновик сделки?':null} onDecision={yes=>{
   setResetDraft(false)
   if(yes&&creating){pendingLead.current=null;store.put('new-lead',null);setDraft({...fresh(),autoRoute:demo?undefined:true,pipelineId:active.archived?'default':active.id})}
 }}/>
 <ActionConfirmationModal message={discardLeadId?'Отменить несохранённые изменения?':null} onDecision={confirmed=>{
  if(confirmed&&detail&&detail.lead.id===discardLeadId){setDraft(detail.lead);setEditingLead(false)}
  setDiscardLeadId(null)
 }}/>
 </main>
}

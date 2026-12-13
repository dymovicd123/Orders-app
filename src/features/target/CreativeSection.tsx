import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'
import {useEffect,useRef,useState} from 'react'
import {type CreativeChannel,type CreativeOption,type CreativeStats} from '../../../shared/creativeMetrics'
import {creativeRequest,type CreativeFetcher} from './CreativePicker'
import {monthDates} from '../../../shared/targetMetrics'
import '../../styles/target-creatives.css'
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const num=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('ru-RU')
const currency=(n:number)=>num(n)+' ₸'
type DayStats=Omit<CreativeStats,'choice'>&{date:string}
type Data={options:CreativeOption[];stats:CreativeStats[];daily?:DayStats[]}
type View='month'|'day'|'daily'
const dateLabel=(date:string)=>date.split('-').reverse().join('.')
const initialDay=(month:string)=>month===today().slice(0,7)?today():month+'-01'
type Buyer={customerId:number;name:string;orders:number;sales:number;lastOrder:string}
const choices=[{choice:'organic',name:'Без таргета'},{choice:'unknown',name:'Неизвестно'},{choice:'unrecorded',name:'Источник ранее не указан'}]
export function CreativeSection({apiFetch,onBack}:{apiFetch:CreativeFetcher;onBack:()=>void}){
 const channel:CreativeChannel='retail'
 const [month,setMonth]=useState(today().slice(0,7))
 const [view,setView]=useState<View>('month'),[date,setDate]=useState(today),[breakdown,setBreakdown]=useState('all')
 const dates=monthDates(month)
 const day=view==='day'?date:undefined
 const [data,setData]=useState<Data|null>(null),[reload,setReload]=useState(0)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [edit,setEdit]=useState<{id?:number;name:string;link:string;archived:number;revision:number}|null>(null)
 const [buyerChoice,setBuyerChoice]=useState<{choice:string;name:string;date?:string}|null>(null),[buyerRows,setBuyerRows]=useState<Buyer[]>([]),[buyerMore,setBuyerMore]=useState(false),[buyerBusy,setBuyerBusy]=useState(false),[buyerError,setBuyerError]=useState('')
 const buyerPanelRef=useRef<HTMLElement>(null)
 useEffect(()=>{if(buyerChoice)buyerPanelRef.current?.scrollIntoView({block:'start',behavior:'instant'})},[buyerChoice])
 const [confirmation,setConfirmation]=useState<{message:string;action:()=>void}|null>(null)
 const confirmAction=(message:string,action:()=>void)=>setConfirmation({message,action})
 const leave=(action:()=>void)=>{if(edit)confirmAction('Отбросить несохранённые изменения?',action);else action()}
 useEffect(()=>{let alive=true;setData(null);setError('');setBuyerChoice(null);setBuyerRows([]);setEdit(null)
  void creativeRequest<Data>(apiFetch,'/api/target/creatives?'+new URLSearchParams({channel,month,...(day?{date:day}:{}),...(view==='daily'?{breakdown}:{})})).then(d=>{if(alive)setData(d)}).catch(e=>{if(alive)setError(e.message)})
  return()=>{alive=false}},[apiFetch,channel,month,reload,view,day,breakdown])
 const refresh=()=>setReload(n=>n+1)
 const update=async(path:string,method:string,body:unknown,message:string)=>{if(busy)return false;setBusy(true);setError('');setNotice('');try{await creativeRequest(apiFetch,path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});setNotice(message);refresh();return true}catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения.');return false}finally{setBusy(false)}}
 const saveCreative=()=>{if(!edit)return;void update('/api/target/creatives'+(edit.id?'/'+edit.id:''),edit.id?'PATCH':'POST',{channel,name:edit.name,link:edit.link,revision:edit.revision,archived:Boolean(edit.archived)},'Крео сохранено.')}
 const archive=(c:CreativeOption)=>confirmAction((edit?'Несохранённые изменения будут отброшены. ': '')+(c.archived?'Восстановить крео?':'Архивировать крео? Оно исчезнет из новых заказов, история сохранится.'),()=>{void update('/api/target/creatives/'+c.id,'PATCH',{channel,name:c.name,link:c.link,revision:c.revision,archived:!c.archived},c.archived?'Крео восстановлено.':'Крео архивировано.')})
 const loadBuyers=async(choice:string,name:string,append=false,selectedDate=day)=>{if(buyerBusy||busy)return;setBuyerChoice({choice,name,date:selectedDate});setBuyerBusy(true);setBuyerError('');if(!append){setBuyerRows([]);setBuyerMore(false)}try{const d=await creativeRequest<{buyers:Buyer[];hasMore:boolean}>(apiFetch,'/api/target/creative-buyers?'+new URLSearchParams({channel,month,choice,offset:String(append?buyerRows.length:0),...(selectedDate?{date:selectedDate}:{})}));setBuyerRows(old=>append?[...old,...d.buyers]:d.buyers);setBuyerMore(d.hasMore)}catch(e){setBuyerError(e instanceof Error?e.message:'Ошибка загрузки.')}finally{setBuyerBusy(false)}}
 const options=data?.options||[]
 const sourceName=breakdown==='all'?'Все источники':options.find(c=>'creative:'+c.id===breakdown)?.name||choices.find(c=>c.choice===breakdown)?.name||'Крео'
 const periodLabel=day?dateLabel(day):month.split('-').reverse().join('.')
 const switchView=(next:View)=>{if(next!==view)leave(()=>{setView(next);setNotice('')})}
 const dailyRows=dates.filter(d=>d<=today()||data?.daily?.some(x=>x.date===d)).reverse().map(d=>data?.daily?.find(x=>x.date===d)||{date:d,buyers:0,orders:0,sales:0,anonymousOrders:0})
 const summary=(choice:string)=>{const stats=data?.stats.find(s=>s.choice===choice);return {buyers:stats?.buyers||0,orders:stats?.orders||0,sales:stats?.sales||0,anonymous:stats?.anonymousOrders||0}}
 return <section className="target-rnp card creative-workspace">
 <ActionConfirmationModal message={confirmation?.message||null} onDecision={yes=>{const action=confirmation?.action;setConfirmation(null);if(yes)action?.()}}/>
 <div className="target-head"><div><button type="button" className="secondary compact" disabled={busy||buyerBusy} onClick={()=>leave(onBack)}>← Таргет / РНП</button><h2>Крео</h2></div><button type="button" className="primary" disabled={busy||buyerBusy||!data||!!edit} onClick={()=>setEdit({name:'',link:'',archived:0,revision:0})}>Добавить крео</button></div>
 <div className="creative-period">
  <div className="creative-view-switch" role="group" aria-label="Детализация крео">{([['month','Месяц'],['day','День'],['daily','По дням']] as const).map(([id,label])=><button key={id} type="button" className={view===id?'primary':'secondary'} aria-pressed={view===id} disabled={busy||buyerBusy} onClick={()=>switchView(id)}>{label}</button>)}</div>
  <div className="creative-period-fields"><label>Месяц<input type="month" value={month} max={today().slice(0,7)} disabled={busy||buyerBusy} onChange={e=>{const next=e.target.value;if(next)leave(()=>{setMonth(next);setDate(initialDay(next));setNotice('')})}}/></label>
  {view==='day'&&<label>Дата<input type="date" value={date} min={dates[0]} max={dates.at(-1)} disabled={busy||buyerBusy} onChange={e=>{const next=e.target.value;if(dates.includes(next))leave(()=>{setDate(next);setNotice('')})}}/></label>}
  {view==='daily'&&data&&<label>Рекламный источник<select value={breakdown} disabled={busy||buyerBusy} onChange={e=>{const next=e.target.value;leave(()=>{setBreakdown(next);setNotice('')})}}><option value="all">Все источники</option>{options.map(c=><option key={c.id} value={'creative:'+c.id}>{c.name}{c.archived?' (архив)':''}</option>)}{choices.map(c=><option key={c.choice} value={c.choice}>{c.name}</option>)}</select></label>}
  <button type="button" className="secondary" disabled={busy||buyerBusy} onClick={()=>leave(refresh)}>Обновить</button></div>
 </div>
 {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
 {edit&&<form className="mini-panel creative-form" onSubmit={e=>{e.preventDefault();void saveCreative()}}><h3>{edit.id?'Редактировать крео':'Новое крео'}</h3><div className="target-fields"><label>Название<input required maxLength={160} value={edit.name} onChange={e=>setEdit(v=>v?{...v,name:e.target.value}:v)}/></label><label>Ссылка на видео (необязательно)<input type="url" maxLength={1500} value={edit.link} onChange={e=>setEdit(v=>v?{...v,link:e.target.value}:v)}/></label></div><div className="target-actions"><button className="primary" disabled={busy}>Сохранить</button><button type="button" className="secondary" disabled={busy} onClick={()=>setEdit(null)}>Отмена</button></div></form>}
 {!data?<p>{error?'Не удалось загрузить крео.':'Загрузка…'}</p>:<>
 {view!=='daily'?<section className="mini-panel"><div className="target-head"><h3>{day?'Результаты за '+dateLabel(day):'Результаты за месяц'}</h3><span>{options.filter(c=>!c.archived).length} активных крео</span></div><div className="table-shell target-table"><table className="data-table"><thead><tr><th>Крео</th><th>Клиенты</th><th>Заказы</th><th>Сумма заказов</th><th>Действия</th></tr></thead><tbody>
 {options.map(c=>{const choice='creative:'+c.id,s=summary(choice);return <tr key={c.id}><th>{c.name}{c.archived&&<small className="creative-archived">Архив</small>}{c.link&&<a href={c.link} target="_blank" rel="noopener noreferrer" className="creative-link">Видео</a>}</th><td><button className="secondary compact" type="button" disabled={buyerBusy||busy||!s.buyers} onClick={()=>void loadBuyers(choice,c.name)}>{s.buyers}</button>{s.anonymous>0&&<small> + {s.anonymous} без клиента</small>}</td><td>{s.orders}</td><td>{currency(s.sales)}</td><td><div className="creative-actions"><button type="button" className="secondary compact" disabled={busy||buyerBusy||!!edit} onClick={()=>setEdit({...c})}>Изменить</button><button type="button" className="secondary compact" disabled={busy||buyerBusy} onClick={()=>void archive(c)}>{c.archived?'Восстановить':'Архивировать'}</button></div></td></tr>})}
 {choices.map(c=>{const s=summary(c.choice);return <tr key={c.choice}><th>{c.name}</th><td><button type="button" className="secondary compact" disabled={buyerBusy||busy||!s.buyers} onClick={()=>void loadBuyers(c.choice,c.name)}>{s.buyers}</button></td><td>{s.orders}</td><td>{currency(s.sales)}</td><td>—</td></tr>})}
 </tbody></table></div><p className="muted-note">Учитываются действующие заказы с положительной суммой, в том числе с долгом. Повторные заказы одного клиента не увеличивают число клиентов по этому крео за выбранный период.</p></section>:<section className="mini-panel"><div className="target-head"><h3>По дням · {sourceName}</h3><span>{periodLabel}</span></div><div className="table-shell target-table"><table className="data-table creative-daily-table"><thead><tr><th>Дата заказа</th><th>Клиенты</th><th>Заказы</th><th>Сумма заказов</th></tr></thead><tbody>{dailyRows.map(d=><tr key={d.date} className={!d.orders?'creative-day-empty':undefined}><th>{dateLabel(d.date)}</th><td><button type="button" className="secondary compact" disabled={busy||buyerBusy||!d.buyers} onClick={()=>void loadBuyers(breakdown,sourceName,false,d.date)}>{d.buyers}</button>{d.anonymousOrders>0&&<small> + {d.anonymousOrders} без клиента</small>}</td><td>{d.orders}</td><td>{currency(d.sales)}</td></tr>)}</tbody></table></div><p className="muted-note">По дате заказа. Клиенты уникальны внутри каждого дня: один клиент может встречаться в разные дни. Нажмите на число клиентов, чтобы открыть список за эту дату.</p></section>}
 {buyerChoice&&<section className="mini-panel" ref={buyerPanelRef}><div className="target-head"><h3>Клиенты · {buyerChoice.name}</h3><span>{buyerChoice.date?dateLabel(buyerChoice.date):periodLabel}</span><button className="secondary compact" type="button" disabled={buyerBusy} onClick={()=>setBuyerChoice(null)}>Закрыть</button></div>{buyerError&&<p role="alert" className="error">{buyerError}</p>}{!buyerRows.length&&!buyerBusy?<p>Нет клиентов.</p>:<div className="table-shell"><table className="data-table"><thead><tr><th>Клиент</th><th>Заказы</th><th>Продажи</th><th>Последний заказ</th></tr></thead><tbody>{buyerRows.map(b=><tr key={b.customerId}><td>{b.name||'Клиент '+b.customerId}</td><td>{b.orders}</td><td>{currency(b.sales)}</td><td>{b.lastOrder}</td></tr>)}</tbody></table></div>}{buyerBusy&&<p>Загрузка…</p>}{buyerMore&&<button type="button" className="secondary" disabled={buyerBusy} onClick={()=>void loadBuyers(buyerChoice.choice,buyerChoice.name,true,buyerChoice.date)}>Показать ещё</button>}</section>}
 </>}
 </section>
}

import {useState} from 'react'
import {workBuckets,type WorkList,type WorkRow} from '../../../shared/crm-tasks'
import {CrmSourceBadge} from './CrmSourceBadge'

export type Workspace={
 admin:boolean;canSend:boolean;canEditLead:boolean;paused:boolean
 openLead:(id:string)=>void;openChat:(id:string)=>void
}
const names={open:'В работе',waiting:'Без ответа',overdue:'Просрочено',today:'Сегодня',stalled:'Задержка на этапе',upcoming:'Позже',done:'Выполнено'}
const empty:Record<string,string>={
 open:'Всё сделано. Новые сообщения без ответа и запланированные контакты появятся здесь.',
 waiting:'Нет клиентов, ожидающих ответа.',overdue:'Нет просроченных задач и контактов.',
 today:'На сегодня ничего не запланировано.',upcoming:'На ближайшие дни ничего не запланировано.',
 stalled:'Нет сделок с превышенным сроком этапа.',done:'Здесь появятся выполненные задачи.'
}
export function WorkFilters({list,state,owner,select,assignFilter,disabled,admin}:{
 list:WorkList;state:string;owner:string;select:(s:string)=>void;assignFilter:(s:string)=>void;disabled:boolean;admin:boolean
}){
 const owners=list.owners
 return <>
  <div className="crm-work-filters" aria-label="Фильтры задач">
   {(['open',...workBuckets] as const).map(key=>{
    if(key==='stalled'&&!list.counts.stalled&&state!==key)return null
    return <button type="button" key={key} data-bucket={key} disabled={disabled} aria-pressed={key===state}
     className="secondary compact" onClick={()=>select(key)}>{names[key]}{key!=='open'&&<b>{list.counts[key]}</b>}</button>
   })}
  </div>
  {admin&&<label className="crm-work-owner">Ответственный
   <select disabled={disabled} value={owner} onChange={e=>assignFilter(e.target.value)}>
    <option value="">Вся команда</option><option value="0">Без ответственного</option>
    {owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
    {owner&&owner!=='0'&&!owners.some(o=>String(o.id)===owner)&&<option value={owner}>Нет задач у сотрудника</option>}
   </select>
  </label>}
  {!list.tasks.length&&<p role="status" className="crm-muted">{empty[state]}</p>}
 </>
}
function elapsed(at:string){
 const min=Math.max(0,Math.floor((Date.now()-Date.parse(at))/60000))
 if(min<1)return 'меньше минуты'
 if(min<60)return min+' мин'
 if(min<1440)return Math.floor(min/60)+' ч '+min%60+' мин'
 return Math.floor(min/1440)+' дн.'
}
function timing(t:WorkRow){
 if(t.kind==='waiting')return 'Ждёт '+elapsed(t.createdAt)
 if(t.kind==='stalled')return 'Срок превышен на '+elapsed(t.updatedAt)
 if(t.bucket==='done'&&t.completedAt)return 'Выполнено '+new Date(t.completedAt).toLocaleDateString('ru-RU',{timeZone:'Asia/Almaty'})
 const date=t.dueDate.split('-').reverse().join('.')
 return t.bucket==='today'?'Сегодня':(t.bucket==='overdue'?'Просрочено · ':'')+date
}
export function WorkDetails({item:t,workspace:w,disabled}:{item:WorkRow;workspace:Workspace;disabled:boolean}){
 return <div className="crm-work-details">
  <div className="crm-work-meta">
   <span data-bucket={t.bucket}>{timing(t)}</span>
   {t.kind==='waiting'?<><CrmSourceBadge source={t.channel}/>{t.account}</>:t.kind==='contact'?'Следующий контакт':t.kind==='task'?'Задача':''}
   {w.admin&&<span>{t.ownerName||'Без ответственного'}</span>}
  </div>
  {t.kind!=='waiting'&&<strong>{t.title}</strong>}
  <button className="crm-work-link" type="button" aria-label={'Открыть сделку · '+t.leadName+' · '+t.subject} disabled={disabled} onClick={()=>w.openLead(t.leadId)}>
   {t.leadName}{t.subject?' · '+t.subject:''} ↗
  </button>
 </div>
}
export function WorkActions({item:t,workspace:w,busy,today,contact}:{
 item:WorkRow;workspace:Workspace;busy:boolean;today:string;contact:(due:string)=>void
}){
 const [date,setDate]=useState<string|null>(null)
 if(t.kind==='waiting')return <button className="primary compact" disabled={busy} onClick={()=>w.openChat(t.id)}>{w.canSend?'Ответить':'Открыть чат'}</button>
 if(t.kind==='stalled'||!w.canEditLead)return <button className="secondary compact" disabled={busy} onClick={()=>w.openLead(t.leadId)}>К сделке</button>
 if(date!==null)return <form className="crm-task-actions" onSubmit={e=>{e.preventDefault();contact(date)}}>
  <label>Новая дата<input autoFocus type="date" required min={today} value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
  <button className="primary compact" disabled={busy||date===t.dueDate}>Сохранить</button>
  <button type="button" className="secondary compact" disabled={busy} onClick={()=>setDate(null)}>Отмена</button>
 </form>
 return <>
  <button className="secondary compact" disabled={busy} onClick={()=>contact('')} title="Снять напоминание о следующем контакте">Связались</button>
  <button className="secondary compact" disabled={busy} onClick={()=>setDate(t.dueDate<today?today:t.dueDate)}>Перенести</button>
 </>
}

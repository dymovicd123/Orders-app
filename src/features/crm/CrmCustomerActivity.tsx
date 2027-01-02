import {CrmSourceBadge} from './CrmSourceBadge'
import {useEffect,useState} from 'react'
import type {CrmStage} from '../../../shared/crm'
import {crmChannels} from '../../../shared/crm-inbox'
import {ActionConfirmationModal} from '../../components/dialogs/ActionConfirmationModal'

type Row={threadId?:string;contactId?:string;contactName?:string;channel?:string;account?:string;linkId?:string;
 leadId?:string;name?:string;subject?:string;owner?:string;stage?:CrmStage;pipelineId?:string;archived?:number;at?:string;lastAt?:string}
export type ProfileActions={
 admin:boolean; openThread:(id:string)=>void; openDeal:(id:string)=>void; position:(id:CrmStage,pid?:string)=>string
}
type Props=ProfileActions&{id:number;buyer:string;fetcher:typeof fetch}
const contact=(r:Row)=>[crmChannels.find(([key])=>key===r.channel)?.[1],r.account,r.contactName].filter(Boolean).join(' · ')
const date=(s?:string)=>s?new Date(s).toLocaleDateString('ru-RU'):''
export function CrmCustomerActivity({id,buyer,fetcher,admin,openThread,openDeal,position}:Props){
 const [rows,setRows]=useState<Row[]>([]),[more,setMore]=useState(false),[offset,page]=useState(0)
 const [search,find]=useState(false),[query,type]=useState(''),[version,reload]=useState(0)
 const [loading,load]=useState(true),[error,fail]=useState(''),[pending,confirm]=useState<Row|null>(null),[busy,save]=useState(false)
 const [notice,tell]=useState('')
 const url='/api/crm/customers/'+id
 const reset=()=>{page(0);setRows([]);setMore(false);load(true);fail('')}
 useEffect(()=>{
  const c=new AbortController()
  load(true);fail('')
  const t=setTimeout(async()=>{
   try{
    const params=new URLSearchParams({offset:String(offset),...(search?{q:query}:{})})
    const r=await fetcher(url+'?'+params,{cache:'no-store',signal:c.signal}),d=await r.json()
    if(!r.ok||!d.ok)throw Error(d.message||'Ошибка загрузки истории.')
    if(!c.signal.aborted){setRows(old=>offset?[...old,...d.items]:d.items);setMore(d.more)}
   }catch(e){if(!c.signal.aborted)fail(e instanceof Error?e.message:'Ошибка загрузки истории.')}
   finally{if(!c.signal.aborted)load(false)}
  },search?220:0)
  return()=>{clearTimeout(t);c.abort()}
 },[fetcher,url,query,search,offset,version])
 async function change(row:Row){
  save(true);fail('');tell('')
  try{
   const r=await fetcher(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({contactId:row.contactId,linkId:row.linkId,action:row.linkId?'unlink':'link'})})
   const d=await r.json()
   if(!r.ok||!d.ok)throw Error(d.message||'Изменение не сохранено.')
   reset();find(false);type('');reload(n=>n+1);tell(row.linkId?'Ручная привязка снята.':'Контакт привязан.')
  }catch(e){fail(e instanceof Error?e.message:'Изменение не сохранено.')}finally{save(false)}
 }
 return <section className="crm-activity">
  <div className="crm-customer-heading"><h4>{search?'Контакты из переписок':'Сделки и переписки'}</h4>
   {admin&&<button className="secondary compact" disabled={busy} onClick={()=>{reset();find(!search);type('');tell('')}}>{search?'Назад к истории':'Привязать контакт'}</button>}
  </div>
  {search&&<input aria-label="Найти контакт из переписки" placeholder="Имя в мессенджере" disabled={busy} value={query} onChange={e=>{reset();type(e.target.value)}}/>}
  {notice&&<small role="status">{notice}</small>}
  {rows.map(r=><div className="crm-activity-row" key={r.threadId||r.leadId}>
   <div><strong>{r.threadId?<><CrmSourceBadge source={r.channel}/> {[r.account,r.contactName].filter(Boolean).join(' · ')}</>:r.subject||r.name}</strong>
    <small>{[date(r.at||r.lastAt),r.stage&&position(r.stage,r.pipelineId),r.owner,r.archived?'Архив':''].filter(Boolean).join(' · ')}</small>
   </div>
   <div className="crm-group-bar">
    <button className="secondary compact" disabled={busy} onClick={()=>r.threadId?openThread(r.threadId):r.leadId&&openDeal(r.leadId)}>{r.threadId?'Диалог':'Сделка'}</button>
    {admin&&(search||r.linkId)&&<button className="secondary compact" disabled={busy} onClick={()=>confirm(r)}>{search?'Привязать':'Отвязать'}</button>}
   </div>
  </div>)}
  {loading?<small>Загрузка…</small>:error?<div role="alert" className="error">{error} <button className="secondary compact" onClick={()=>{reset();reload(n=>n+1)}}>Обновить</button></div>:!rows.length?<small>{search?'Нет подходящих контактов.':'Пока нет доступных сделок и переписок.'}</small>:more?<button className="secondary compact" onClick={()=>page(rows.length)}>Показать ещё</button>:null}
  <ActionConfirmationModal message={pending?[pending.linkId?'Отвязать контакт от покупателя?':'Привязать контакт к покупателю?',buyer,contact(pending),pending.linkId?'История по номеру и заказам сохранится.':'Будут привязаны все диалоги этого контакта в указанном аккаунте.'].join('\n'):null} onDecision={yes=>{if(yes&&pending)void change(pending);confirm(null)}}/>
 </section>
}

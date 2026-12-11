import {OrderCreativeCorrection} from '../target/CreativePicker'
import {useEffect,useRef,useState} from 'react'
import type {WholesaleOrderPage} from '../../app/types'
import {formatLocalDateInput,formatMoney} from '../../app/utils'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
type Line={itemId:number;productName:string;quantity:number;saleAmount:number;unitCostSnapshot:number|null;cost:number|null;grossProfit:number|null;marginPercent:number|null}
type CostAudit={request_id:string;product_name:string;previous_cost:number|null;next_cost:number;reason:string;actor_user_id:number;created_at:string}
type Detail={orderId:number;reconciled:boolean;lines:Line[];costHistory?:CostAudit[]}
type CostDraft={line:Line;value:string;reason:string;requestId:string}
const money=(v:number|null)=>v===null?'—':formatMoney(v)
const percent=(v:number|null)=>v===null?'—':v.toFixed(2)+'%'
async function load<T>(apiFetch:Fetcher,path:string,signal:AbortSignal):Promise<T>{
 const response=await apiFetch(path,{signal,cache:'no-store'})
 const data=await response.json()
 if(!response.ok||!data.ok)throw new Error(data.message||'Не удалось загрузить данные.')
 return data as T
}
export function WholesaleOrdersSection({apiFetch,costCorrectionEnabled=false,onCreate,refreshRevision=0,offset,onOffsetChange,onPage,selected,onSelect}:{apiFetch:Fetcher;costCorrectionEnabled?:boolean;onCreate:()=>void;refreshRevision?:number;offset:number;onOffsetChange:(offset:number)=>void;onPage:(page:WholesaleOrderPage|null)=>void;selected:number|null;onSelect:(id:number|null)=>void}){
 const dialogRef=useRef<HTMLDialogElement>(null)
 const [creativeOpen,setCreativeOpen]=useState(false)
 useEffect(()=>setCreativeOpen(false),[selected])
 const today=formatLocalDateInput()
 const [from,setFrom]=useState(today.slice(0,7)+'-01'),[to,setTo]=useState(today)
 const [query,setQuery]=useState(''),[shippingStatus,setShippingStatus]=useState('all'),[search,setSearch]=useState('')
 const [loading,setLoading]=useState(true)
 const [detail,setDetail]=useState<Detail|null>(null)
 const [error,setError]=useState(''),[detailError,setDetailError]=useState(''),[revision,setRevision]=useState(0)
 const [costDraft,setCostDraft]=useState<CostDraft|null>(null),[costBusy,setCostBusy]=useState(false),[costError,setCostError]=useState(''),[costHistoryOpen,setCostHistoryOpen]=useState(false)
 useEffect(()=>{
  const dialog=dialogRef.current
  if(!dialog||selected===null)return
  const previous=document.activeElement as HTMLElement|null
  if(!dialog.open)dialog.showModal()
  return ()=>{if(dialog.open)dialog.close();if(previous?.isConnected)previous.focus({preventScroll:true})}
 },[selected])
 async function saveCost(){
  if(!costCorrectionEnabled||!costDraft||selected===null||costBusy)return
  const {line,value,reason,requestId}=costDraft
  const unitCost=Number(value)
  if(!/^\d+$/.test(value.trim())||!Number.isSafeInteger(unitCost)||unitCost>1000000000||unitCost===line.unitCostSnapshot||!reason.trim()){setCostError('Укажите новую себестоимость и причину.');return}
  setCostBusy(true);setCostError('')
  try{
   const response=await apiFetch('/api/wholesale/orders/'+selected+'/items/'+line.itemId+'/cost',{method:'PUT',headers:{'Content-Type':'application/json','X-Idempotency-Key':requestId},body:JSON.stringify({requestId,expectedCost:line.unitCostSnapshot,expectedQuantity:line.quantity,expectedLineTotal:line.saleAmount,unitCost,reason:reason.trim()})})
   const result=await response.json()
   if(!response.ok||!result.ok)throw Error(result.message||'Не удалось сохранить себестоимость.')
   setCostDraft(null);setRevision(v=>v+1)
  }catch(err){setCostError(err instanceof Error?err.message:'Не удалось сохранить себестоимость.')}finally{setCostBusy(false)}
 }
 useEffect(()=>{
  const controller=new AbortController()
  onPage(null);setLoading(true);setError('')
  if(!from||!to||from>to){setError('Проверьте период.');setLoading(false);return}
  if(search&&Array.from(search).length<3){setError('Введите не менее 3 символов для поиска.');setLoading(false);return}
  load<WholesaleOrderPage>(apiFetch,'/api/wholesale/orders?'+new URLSearchParams({view:'operational',from,to,offset:String(offset),q:search,shippingStatus}),controller.signal)
   .then(value=>{if(!controller.signal.aborted){if(value.orders.some(o=>o.sales_channel!=='wholesale'))throw Error('Получен неверный канал заказов.');onPage(value)}}).catch(e=>{if(!controller.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return ()=>controller.abort()
 },[apiFetch,from,to,offset,revision,refreshRevision,search,shippingStatus,onPage])
 useEffect(()=>{
  const controller=new AbortController()
  setDetail(null);setDetailError('');setCostDraft(null);setCostError('');setCostHistoryOpen(false)
  if(selected!==null)load<Detail>(apiFetch,'/api/wholesale/orders/'+selected,controller.signal)
   .then(value=>{if(!controller.signal.aborted)setDetail(value)}).catch(e=>{if(!controller.signal.aborted)setDetailError(String(e.message||e))})
  return ()=>controller.abort()
 },[apiFetch,selected,revision,refreshRevision])
 return <article className="card wide sector-orders" id="wholesale-list">
  <div className="card-label">Фильтры оптовых заказов</div>
  <div className="orders-filter-panel">
   <div className="form-grid">
    <label><span>С</span><input type="date" value={from} disabled={costBusy} onChange={e=>{setFrom(e.target.value);onOffsetChange(0);onSelect(null)}}/></label>
    <label><span>По</span><input type="date" value={to} disabled={costBusy} onChange={e=>{setTo(e.target.value);onOffsetChange(0);onSelect(null)}}/></label>
    <label><span>Поиск</span><input value={query} placeholder="Номер заказа, клиент или телефон" onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){onOffsetChange(0);onSelect(null);setSearch(query.trim())}}}/></label>
    <label><span>Отправка</span><select value={shippingStatus} onChange={e=>{setShippingStatus(e.target.value);onOffsetChange(0);onSelect(null)}}><option value="all">Все</option><option value="not_sent">Не отправлен</option><option value="sent">Отправлен</option></select></label>
   </div>
   <div className="actions"><button type="button" className="secondary" disabled={costBusy} onClick={()=>{setFrom(today.slice(0,4)+'-01-01');setTo(today);onOffsetChange(0);onSelect(null);setRevision(v=>v+1)}}>Год</button><button type="button" className="secondary" disabled={costBusy} onClick={()=>{onOffsetChange(0);onSelect(null);setSearch(query.trim());setRevision(v=>v+1)}}>Показать</button><button type="button" className="secondary" disabled={costBusy} onClick={()=>{setFrom(today.slice(0,7)+'-01');setTo(today);setQuery('');setSearch('');setShippingStatus('all');onOffsetChange(0);onSelect(null)}}>Сбросить</button><button type="button" className="primary" onClick={onCreate}>Создать оптовый заказ</button></div>
  </div>
  {error?<p role="alert">{error}</p>:loading?<p role="status">Загрузка заказов…</p>:null}
  {selected!==null&&<dialog ref={dialogRef} className="order-step-card" id="wholesale-cost-details" aria-labelledby="wholesale-cost-title" onCancel={e=>{e.preventDefault();if(!costBusy)onSelect(null)}} onClick={e=>{if(e.target===e.currentTarget&&!costBusy)onSelect(null)}} style={{width:'min(980px, calc(100vw - 32px))',maxHeight:'85dvh',overflow:'auto',margin:'auto',padding:20,border:'1px solid #cbd5e1',borderRadius:16,boxShadow:'0 20px 80px #0004',color:'inherit',background:'var(--card, #fff)'}}><style>{'#wholesale-cost-details::backdrop{background:rgba(15,23,42,.55)}'}</style><div className="actions" style={{justifyContent:'space-between',alignItems:'center'}}><h3 id="wholesale-cost-title">Себестоимость и прибыль по товарам</h3><button className="secondary compact" disabled={costBusy} onClick={()=>{onSelect(null);setCostDraft(null)}}>Закрыть</button></div>
   <div className="actions"><button type="button" className="secondary compact" onClick={()=>setCreativeOpen(v=>!v)}>{creativeOpen?'Скрыть рекламный источник':'Рекламный источник'}</button></div>
   {creativeOpen&&<OrderCreativeCorrection key={selected} apiFetch={apiFetch} orderId={selected}/>}
   {detailError?<p role="alert">{detailError}</p>:!detail?<p>Загрузка…</p>:!detail.reconciled?<p>Расчёт требует проверки.</p>:<div className="table-shell" style={{overflowX:'auto'}}><table className="data-table" style={{minWidth:760,width:'100%'}}><thead><tr>{['Товар','Кол-во','Продажа','Себест. за шт.','Себестоимость','Прибыль','Маржа'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{detail.lines.map(l=><tr key={l.itemId}><td>{l.productName}</td><td>{l.quantity}</td><td>{money(l.saleAmount)}</td><td>{money(l.unitCostSnapshot)}{costCorrectionEnabled&&<div><button type="button" className="secondary compact" disabled={costBusy} onClick={()=>{setCostError('');setCostDraft({line:l,value:l.unitCostSnapshot===null?'':String(l.unitCostSnapshot),reason:'',requestId:crypto.randomUUID()})}}>Исправить</button></div>}</td><td>{money(l.cost)}</td><td>{money(l.grossProfit)}</td><td>{percent(l.marginPercent)}</td></tr>)}</tbody></table></div>}
   {costCorrectionEnabled&&costDraft&&<div className="order-step-card"><h3>Коррекция себестоимости</h3><div>{costDraft.line.productName} · текущая за шт.: {money(costDraft.line.unitCostSnapshot)}</div><div className="form-grid"><label><span>Новая себестоимость за шт.</span><input type="number" min="0" max="1000000000" step="1" value={costDraft.value} disabled={costBusy} onChange={e=>setCostDraft(d=>d?{...d,value:e.target.value,requestId:crypto.randomUUID()}:null)}/></label><label><span>Причина</span><input maxLength={500} value={costDraft.reason} disabled={costBusy} onChange={e=>setCostDraft(d=>d?{...d,reason:e.target.value,requestId:crypto.randomUUID()}:null)}/></label></div>{costError&&<p role="alert">{costError}</p>}<div className="actions"><button className="primary" disabled={costBusy} onClick={()=>void saveCost()}>{costBusy?'Сохраняю…':'Сохранить'}</button><button className="secondary" disabled={costBusy} onClick={()=>setCostDraft(null)}>Отмена</button></div></div>}
   {costCorrectionEnabled&&!!detail?.costHistory?.length&&<><button className="secondary compact" onClick={()=>setCostHistoryOpen(v=>!v)}>{costHistoryOpen?'Скрыть историю':'История себестоимости'}</button>{costHistoryOpen&&<div style={{overflowX:'auto'}}><table className="data-table"><thead><tr>{['Дата','Товар','Было за шт.','Стало за шт.','Причина','Пользователь'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{detail.costHistory.map(h=><tr key={h.request_id}><td>{h.created_at}</td><td>{h.product_name}</td><td>{money(h.previous_cost)}</td><td>{money(h.next_cost)}</td><td>{h.reason}</td><td>{h.actor_user_id}</td></tr>)}</tbody></table></div>}</>}
  </dialog>}
 </article>
}

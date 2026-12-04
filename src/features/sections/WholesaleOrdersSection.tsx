import {useEffect,useState} from 'react'
import {formatLocalDateInput,formatMoney} from '../../app/utils'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
type Order={id:number;external_id:string;order_date:string;customer_name:string|null;customer_phone:string|null;city:string|null;total_amount:number;received_amount:number;debt_amount:number;quantity:number;cost:number|null;grossProfit:number|null;marginPercent:number|null;reconciled:boolean;unknown_lines:number;shipping_status:string}
type Line={itemId:number;productName:string;quantity:number;saleAmount:number;unitCostSnapshot:number|null;cost:number|null;grossProfit:number|null;marginPercent:number|null}
type CostAudit={request_id:string;product_name:string;previous_cost:number|null;next_cost:number;reason:string;actor_user_id:number;created_at:string}
type Detail={orderId:number;reconciled:boolean;lines:Line[];costHistory?:CostAudit[]}
type CostDraft={line:Line;value:string;reason:string;requestId:string}
type Summary={sales_channel?:string;order_count:number;sales:number;debt:number;payments:number;refunds:number;delivery:number;netCash:number}
const money=(v:number|null)=>v===null?'—':formatMoney(v)
const percent=(v:number|null)=>v===null?'—':v.toFixed(2)+'%'
async function load<T>(apiFetch:Fetcher,path:string,signal:AbortSignal):Promise<T>{
 const response=await apiFetch(path,{signal})
 const data=await response.json()
 if(!response.ok||!data.ok)throw new Error(data.message||'Не удалось загрузить данные.')
 return data as T
}
export function WholesaleOrdersSection({apiFetch,isAdmin,costCorrectionEnabled=false,onCreate,onOpenOrder,refreshRevision=0}:{apiFetch:Fetcher;isAdmin:boolean;costCorrectionEnabled?:boolean;onCreate:()=>void;onOpenOrder:(id:number)=>Promise<boolean>;refreshRevision?:number}){
 const today=formatLocalDateInput()
 const [from,setFrom]=useState(today.slice(0,7)+'-01'),[to,setTo]=useState(today)
 const [offset,setOffset]=useState(0),[page,setPage]=useState<{orders:Order[];hasMore:boolean}|null>(null)
 const [detail,setDetail]=useState<Detail|null>(null),[selected,setSelected]=useState<number|null>(null)
 const [error,setError]=useState(''),[detailError,setDetailError]=useState(''),[revision,setRevision]=useState(0)
 const [costDraft,setCostDraft]=useState<CostDraft|null>(null),[costBusy,setCostBusy]=useState(false),[costError,setCostError]=useState(''),[costHistoryOpen,setCostHistoryOpen]=useState(false)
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
 const [summary,setSummary]=useState<{rows:Summary[];all:Summary}|null>(null),[summaryError,setSummaryError]=useState('')
 useEffect(()=>{
  const controller=new AbortController()
  setPage(null);setError('')
  if(!from||!to||from>to){setError('Проверьте период.');return}
  load<{orders:Order[];hasMore:boolean}>(apiFetch,'/api/wholesale/orders?'+new URLSearchParams({from,to,offset:String(offset)}),controller.signal)
   .then(value=>{if(!controller.signal.aborted)setPage(value)}).catch(e=>{if(!controller.signal.aborted)setError(String(e.message||e))})
  return ()=>controller.abort()
 },[apiFetch,from,to,offset,revision,refreshRevision])
 useEffect(()=>{
  const controller=new AbortController()
  setDetail(null);setDetailError('')
  if(selected!==null)load<Detail>(apiFetch,'/api/wholesale/orders/'+selected,controller.signal)
   .then(value=>{if(!controller.signal.aborted)setDetail(value)}).catch(e=>{if(!controller.signal.aborted)setDetailError(String(e.message||e))})
  return ()=>controller.abort()
 },[apiFetch,selected,revision,refreshRevision])
 useEffect(()=>{
  const controller=new AbortController()
  setSummary(null);setSummaryError('')
  if(isAdmin&&from&&to&&from<=to)load<{rows:Summary[];all:Summary}>(apiFetch,'/api/wholesale/summary?'+new URLSearchParams({from,to}),controller.signal)
   .then(value=>{if(!controller.signal.aborted)setSummary(value)}).catch(e=>{if(!controller.signal.aborted)setSummaryError(String(e.message||e))})
  return ()=>controller.abort()
 },[apiFetch,isAdmin,from,to,revision,refreshRevision])
 return <article className="card wide sector-orders" id="wholesale-list">
  <div className="create-hero"><div><div className="card-label">Оптовые заказы</div></div><button className="primary" type="button" onClick={onCreate}>Создать оптовый заказ</button></div>
  <div className="form-grid edit-grid">
   <label><span>С</span><input type="date" value={from} disabled={costBusy} onChange={e=>{setFrom(e.target.value);setOffset(0);setSelected(null);setCostDraft(null)}}/></label>
   <label><span>По</span><input type="date" value={to} disabled={costBusy} onChange={e=>{setTo(e.target.value);setOffset(0);setSelected(null);setCostDraft(null)}}/></label>
   <button type="button" className="secondary" onClick={()=>setRevision(v=>v+1)}>Обновить</button>
  </div>
  {error?<p role="alert">{error}</p>:!page?<p>Загрузка…</p>:<>
   <div style={{overflowX:'auto'}}><table><thead><tr>{['Заказ','Дата','Клиент','Город','Кол-во','Сумма','Себестоимость','Валовая прибыль','Маржа','Оплачено','Долг','Действия'].map(x=><th key={x}>{x}</th>)}</tr></thead>
   <tbody>{page.orders.map(o=><tr key={o.id}><td><button className="secondary compact" type="button" disabled={costBusy} onClick={()=>{setSelected(o.id);setCostDraft(null);setCostError('');setCostHistoryOpen(false)}}>{o.external_id}</button></td><td>{o.order_date}</td><td>{o.customer_name||'—'}{o.customer_phone&&<div>{o.customer_phone}</div>}</td><td>{o.city||'—'}</td><td>{o.quantity}</td><td>{money(o.total_amount)}</td><td>{money(o.cost)}</td><td>{money(o.grossProfit)}</td><td>{percent(o.marginPercent)}</td><td>{money(o.received_amount)}</td><td>{money(o.debt_amount)}</td><td><button className="secondary compact" type="button" onClick={()=>void onOpenOrder(o.id)}>Открыть</button></td></tr>)}</tbody></table></div>
   {!page.orders.length&&<p>Заказов за выбранный период нет.</p>}
   <div className="actions"><button className="secondary" disabled={offset===0} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Назад</button><span>Страница {Math.floor(offset/50)+1}</span><button className="secondary" disabled={!page.hasMore} onClick={()=>setOffset(v=>v+50)}>Далее</button></div>
  </>}
  {selected!==null&&<section className="order-step-card"><div className="actions"><h3>Состав заказа</h3><button className="secondary compact" disabled={costBusy} onClick={()=>{setSelected(null);setCostDraft(null)}}>Закрыть</button></div>
   {detailError?<p role="alert">{detailError}</p>:!detail?<p>Загрузка…</p>:!detail.reconciled?<p>Расчёт требует проверки.</p>:<div style={{overflowX:'auto'}}><table><thead><tr>{['Товар','Кол-во','Продажа','Себест. за шт.','Себестоимость','Прибыль','Маржа'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{detail.lines.map(l=><tr key={l.itemId}><td>{l.productName}</td><td>{l.quantity}</td><td>{money(l.saleAmount)}</td><td>{money(l.unitCostSnapshot)}{costCorrectionEnabled&&<div><button type="button" className="secondary compact" disabled={costBusy} onClick={()=>{setCostError('');setCostDraft({line:l,value:l.unitCostSnapshot===null?'':String(l.unitCostSnapshot),reason:'',requestId:crypto.randomUUID()})}}>Исправить</button></div>}</td><td>{money(l.cost)}</td><td>{money(l.grossProfit)}</td><td>{percent(l.marginPercent)}</td></tr>)}</tbody></table></div>}
   {costCorrectionEnabled&&costDraft&&<div className="order-step-card"><h3>Коррекция себестоимости</h3><div>{costDraft.line.productName} · текущая за шт.: {money(costDraft.line.unitCostSnapshot)}</div><div className="form-grid"><label><span>Новая себестоимость за шт.</span><input type="number" min="0" max="1000000000" step="1" value={costDraft.value} disabled={costBusy} onChange={e=>setCostDraft(d=>d?{...d,value:e.target.value,requestId:crypto.randomUUID()}:null)}/></label><label><span>Причина</span><input maxLength={500} value={costDraft.reason} disabled={costBusy} onChange={e=>setCostDraft(d=>d?{...d,reason:e.target.value,requestId:crypto.randomUUID()}:null)}/></label></div>{costError&&<p role="alert">{costError}</p>}<div className="actions"><button className="primary" disabled={costBusy} onClick={()=>void saveCost()}>{costBusy?'Сохраняю…':'Сохранить'}</button><button className="secondary" disabled={costBusy} onClick={()=>setCostDraft(null)}>Отмена</button></div></div>}
   {costCorrectionEnabled&&!!detail?.costHistory?.length&&<><button className="secondary compact" onClick={()=>setCostHistoryOpen(v=>!v)}>{costHistoryOpen?'Скрыть историю':'История себестоимости'}</button>{costHistoryOpen&&<div style={{overflowX:'auto'}}><table className="data-table"><thead><tr>{['Дата','Товар','Было за шт.','Стало за шт.','Причина','Пользователь'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{detail.costHistory.map(h=><tr key={h.request_id}><td>{h.created_at}</td><td>{h.product_name}</td><td>{money(h.previous_cost)}</td><td>{money(h.next_cost)}</td><td>{h.reason}</td><td>{h.actor_user_id}</td></tr>)}</tbody></table></div>}</>}
  </section>}
  {isAdmin&&<section className="order-step-card"><h3>Сводка продаж</h3>{summaryError?<p role="alert">{summaryError}</p>:!summary?<p>Загрузка…</p>:<div style={{overflowX:'auto'}}><table><thead><tr>{['Канал','Заказы','Продажи','Долг заказов','Оплаты','Возвраты','Доставка','Чистые поступления'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{[...summary.rows,summary.all].map((s,i)=><tr key={i}><td>{s.sales_channel==='retail'?'Розница':s.sales_channel==='wholesale'?'Опт':'Всего'}</td><td>{s.order_count}</td>{[s.sales,s.debt,s.payments,s.refunds,s.delivery,s.netCash].map((v,j)=><td key={j}>{money(v)}</td>)}</tr>)}</tbody></table></div>}</section>}
 </article>
}

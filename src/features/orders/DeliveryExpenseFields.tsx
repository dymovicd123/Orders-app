import { useEffect,useRef,useState,type FormEvent } from 'react'
import type { DeliveryExpense,OrderRecord } from '../../app/types'
import { formatLocalDateInput,formatMoney } from '../../app/utils'
import './DeliveryExpenseFields.css'

type FieldsProps={entries:DeliveryExpense[];methods:string[];defaultDate:string;disabled?:boolean;step?:number;onChange:(entries:DeliveryExpense[])=>void}
export function DeliveryExpenseFields({entries,methods,defaultDate,disabled,step,onChange}:FieldsProps){
  const blank=()=>({date:defaultDate,method:'',amount:0})
  const visible=entries.length?entries:[blank()]
  const total=entries.reduce((sum,row)=>sum+(Number(row.amount)||0),0)
  const change=(index:number,patch:Partial<DeliveryExpense>)=>onChange(visible.map((row,i)=>i===index?{...row,...patch}:row))
  return <div className="stack">
    <div className="order-step-head order-step-head-split">
      <div className="order-step-head-main">
        {step!==undefined&&<div className="order-step-index">{step}</div>}
        <div><h3>Расход на доставку</h3><span className="muted">Необязательно · Итого: {formatMoney(total)} ₸</span></div>
      </div>
      <button className="secondary compact" type="button" disabled={disabled||visible.length>=20} onClick={()=>onChange([...visible,blank()])}>+ Добавить способ оплаты</button>
    </div>
    {visible.map((row,index)=><div className="mini-item order-payment-card delivery-expense-card" key={index}>
      <div className="mini-item-head"><strong>Расход {index+1}</strong>{entries.length>0&&<button type="button" className="ghost danger compact" disabled={disabled} onClick={()=>onChange(entries.filter((_,i)=>i!==index))}>Удалить</button>}</div>
      <div className="subgrid order-payment-grid">
        <label><span>Дата</span><input type="date" max={formatLocalDateInput()} value={row.date} disabled={disabled} onChange={e=>change(index,{date:e.target.value})}/></label>
        <label><span>Способ оплаты</span><select value={row.method} disabled={disabled} onChange={e=>change(index,{method:e.target.value})}>
          <option value="">Выберите способ</option>
          {[...new Set([...methods,...(row.method?[row.method]:[])])].map(method=><option key={method} value={method}>{method}</option>)}
        </select></label>
        <label><span>Сумма, ₸</span><input type="number" min="0" max="1000000000" step="1" placeholder="0" value={row.amount||''} disabled={disabled} onChange={e=>change(index,{amount:Number(e.target.value)})}/></label>
      </div>
    </div>)}
  </div>
}

type ModalProps={order:OrderRecord;methods:string[];apiFetch:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;onClose:()=>void;onSaved:()=>void}
export function DeliveryExpenseModal({order,methods,apiFetch,onClose,onSaved}:ModalProps){
  const [entries,setEntries]=useState<DeliveryExpense[]>([])
  const [revision,setRevision]=useState(0)
  const [loading,setLoading]=useState(true)
  const [loaded,setLoaded]=useState(false)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const savingRef=useRef(false)
  const requestRef=useRef<{fingerprint:string;id:string}|null>(null)
  const url='/api/orders/'+order.id+'/delivery-expenses'
  useEffect(()=>{
    let active=true
    void (async()=>{
      try{
        const response=await apiFetch(url)
        const body=await response.json()
        if(!response.ok||!body.ok)throw new Error(body.message||'Не удалось загрузить расходы.')
        if(active){setEntries(body.entries);setRevision(body.revision);setLoaded(true)}
      }catch(err){if(active)setError(err instanceof Error?err.message:'Не удалось загрузить расходы.')}
      finally{if(active)setLoading(false)}
    })()
    return()=>{active=false}
  },[apiFetch,url])
  const save=async(event:FormEvent)=>{
    event.preventDefault()
    if(!loaded||savingRef.current)return
    const rows=entries.filter(row=>row.amount!==0)
    if(rows.some(row=>!row.method.trim()||!row.date||!Number.isSafeInteger(row.amount)||row.amount<=0||row.amount>1000000000)){setError('Проверьте сумму, дату и способ оплаты.');return}
    const payload={entries:rows,expectedRevision:revision}
    const fingerprint=JSON.stringify(payload)
    if(requestRef.current?.fingerprint!==fingerprint)requestRef.current={fingerprint,id:crypto.randomUUID()}
    savingRef.current=true;setSaving(true);setError('')
    try{
      const response=await apiFetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,requestId:requestRef.current.id})})
      const body=await response.json()
      if(!response.ok||!body.ok)throw new Error(body.message||'Не удалось сохранить расходы.')
      onSaved()
    }catch(err){setError(err instanceof Error?err.message:'Не удалось сохранить расходы.')}
    finally{savingRef.current=false;setSaving(false)}
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!savingRef.current)onClose()}}>
    <div className="modal-card" style={{maxWidth:660,maxHeight:"88vh",overflowY:"auto"}} role="dialog" aria-modal="true" aria-label="Расход на доставку">
      <div className="modal-head"><div><h3>{order.external_id}</h3></div><button type="button" className="secondary compact" disabled={saving} onClick={onClose}>Закрыть</button></div>
      {loading?<p>Загрузка…</p>:<form onSubmit={save} className="stack">
        {loaded&&<DeliveryExpenseFields entries={entries} methods={methods} defaultDate={formatLocalDateInput()} disabled={saving} onChange={setEntries}/>}
        {error&&<p className="error" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" disabled={saving} onClick={onClose}>Отмена</button><button type="submit" className="primary" disabled={!loaded||saving}>Сохранить</button></div>
      </form>}
    </div>
  </div>
}

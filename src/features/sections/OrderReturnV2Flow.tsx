import {SectionJump} from '../../components/mobile/MobileWorkspace'
import {ReturnV2PaymentRow,ReturnV2SplitPayment,validSplit,splitMoneyParts,type SplitMoneyDraft} from './ReturnV2SplitPayment'
import {useEffect,useMemo,useRef,useState} from 'react'
import {OrderReturnV2Cancellation} from './OrderReturnV2Cancellation'
import {returnV2PreviewMode,type ReturnV2UiMode} from './returnV2UiMode'

type Line={
 orderItemId:number;productName:string;sourceType:string;
 gender:string;color:string;material:string;length:string;size:string;
 proposedAction:'physical_return_pending'|'cancel_unshipped_reservation'|'cancel_unresolved_reservation'|'cancel_workshop_obligation'|'cancel_unreserved_obligation'|'needs_review';
 status:string;message:string;requiresReview:boolean;availableQuantity:number;
 selectedQuantity:number;soldUnitPrice:number;selectedSaleValue:number
}
type Preview={
 enabled:boolean;eligible:boolean;exclusive?:boolean;reason?:string|null;
 historicalReconciliation?:{saleReduction:number;quantity:number;alreadyRefunded:number;aggregatePricing?:boolean}|null;
 evidence:{orderVersion:string;lines:Line[]};
 finance:{currentSale:number;paidIn:number;paidOut:number;netHeld:number;
   maxRefund:number;customerDebt:number;customerOverpay:number};
 cancellation?:{postingId:number;returnId:number;refundAmount:number;
   hasSent:boolean;hasUnsent:boolean;available:boolean;reason:string}|null
}
type Props={
 order:{id:number;external_id:string}|null;
 formatMoney:(n:number)=>string;
 SmartPickerInput:any;paymentMethods:any[];
 onSaved:(saved:{returnId:number;cashRefund:number;remainingSale:number;receipt?:{receiptPending?:boolean}})=>void;
 onCancelled:()=>void;
 onOrderHistory?:()=>void
 onBack:()=>void
}
type Intent='pending'|'warehouse'|'boutique'|'no_stock'

const labels:Record<Intent,string>={
 pending:'Ещё не получили — ожидаем возврат',
 warehouse:'Уже получили — добавить на склад',
 boutique:'Уже получили — добавить в бутик',
 no_stock:'Уже получили — без добавления в остатки'
}
function returnV2Characteristics(line:Line):string {
  const fields:[string,string][]=[
    ['Пол',line.gender],['Цвет',line.color],['Материал',line.material],
    ['Длина',line.length],['Размер/возраст',line.size],
  ]
  return fields.filter(([,value])=>String(value||'').trim())
    .map(([label,value])=>`${label}: ${String(value).trim()}`).join(' · ')
    ||'Характеристики не указаны'
}
const money=(n:unknown)=>Number.isFinite(Number(n))?Math.max(0,Math.trunc(Number(n))):0
async function loadJson(res:Response){
 const payload=await res.json().catch(()=>({ok:false,message:'Сервер вернул некорректный ответ.'}))
 if(!res.ok||payload.ok===false&&!payload.contractPosted)
   throw new Error(String(payload.message||'Операция не проведена. Обновите форму.'))
 return payload
}
export function OrderReturnV2Flow({
 order,formatMoney,SmartPickerInput,paymentMethods,onSaved,onCancelled,onBack,onOrderHistory
}:Props){
 const orderId=Number(order?.id||0)
 const [preview,setPreview]=useState<Preview|null>(null)
 const [fetching,setFetching]=useState(false)
 const [eligible,setEligible]=useState(false)
 const [viewMode,setViewMode]=useState<ReturnV2UiMode>('checking')
 const [error,setError]=useState('')
 const [selections,setSelections]=useState<Record<number,number>>({})
 const [intents,setIntents]=useState<Record<number,Intent>>({})
 const [primaryAmount,setPrimaryAmount]=useState(0)
 const [manualRefund,setManualRefund]=useState(false)
 const [refundMethod,setRefundMethod]=useState('')
 const [split,setSplit]=useState<SplitMoneyDraft>(null)
 const [loadedMethods,setLoadedMethods]=useState<string[]>([])
 const [methodsState,setMethodsState]=useState<'loading'|'ready'|'error'>('loading')
 const [methodsRetry,setMethodsRetry]=useState(0)
 const suppliedMethods=(paymentMethods||[]).filter((v):v is string=>typeof v==='string'&&Boolean(v.trim()))
 const availableMethods=suppliedMethods.length?suppliedMethods:loadedMethods
 const haveSuppliedMethods=suppliedMethods.length>0
 useEffect(()=>{
   if(!orderId||haveSuppliedMethods)return
   const controller=new AbortController()
   setMethodsState('loading');setLoadedMethods([])
   fetch('/api/reference-data',{credentials:'same-origin',cache:'no-store',signal:controller.signal}).then(async response=>{
     if(!response.ok)throw Error('Справочник недоступен')
     const data=await response.json()
     const methods=Array.isArray(data.paymentMethods)?data.paymentMethods.filter((v:unknown)=>typeof v==='string'&&v.trim()):[]
     if(data.ok!==true||!methods.length)throw Error('Нет активных способов оплаты')
     if(!controller.signal.aborted){setLoadedMethods([...new Set<string>(methods)]);setMethodsState('ready')}
   }).catch(()=>{if(!controller.signal.aborted)setMethodsState('error')})
   return ()=>controller.abort()
 },[orderId,haveSuppliedMethods,methodsRetry])
 const refundAmount=primaryAmount+(split?.amount||0)
 const [busy,setBusy]=useState(false)
 const [committed,setCommitted]=useState<any|null>(null)
 const [unknownResult,setUnknownResult]=useState(false)
 const [historyConfirmed,setHistoryConfirmed]=useState(false)
 const requestRef=useRef('')
 const loadedOrderRef=useRef(0)
 const lines=preview?.evidence.lines||[]
 const reviewCount=lines.filter(line=>line.requiresReview).length
 const maxRefund=preview?.finance.maxRefund||0
 const selectedLines=useMemo(()=>lines.filter(line=>
   !line.requiresReview && money(selections[line.orderItemId])>0
 ).map(line=>({...line,selected:Math.min(money(selections[line.orderItemId]),line.availableQuantity)})),
 [lines,selections])
 const selectedSale=selectedLines.reduce((n,line)=>n+line.selected*line.soldUnitPrice,0)
 const finalSale=Math.max(0,(preview?.finance.currentSale||0)-selectedSale)
 const projectedHeld=(preview?.finance.netHeld||0)-refundAmount
 const projectedDebt=Math.max(0,finalSale-projectedHeld)
 const projectedOverpay=Math.max(0,projectedHeld-finalSale)
 const selectedQuantity=selectedLines.reduce((n,line)=>n+line.selected,0)
 const setQuantity=(id:number,qty:number)=>{
   setSelections(current=>({...current,[id]:qty}))
   requestRef.current=''
 }
 const setReceipt=(id:number,intent:Intent)=>{
   setIntents(current=>({...current,[id]:intent}))
   requestRef.current=''
 }
 const refresh=async(id:number,signal?:AbortSignal)=>{
   setFetching(true);setError('')
   if(!preview){
     setViewMode('checking')
   }
   try{
     const response=await fetch(`/api/orders/${id}/returns/v2/preview`,{
       credentials:'same-origin',cache:'no-store',signal
     })
     const body=await response.json()
     if(signal?.aborted||loadedOrderRef.current!==id)return
     const nextMode=returnV2PreviewMode(body,response.ok)
     if(nextMode==='error')throw new Error(body?.enabled===false
       ?'На сервере отключён Return V2. Оформление остановлено: старая форма не используется. Сообщите администратору.'
       :String(body?.message||'Сервер не подтвердил режим Return V2. Операция остановлена.'))
     const data=body as Preview
     setPreview(data);setHistoryConfirmed(false)
     setUnknownResult(false)
     setViewMode('v2')
     setEligible(Boolean(data.eligible))
     // Every enabled order gets a visible version-aware result, including
     // review-only items. An unsafe fallback to V1 must never occur.
     const selected:Record<number,number>={}
     const receipt:Record<number,Intent>={}
     for(const item of data.evidence.lines){
       selected[item.orderItemId]=item.requiresReview?0:item.availableQuantity
       receipt[item.orderItemId]='pending'
     }
     setSelections(selected);setIntents(receipt)
     const sale=data.evidence.lines.reduce((n,item)=>
       n+(item.requiresReview?0:item.availableQuantity*item.soldUnitPrice),0)
     setPrimaryAmount(Math.min(sale,data.finance.maxRefund))
     setManualRefund(false);setRefundMethod('');setSplit(null)
     requestRef.current=''
   }catch(e){
     if(signal?.aborted||loadedOrderRef.current!==id)return
     setError(e instanceof Error?e.message:'Проверка заказа недоступна.')
     setPreview(null);setViewMode('error');setEligible(false)
     // Failed previews must not silently expose a V1 write path.
   }finally{
     if(loadedOrderRef.current===id&&!signal?.aborted)setFetching(false)
   }
 }
 useEffect(()=>{
   loadedOrderRef.current=orderId
   setCommitted(null);setUnknownResult(false);setPreview(null);setViewMode('checking')
   setEligible(false);setError('');setRefundMethod('');setSplit(null);requestRef.current=''
   if(!orderId)return
   const ac=new AbortController()
   void refresh(orderId,ac.signal)
   return ()=>ac.abort()
 },[orderId])
 useEffect(()=>{
   if(!manualRefund&&preview&&!committed){
     const amount=Math.min(selectedSale,maxRefund)
     setPrimaryAmount(amount)
     if(!amount){setRefundMethod('');setSplit(null)}
   }
 },[selectedSale,maxRefund,manualRefund,preview,committed])
 async function submit(){
   if(!orderId||!preview||busy||committed)return
   const historicalOnly=Boolean(preview.historicalReconciliation&&historyConfirmed)
   if(!historicalOnly&&(!selectedLines.length||selectedQuantity===0)){
     setError('Выберите хотя бы один подтверждённый товар.');return
   }
   if(!Number.isSafeInteger(refundAmount)||refundAmount<0||refundAmount>maxRefund){
     setError('Сумма возврата должна быть целой и не превышать полученные деньги.');return
   }
   if(refundAmount>0&&(!availableMethods.includes(refundMethod)||(split&&!availableMethods.includes(split.method)))){
     setError('Выберите активные способы оплаты из справочника.');return
   }
   if(refundAmount>0&&(!availableMethods.includes(refundMethod)||(split&&!availableMethods.includes(split.method)))){
     setError('Выберите способ фактического возврата денег.');return
   }
   if(refundAmount>0&&!validSplit(refundAmount,refundMethod,split)){setError('Укажите другой второй способ и сумму меньше общей выплаты.');return}
   if(refundAmount===0&&split){setError('Уберите второй способ при нулевой выплате.');return}
   if(!requestRef.current)requestRef.current=`v2-ui:${crypto.randomUUID()}`
   setBusy(true);setError('');setUnknownResult(false)
   try{
     const res=await fetch(`/api/orders/${orderId}/returns/v2`,{
       method:'POST',credentials:'same-origin',
       headers:{'Content-Type':'application/json'},
       body:JSON.stringify({
         requestId:requestRef.current,
         expectedOrderVersion:preview.evidence.orderVersion,
         items:selectedLines.map(line=>({
           orderItemId:line.orderItemId,quantity:line.selected,
           receiptIntent:line.proposedAction==='physical_return_pending'
             ?intents[line.orderItemId]||'pending':'pending'
         })),
         refundAmount,refundMethod:refundAmount>0?refundMethod:'',refundParts:splitMoneyParts(refundAmount,refundMethod,split),...(historicalOnly?{historicalBaselineOnly:true,...(preview.historicalReconciliation?.aggregatePricing?{historicalAggregateOnly:true}:{})}:{})
       })
     })
     if(res.status===409){
       const rejected=await res.clone().json().catch(()=>null)
       if(rejected?.code==='return_v2_not_eligible'){
         requestRef.current=''
         setEligible(false)
         setUnknownResult(false)
         setError('Заказ изменился в другой вкладке или после операции. Нажмите «Обновить данные», чтобы увидеть актуальный состав покупки. Ничего повторно не сохранено.')
         return
       }
     }
     const saved=await loadJson(res)
     if(saved.contractPosted===true){
       setCommitted(saved)
       onSaved(saved)
     }else throw new Error('Подтверждение записи не получено. Повторите исходный запрос.')
   }catch(e){
     const msg=e instanceof Error?e.message:'Не удалось подтвердить сохранение.'
     setError(msg)
     // Retain this requestId. A network failure may occur after the D1
     // commit; another ID could create a second contract.
     // After a POST begins, any lost response may hide a committed Return.
     // Lock the exact payload until idempotent replay confirms the outcome.
     setUnknownResult(true)
   }finally{setBusy(false)}
 }
 if(!orderId)return null
 if(viewMode==='checking')return <section className="mini-panel debt-form-panel" aria-label="Проверка Return V2" aria-busy="true">
   <div className="mini-panel-head">
     <div><h3 data-return-form-title tabIndex={-1}>Проверка товаров и остатков</h3>
       <p className="mini-panel-note">Проверяем фактическую отправку, резерв и деньги перед оформлением возврата.</p>
     </div>
     <button className="secondary compact" type="button" onClick={onBack}>Назад к заказам</button>
   </div>
 </section>
 if(viewMode==='error'&&/Старый возврат относится к денежному обмену/.test(error||'')){
   return <section className="mini-panel debt-form-panel return-exchange-review" aria-label="Проверка выплаты при обмене">
     <div role="alert">
       <h3 data-return-form-title tabIndex={-1}>По заказу уже была выплата при обмене</h3>
       <p>Заказ №{order?.external_id||orderId}</p>
       <p>Новый возврат не оформлен. Не удалось сверить выплату с данными обмена. Передайте администратору номер заказа для проверки.</p>
     </div>
     <div className="return-review-actions">
       {onOrderHistory&&<button type="button" className="primary" onClick={onOrderHistory}>История по заказу</button>}
       <button type="button" className="secondary" onClick={onBack}>К заказам</button>
       <button type="button" className="secondary" disabled={fetching} onClick={()=>void refresh(orderId)}>Повторить проверку</button>
     </div>
   </section>
 }
 if(viewMode==='error')return <section className="mini-panel debt-form-panel" aria-label="Ошибка проверки Return V2">
   <div className="mini-panel-head">
     <div><h3 data-return-form-title tabIndex={-1}>Возврат · требуется проверка</h3>
       <p className="mini-panel-note">Не удалось проверить заказ. Пока проверка не пройдена, возврат не оформляется.</p>
     </div>
     <button className="secondary compact" type="button" onClick={onBack}>Назад к заказам</button>
   </div>
   <div className="history-note is-danger" role="alert">
     <strong>Не удалось проверить заказ №{order?.external_id||orderId}</strong>
     <span>{error||'Проверьте соединение и повторите запрос.'}</span>
   </div>
   <button className="secondary compact" type="button" disabled={fetching}
     onClick={()=>void refresh(orderId)}>{fetching?'Проверяем…':'Повторить проверку'}</button>
 </section>
 return <section className="mini-panel debt-form-panel return-v2-panel" aria-label="Оформление возврата">
   <div className="mini-panel-head">
     <div>
       <h3 data-return-form-title tabIndex={-1}>Возврат заказа №{order?.external_id||orderId}</h3>
       {eligible?<p className="mini-panel-note">Оставьте возвращаемые позиции, проверьте получение и сумму.</p>:<p role="alert">{preview?.reason||'Проверка не пройдена.'} Передайте администратору номер заказа и причину. До уточнения ничего не изменено.</p>}
     </div>
     <div className="mini-panel-actions">
       <button type="button" className="secondary compact" disabled={busy||Boolean(committed)||unknownResult||fetching}
         onClick={()=>void refresh(orderId)}>{fetching?'Проверяю…':'Обновить данные'}</button>
       <button type="button" className="secondary compact" onClick={onBack}>Назад к заказам</button>
     </div>
   </div>
   {!eligible?<div className="return-v2-notice" role="status">
      <strong>{lines.length===0?'Нет товаров для возврата':'Сейчас нельзя оформить выбранные товары'}</strong>
      {preview?.reason&&<span>{preview.reason}</span>}
     </div>:reviewCount>0?<div className="return-v2-notice" role="status">
       <span>{reviewCount} {reviewCount===1?'позиция требует':'позиции требуют'} уточнения. Остальные товары можно оформить без ожидания.</span>
     </div>:null}
   {preview?<div className="return-v2-finance-overview">
      <div><span>Стоимость товаров до возврата</span><strong>{formatMoney(preview.finance.currentSale)} ₸</strong></div>
      {preview.finance.paidOut>0&&<>
        <div><span>Всего получено</span><strong>{formatMoney(preview.finance.paidIn)} ₸</strong></div>
        <div><span>Уже выплачено с учётом обменов</span><strong>{formatMoney(preview.finance.paidOut)} ₸</strong></div>
      </>}
      <div><span>Деньги у магазина</span><strong>{formatMoney(preview.finance.netHeld)} ₸</strong></div>
      <div><span>Долг клиента сейчас</span><strong>{formatMoney(preview.finance.customerDebt)} ₸</strong></div>
   </div>:null}
   {preview?.historicalReconciliation&&!committed?<div className="return-v2-final-check" role="note">
      <strong>Учесть ранее возвращённые товары</strong>
      <span>Все {preview.historicalReconciliation.quantity} шт. уже возвращены и приняты. Уменьшение стоимости старой покупки: {formatMoney(preview.historicalReconciliation.saleReduction)} ₸. Новая выплата и складская приёмка: 0.</span>
      <label><input type="checkbox" checked={historyConfirmed} disabled={busy||unknownResult} onChange={e=>{setHistoryConfirmed(e.target.checked);requestRef.current=''}}/> Подтверждаю сверку прежнего полного возврата.</label>
      <button className="primary" type="button" disabled={busy||!historyConfirmed} onClick={()=>void submit()}>{busy?'Сохраняю...':unknownResult?'Проверить прежнее сохранение':'Учесть старый возврат'}</button>
    </div>:null}
   {eligible&&selectedQuantity>0&&<SectionJump sections={[[ "return-lines","Товары" ],["return-money","Выплата"],["return-end","Итог"]]}/>}
   <div id="return-lines" className="return-v2-items-title">
      <strong><span className="return-v2-step-number">1</span> Какие товары возвращаем</strong>
      <span>{lines.filter(line=>!line.requiresReview&&money(selections[line.orderItemId])>0).length} из {lines.length} выбрано</span>
   </div>
   <div className="return-smart-grid">
     {lines.map(line=>{
       const quantity=selections[line.orderItemId]||0
       const shipped=line.proposedAction==='physical_return_pending'
       const workshop=line.proposedAction==='cancel_workshop_obligation'
       const noReserve=line.proposedAction==='cancel_unreserved_obligation'
       const locked=busy||Boolean(committed)||unknownResult||!eligible
       return <div key={line.orderItemId}
          className={`return-smart-card ${quantity>0?'is-selected':''} ${shipped?'':'is-unissued'}`}>
         <button className="return-smart-pick" type="button" disabled={locked||line.requiresReview}
           onClick={()=>setQuantity(line.orderItemId,quantity>0?0:line.availableQuantity)}>
           <span className="return-smart-check">{quantity>0?'✓':''}</span>
           <span className="return-smart-main">
             <strong>{line.productName}</strong>
             <small className="return-smart-characteristics">{returnV2Characteristics(line)}</small>
             <span className={`return-v2-item-status ${shipped?'is-shipped':workshop?'is-workshop':'is-unissued'}`}>{line.status} · {line.sourceType==='boutique'?'Бутик':line.sourceType==='workshop'?'Цех':'Склад'}</span>
             <small>{line.availableQuantity} шт. · цена продажи {formatMoney(line.soldUnitPrice)} ₸/шт.</small>
           </span>
           <b>{line.requiresReview?'Проверить':quantity>0?'Выбран':'Добавить'}</b>
         </button>
         <div className="return-smart-controls">
           {line.requiresReview?<small className="field-hint">{line.message}</small>:null}
           {!line.requiresReview&&quantity>0?<>
             {line.availableQuantity>1?<label><span>Количество</span>
               <input type="number" min="0" max={line.availableQuantity} value={quantity} disabled={locked}
                 onChange={e=>setQuantity(line.orderItemId,Math.max(0,Math.min(line.availableQuantity,money(e.target.value))))}/>
             </label>:null}
             <strong className="return-v2-line-total">К возврату: {formatMoney(quantity*line.soldUnitPrice)} ₸</strong>
             {noReserve?<div className="return-smart-unissued">
               <strong>Не отправлен</strong>
               <span>Уберём из заказа. Товар не принимали обратно — остаток не изменится.</span>
             </div>:workshop?<div className="return-smart-unissued">
               <strong>Клиент отказался от изделия из цеха</strong>
               <span>Уберём из покупки клиента. Задание цеху и его оплата сохраняются.</span>
             </div>:shipped?<label className="return-v2-receipt-field"><span>Где товар сейчас?</span>
               <select value={intents[line.orderItemId]||'pending'} disabled={locked}
                onChange={e=>setReceipt(line.orderItemId,e.target.value as Intent)}>
                {(Object.keys(labels) as Intent[]).map(k=><option key={k} value={k}>{labels[k]}</option>)}
               </select>
               <small className={intents[line.orderItemId]&&intents[line.orderItemId]!=='pending'?'return-v2-caution':'return-v2-help'}>
                  {intents[line.orderItemId]&&intents[line.orderItemId]!=='pending'
                    ?'Вы подтверждаете, что вещь уже физически получена. Не выбирайте этот вариант заранее.'
                    :'Товар пока не добавляется в остатки. Когда он придёт, отметьте получение во вкладке «Приёмка».'}
                </small>
             </label>:<div className="return-smart-unissued">
               <strong>Не отправлен</strong>
               <span>Уберём из заказа и освободим резерв. Физический остаток не увеличится.</span>
             </div>}
           </>:null}
         </div>
       </div>
     })}
   </div>
      {(eligible||preview?.cancellation?.refundAmount)&&!availableMethods.length&&<div role="status" className="field-hint">{methodsState==='error'?<>Не удалось загрузить способы оплаты. <button type="button" className="secondary compact" onClick={()=>setMethodsRetry(v=>v+1)}>Повторить загрузку</button></>:'Загрузка способов оплаты…'}</div>}
   {eligible?<div id="return-money" className="mini-item order-payment-card">
      <div className="mini-item-head"><strong><span className="return-v2-step-number">2</span> Сколько денег возвращаем</strong></div>
      <ReturnV2PaymentRow method={refundMethod} amount={primaryAmount} onMethod={value=>{if(busy||committed||unknownResult)return;setRefundMethod(value);requestRef.current=''}} onAmount={value=>{if(busy||committed||unknownResult)return;setManualRefund(true);setPrimaryAmount(value);requestRef.current=''}} max={maxRefund} disabled={busy||Boolean(committed)||unknownResult} index={1} SmartPickerInput={SmartPickerInput} paymentMethods={availableMethods}/>
      <ReturnV2SplitPayment max={maxRefund} split={split} onChange={value=>{if(busy||committed||unknownResult)return;setManualRefund(true);if(value===null)setPrimaryAmount(refundAmount);setSplit(value);requestRef.current=''}} disabled={busy||Boolean(committed)||unknownResult} SmartPickerInput={SmartPickerInput} paymentMethods={availableMethods}/>
      <div className="return-smart-summary" role="status" style={{margin:'12px 0'}}>
        <div><span>Всего выплатим клиенту</span><strong>{formatMoney(refundAmount)} ₸</strong></div>
        <div><span>Максимальная выплата</span><strong>{formatMoney(maxRefund)} ₸</strong></div>
      </div>
      {refundAmount>maxRefund?<div className="history-note is-danger" role="alert">Сумма выплат превышает полученные от клиента деньги.</div>:null}
      {split&&!validSplit(refundAmount,refundMethod,split)?<small className="field-hint">Укажите разные способы и положительную сумму для каждого.</small>:null}
      <small className="field-hint">Укажите фактическую сумму по каждому способу. Если денег сейчас не возвращаете, укажите 0 ₸ одним способом.</small>
      <div className="return-smart-summary" role="status">
        <div><span>Исключаем из покупки</span><strong>{selectedQuantity} шт. · {formatMoney(selectedSale)} ₸</strong></div>
        <div><span>Стоимость товаров после возврата</span><strong>{formatMoney(finalSale)} ₸</strong></div>
        {projectedDebt>0?<div className="return-v2-balance-warning"><span>Клиент останется должен</span><strong>{formatMoney(projectedDebt)} ₸</strong></div>:null}
        {projectedOverpay>0?<div className="return-v2-balance-warning"><span>Ещё нужно вернуть клиенту</span><strong>{formatMoney(projectedOverpay)} ₸</strong></div>:null}
      </div>
   </div>:null}
   {eligible&&selectedQuantity>0?<div className="return-v2-final-check" role="note">
       <strong id="return-end"><span className="return-v2-step-number">3</span> Проверьте перед сохранением</strong>
       <span>Возврат изменит покупку и учёт денег. Только фактически полученный товар можно сразу принять в остатки.</span>
       {projectedOverpay>0?<span className="return-v2-final-warning">После этой выплаты нужно будет вернуть клиенту ещё {formatMoney(projectedOverpay)} ₸.</span>:null}
       {projectedDebt>0?<span className="return-v2-final-warning">После возврата долг клиента составит {formatMoney(projectedDebt)} ₸.</span>:null}
    </div>:null}
    {preview?.cancellation?<OrderReturnV2Cancellation
     key={`${orderId}:${preview.cancellation.postingId}`}
     orderId={orderId} cancellation={preview.cancellation}
     formatMoney={formatMoney} SmartPickerInput={SmartPickerInput}
     paymentMethods={availableMethods} onSaved={onCancelled}
   />:null}
   {error?<div className="history-note is-danger" role="alert"><strong>{error}</strong>
     {unknownResult?<span>Не создавайте новый запрос. Повторите прежнее сохранение с теми же параметрами.</span>:null}
   </div>:null}
   {committed?<div className="history-note" role="status">
      <strong>Возврат №{committed.returnId} проведён в историю заказа.</strong>
      <span>Деньги: {formatMoney(committed.cashRefund)} ₸. Осталась стоимость товаров: {formatMoney(committed.remainingSale)} ₸.</span>
      <span>{committed.receipt?.receiptPending
        ?'Есть товары, ожидающие физической приёмки. Проверьте очередь «Нужно принять» и складские подтверждения.'
        :committed.historicalReconciliation?'Прежний возврат учтён. Новых денежных и складских операций нет.':'Физический статус выбранных товаров обработан.'}</span>
   </div>:null}
   <div className="actions order-create-actions form-bottom-actions">
      {!committed&&eligible?<button className="primary" type="button" disabled={busy||selectedQuantity===0||(!unknownResult&&(refundAmount>maxRefund||(refundAmount>0&&!refundMethod.trim())||(split!==null&&!validSplit(refundAmount,refundMethod,split))))}
         onClick={()=>void submit()}>{busy?'Сохраняю...':unknownResult?'Проверить прежнее сохранение':'Оформить возврат'}</button>:null}
   </div>
 </section>
}

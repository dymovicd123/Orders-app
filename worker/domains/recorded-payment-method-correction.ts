import type { AuthUser } from '../core/types.ts'
import { cleanText, upperText } from '../core/text.ts'
import { isWholesaleManager } from '../../shared/wholesaleAccess.ts'
import { assertActivePaymentMethod } from './payment-method-validation.ts'
import { financialEventStatement, financialOperationTypeFromPaymentKind } from './money.ts'
import { readReturnV2LegacyMutationGate } from './return-v2-legacy-mutation-guard.ts'
import { exchangeSetPaymentIds } from './return-exchange-payment-channels.ts'

export class RecordedPaymentMethodConflict extends Error {
  readonly status=409
  readonly code='recorded_payment_method_conflict'
}
function stop(message:string):never{throw new RecordedPaymentMethodConflict(message)}
type Scope={manager_id:number|null;sales_channel:string;order_status:string;archived_at:string|null}
export function canCorrectRecordedPayment(actor:AuthUser|null,order:Scope):boolean{
  if(!actor||actor.employeeRole==='Таргетолог'||order.archived_at||['archived','deleted'].includes(order.order_status))return false
  if(actor.role==='admin'||actor.role==='manager'&&actor.employeeRole==='Завсклад')return true
  return actor.role==='manager'&&Number(actor.managerId)>0&&Number(actor.managerId)===Number(order.manager_id)
    &&(isWholesaleManager(actor)?order.sales_channel==='wholesale':order.sales_channel==='retail')
}
type PaymentRow = Scope & {id:number;order_id:number;external_id:string;updated_at:string;amount:number;method:string;payment_date:string;kind:string;comment:string;cash_net:number;cash_count:number;cash_eligible:number}
type ExchangeRow={id:number;payment_id:number|null;payment_method:string|null;financial_amount:number}
const isCash=(value:string)=>upperText(value)==='CASH'||upperText(value).includes('НАЛИЧ')

// Dedicated, atomic, amount-neutral correction. No legacy order-edit saga or
// inventory/return mutation is invoked, even for an order with Return V2 history.
export async function correctRecordedPaymentMethod(db:D1Database,orderId:number,raw:unknown,actor:AuthUser|null){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))stop('Некорректное исправление.')
  const body=raw as Record<string,unknown>
  if(Object.keys(body).some(k=>!['requestId','recordedPaymentMethodCorrection'].includes(k)))stop('Исправление способа оплаты выполняется отдельно от других изменений.')
  const requestId=cleanText(body.requestId)
  const input=body.recordedPaymentMethodCorrection as Record<string,unknown>|undefined
  const required=['paymentId','method','reason','expectedMethod','expectedPaymentDate','expectedAmount','expectedPaymentKind','expectedComment']
  if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{15,119}$/.test(requestId)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==required.length||Object.keys(input).some(k=>!required.includes(k)))stop('Обновите заказ: требуется полный исходный снимок оплаты.')
  const p=input!
  if(!Number.isSafeInteger(p.paymentId)||Number(p.paymentId)<=0||!Number.isSafeInteger(p.expectedAmount)||Number(p.expectedAmount)<=0||
    ['method','reason','expectedMethod','expectedPaymentDate','expectedPaymentKind','expectedComment'].some(k=>typeof p[k]!=='string'))stop('Некорректный снимок оплаты.')
  const reason=cleanText(p.reason)
  if(!reason||reason.length>500)stop('Укажите причину изменения (до 500 символов).')
  const paymentId=Number(p.paymentId),expectedMethod=cleanText(p.expectedMethod),newMethod=upperText(p.method),expectedDate=cleanText(p.expectedPaymentDate),expectedKind=cleanText(p.expectedPaymentKind)
  if(!expectedMethod||!newMethod||!/^\d{4}-\d{2}-\d{2}$/.test(expectedDate)||!['primary','debt_close','extra'].includes(expectedKind))stop('Некорректный исходный способ, дата или вид оплаты.')
  const scope=await db.prepare('SELECT manager_id,sales_channel,order_status,archived_at FROM orders WHERE id=?').bind(orderId).first<Scope>()
  if(!scope||!canCorrectRecordedPayment(actor,scope))stop('Нет доступа к исправлению оплаты этого заказа.')
  const auditComment='Способ оплаты #'+paymentId+': '+expectedMethod+' → '+newMethod+'; причина: '+reason+'; сотрудник: '+cleanText(actor!.displayName||actor!.login)+' (#'+actor!.id+')'
  const key='payment-method:'+requestId,oldKey=key+':old',newKey=key+':new'
  async function replay(){
    const row=await db.prepare('SELECT order_id,source_id,amount_delta,payment_method,event_date,comment FROM financial_events WHERE event_key=?').bind(newKey).first<any>()
    if(!row)return false
    if(row.order_id!==orderId||row.source_id!==paymentId||row.amount_delta!==p.expectedAmount||row.payment_method!==newMethod||row.event_date!==expectedDate||row.comment!==auditComment)stop('Идентификатор уже использован для другого исправления.')
    return true
  }
  if(await replay())return {ok:true,alreadySaved:true,refreshRequired:true}
  if(upperText(expectedMethod)===newMethod)stop('Выберите другой способ оплаты.')
  await assertActivePaymentMethod(db,newMethod)
  const gate=await readReturnV2LegacyMutationGate(db,orderId)
  if(gate.v2History==='conflict')stop('Конфликт финансовой истории заказа требует проверки.')
  const row=await db.prepare(`SELECT p.id,p.order_id,p.amount,p.method,p.payment_date,COALESCE(p.payment_kind,'primary') AS kind,
    COALESCE(p.comment,'') AS comment,o.external_id,o.updated_at,o.manager_id,o.sales_channel,o.order_status,o.archived_at,
    COALESCE((SELECT SUM(CASE WHEN c.direction='in' THEN c.amount ELSE -c.amount END) FROM cash_register_entries c
      WHERE c.order_id=o.id AND (c.source_key='payment:'||p.id OR (CAST(c.source_id AS TEXT)=CAST(p.id AS TEXT) AND c.source_type IN ('payment_method_correction','payment_correction')))),0) AS cash_net,
    (SELECT COUNT(*) FROM cash_register_entries c WHERE c.order_id=o.id AND (c.source_key='payment:'||p.id OR (CAST(c.source_id AS TEXT)=CAST(p.id AS TEXT) AND c.source_type IN ('payment_method_correction','payment_correction')))) AS cash_count,
    CASE WHEN EXISTS(SELECT 1 FROM cash_register_settings s WHERE s.id=1 AND s.auto_tracking_enabled=1
      AND (COALESCE(p.payment_kind,'primary') IN ('debt_close','extra') OR COALESCE(o.created_at,'')>=COALESCE(s.activated_at,''))) THEN 1 ELSE 0 END AS cash_eligible
    FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=? AND p.order_id=?`).bind(paymentId,orderId).first<PaymentRow>()
  if(!row||!canCorrectRecordedPayment(actor,row)||row.method!==expectedMethod||row.payment_date!==expectedDate||row.amount!==p.expectedAmount||row.kind!==expectedKind||row.comment!==p.expectedComment)
    stop('Оплата изменилась. Обновите заказ и повторите.')
  const current=row!
  if(current.cash_net<0||current.cash_net>current.amount)stop('История учёта наличных требует проверки.')
  const linked=(await db.prepare(`SELECT DISTINCT e.id,e.payment_id,e.payment_method,e.financial_amount FROM exchanges e
    WHERE e.order_id=? AND e.financial_action='extra_payment' AND COALESCE(e.status,'completed')<>'cancelled'
    AND (e.payment_id=? OR EXISTS(SELECT 1 FROM critical_operation_entities ce JOIN critical_operations co ON co.request_id=ce.request_id
      WHERE co.operation_type='exchange_set_create' AND co.target_id=e.id AND ce.entity_type='payment' AND ce.entity_id=? AND ce.entity_key LIKE 'exchange:set:payment%'))`).bind(orderId,paymentId,paymentId).all<ExchangeRow>()).results||[]
  if(linked.length>1)stop('Неоднозначная связь оплаты с обменом.')
  const exchange=linked[0]
  let exchangeStatements:D1PreparedStatement[]=[]
  if(exchange){
    const ids=await exchangeSetPaymentIds(db,exchange.id)
    const paymentIds=ids.length?[...new Set(ids)]:[Number(exchange.payment_id)]
    if(!paymentIds.includes(paymentId)||paymentIds.some(id=>!Number.isSafeInteger(id)||id<=0))stop('Не найдены все оплаты обмена.')
    const parts=(await db.prepare('SELECT id,method,amount FROM payments WHERE order_id=? AND id IN (SELECT value FROM json_each(?))').bind(orderId,JSON.stringify(paymentIds)).all<{id:number;method:string;amount:number}>()).results||[]
    if(parts.length!==paymentIds.length||parts.reduce((s,x)=>s+x.amount,0)!==exchange.financial_amount)stop('Сумма связанных оплат обмена изменилась.')
    const methodSummary=paymentIds.map(id=>id===paymentId?newMethod:parts.find(x=>x.id===id)!.method).join(' + ')
    exchangeStatements=[
      ...parts.map(part=>db.prepare("SELECT json('PAYMENT_METHOD_STALE') WHERE NOT EXISTS(SELECT 1 FROM payments WHERE id=? AND order_id=? AND method=? AND amount=?)").bind(part.id,orderId,part.method,part.amount)),
      db.prepare("SELECT json('PAYMENT_METHOD_STALE') WHERE NOT EXISTS(SELECT 1 FROM exchanges WHERE id=? AND order_id=? AND financial_action='extra_payment' AND COALESCE(status,'completed')<>'cancelled' AND payment_method IS ? AND financial_amount=?)").bind(exchange.id,orderId,exchange.payment_method,exchange.financial_amount),
      db.prepare('UPDATE exchanges SET payment_method=? WHERE id=? AND order_id=?').bind(methodSummary,exchange.id,orderId)
    ]
  }
  const stamp=new Date(Math.max(Date.now(),(Date.parse(current.updated_at)||0)+1)).toISOString()
  const type=exchange?'exchange_extra':financialOperationTypeFromPaymentKind(current.kind)
  const cashTarget=isCash(newMethod)&&(current.cash_count>0||current.cash_eligible>0)?current.amount:0
  const cashDelta=cashTarget-current.cash_net
  const base={orderId,externalOrderId:current.external_id,eventDate:current.payment_date,eventAt:stamp,sourceType:'payment' as const,sourceId:paymentId,sourceRef:'payments:'+paymentId+':correction:'+requestId,reason:'payment_correction',comment:auditComment}
  const statements:D1PreparedStatement[]=[
    db.prepare(`SELECT json('PAYMENT_METHOD_STALE') WHERE NOT EXISTS(SELECT 1 FROM payments p JOIN orders o ON o.id=p.order_id
      WHERE p.id=? AND o.id=? AND o.updated_at=? AND p.amount=? AND p.method=? AND p.payment_date=?
      AND COALESCE(p.payment_kind,'primary')=? AND COALESCE(p.comment,'')=?
      AND o.manager_id IS ? AND o.sales_channel=? AND o.archived_at IS NULL AND o.order_status NOT IN ('deleted','archived')
      AND NOT EXISTS(SELECT 1 FROM critical_operations co WHERE co.status='started' AND
        ((co.target_type='order' AND co.target_id=o.id) OR CAST(json_extract(co.context_json,'$.orderId') AS INTEGER)=o.id))
      AND NOT EXISTS(SELECT 1 FROM financial_events WHERE event_key IN (?,?))
      AND COALESCE((SELECT SUM(CASE WHEN c.direction='in' THEN c.amount ELSE -c.amount END) FROM cash_register_entries c WHERE c.order_id=o.id AND
        (c.source_key='payment:'||p.id OR (CAST(c.source_id AS TEXT)=CAST(p.id AS TEXT) AND c.source_type IN ('payment_method_correction','payment_correction')))),0)=?
    )`).bind(paymentId,orderId,current.updated_at,current.amount,current.method,current.payment_date,current.kind,current.comment,current.manager_id,current.sales_channel,oldKey,newKey,current.cash_net),
    ...exchangeStatements,
    financialEventStatement(db,{...base,eventKey:oldKey,eventType:'payment_reversal',relatedType:type,amountDelta:-current.amount,paymentMethod:current.method}),
    financialEventStatement(db,{...base,eventKey:newKey,eventType:type,relatedType:type,amountDelta:current.amount,paymentMethod:newMethod}),
    db.prepare('UPDATE payments SET method=? WHERE id=? AND order_id=? AND method=?').bind(newMethod,paymentId,orderId,current.method),
    db.prepare("SELECT json('PAYMENT_METHOD_STALE') WHERE changes()<>1"),
    db.prepare('UPDATE orders SET updated_at=? WHERE id=? AND updated_at=?').bind(stamp,orderId,current.updated_at),
    db.prepare("SELECT json('PAYMENT_METHOD_STALE') WHERE changes()<>1"),
  ]
  if(cashDelta)statements.push(db.prepare(`INSERT INTO cash_register_entries(occurred_at,business_date,direction,amount,entry_type,source_type,source_id,source_key,order_id,external_order_id,payment_method,comment,created_by,created_at)
    VALUES (?,date('now','+5 hours'),?,?,'payment_correction','payment_correction',?,?,?,?,?,?,?,?)`).bind(stamp,cashDelta>0?'in':'out',Math.abs(cashDelta),String(paymentId),key+':cash',orderId,current.external_id,cashDelta>0?newMethod:current.method,auditComment,cleanText(actor!.displayName||actor!.login),stamp))
  try{await db.batch(statements)}catch(error){
    if(await replay())return {ok:true,alreadySaved:true,refreshRequired:true}
    if(/PAYMENT_METHOD_STALE|malformed JSON|UNIQUE|constraint failed/i.test(String(error)))stop('Заказ или оплата изменились одновременно. Ничего не изменено; обновите заказ.')
    throw error
  }
  return {ok:true,refreshRequired:true}
}

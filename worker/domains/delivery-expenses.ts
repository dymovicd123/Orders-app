import { financeOrderChannelSql, type FinanceSalesChannel } from './finance-channel.ts'
import type { AuthUser } from '../core/types.ts'
import { assertActivePaymentMethod } from './payment-method-validation.ts'
import { OrderInputValidationError } from './order-core.ts'

export type DeliveryExpense = { date:string; method:string; amount:number }
type Version = { revision:number; entries_json:string; order_id:number; created_by_user_id:number|null }
const table='order_delivery_expense_versions'
function fail(message:string,status=409){
  return Object.assign(new Error(message),{status,code:'delivery_expense_conflict'})
}
function today(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
  const part=(key:string)=>parts.find(p=>p.type===key)?.value||''
  return part('year')+'-'+part('month')+'-'+part('day')
}
function validateDate(value:unknown,fallback:string){
  const date=String(value||fallback)
  const parsed=new Date(date+'T00:00:00Z')
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>today())
    throw new OrderInputValidationError('Проверьте дату расхода на доставку.')
  return date
}
export async function normalizeDeliveryExpenses(db:D1Database,input:unknown,fallback:string,previous:DeliveryExpense[]=[]):Promise<DeliveryExpense[]>{
  if(input===undefined)return []
  if(!Array.isArray(input)||input.length>20)throw new OrderInputValidationError('Добавьте не более 20 расходов на доставку.')
  const rows:DeliveryExpense[]=[]
  for(const row of input){
    if(!row||typeof row!=='object')throw new OrderInputValidationError('Проверьте расход на доставку.')
    if(row.amount===''||row.amount===undefined||row.amount===null||row.amount===0)continue
    const amount=row.amount
    if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||amount>1000000000)
      throw new OrderInputValidationError('Расход на доставку должен быть целым числом больше нуля.')
    const date=validateDate(row.date,fallback)
    let method=String(row.method||'').trim().toUpperCase()
    if(!previous.some(p=>p.date===date&&p.method===method&&p.amount===amount)){
      try{method=await assertActivePaymentMethod(db,method,'Расход на доставку')}
      catch(error){throw new OrderInputValidationError(error instanceof Error?error.message:'Выберите способ оплаты доставки.')}
    }
    rows.push({date,method,amount})
  }
  return rows
}
export async function deliveryExpenseSchemaAvailable(db:D1Database){
  const result=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='order_delivery_expense_versions'").all<{name:string}>()
  return (result.results||[]).some(r=>r.name===table)
}
export async function requireDeliveryExpenseSchema(db:D1Database){
  if(!await deliveryExpenseSchemaAvailable(db))throw new OrderInputValidationError('Расходы на доставку пока недоступны. Обновите систему.')
}
function versionRows(row:Version|null):DeliveryExpense[]{
  return row?JSON.parse(row.entries_json):[]
}
async function current(db:D1Database,orderId:number){
  return db.prepare('SELECT revision,entries_json,order_id,created_by_user_id FROM order_delivery_expense_versions WHERE order_id=? ORDER BY revision DESC LIMIT 1').bind(orderId).first<Version>()
}
function checkActor(actor:AuthUser|null){
  if(!actor||!['admin','manager'].includes(actor.role)||actor.employeeRole==='Таргетолог')throw fail('Нет доступа к расходам на доставку.',403)
}
async function orderForExpense(db:D1Database,orderId:number){
  const order=await db.prepare('SELECT id,external_id,order_date,order_status,archived_at FROM orders WHERE id=?').bind(orderId).first<{id:number;external_id:string;order_date:string;order_status:string;archived_at:string|null}>()
  if(!order)throw fail('Заказ не найден.',404)
  return order
}
export async function readOrderDeliveryExpenses(db:D1Database,orderId:number,actor:AuthUser|null){
  checkActor(actor)
  await orderForExpense(db,orderId)
  await requireDeliveryExpenseSchema(db)
  const row=await current(db,orderId)
  return {ok:true,revision:row?.revision||0,entries:versionRows(row)}
}
async function saveVersion(db:D1Database,orderId:number,expected:number,requestId:string,entries:DeliveryExpense[],actorId:number|null,createLease?:{requestId:string;leaseToken:string|null}){
  const payload=JSON.stringify(entries)
  const replay=async()=>{
    const old=await db.prepare('SELECT revision,entries_json,order_id,created_by_user_id FROM order_delivery_expense_versions WHERE request_id=?').bind(requestId).first<Version>()
    if(!old)return null
    if(old.order_id!==orderId||old.revision!==expected+1||old.entries_json!==payload||old.created_by_user_id!==actorId)throw fail('Запрос уже сохранён с другими данными.')
    return {ok:true,revision:old.revision,entries,alreadySaved:true}
  }
  const prior=await replay()
  if(prior)return prior
  const dates=entries.map(e=>e.date).sort()
  const leaseSql=createLease
    ?"AND EXISTS(SELECT 1 FROM critical_operations c WHERE c.request_id=? AND c.lease_token=? AND c.status='started' AND c.step='content_written' AND c.target_id=o.id)"
    :"AND NOT EXISTS(SELECT 1 FROM critical_operations c WHERE c.operation_type='order_create' AND c.status='started' AND c.target_id=o.id)"
  const args=[expected+1,requestId,payload,dates[0]||null,dates.at(-1)||null,actorId,new Date().toISOString(),orderId,expected,...(createLease?[createLease.requestId,createLease.leaseToken]:[])]
  try{
    const result=await db.prepare(`INSERT INTO order_delivery_expense_versions(order_id,order_ref,revision,request_id,entries_json,min_date,max_date,created_by_user_id,created_at)
      SELECT o.id,o.external_id,?,?,?,?,?,?,? FROM orders o
      WHERE o.id=? AND o.order_status NOT IN ('deleted','archived') AND o.archived_at IS NULL
        AND COALESCE((SELECT MAX(revision) FROM order_delivery_expense_versions WHERE order_id=o.id),0)=? ${leaseSql}`)
      .bind(...args).run()
    if(Number(result.meta?.changes||0)===1)return {ok:true,revision:expected+1,entries,alreadySaved:false}
  }catch(error){
    const saved=await replay()
    if(saved)return saved
    throw error
  }
  const saved=await replay()
  if(saved)return saved
  throw fail('Расходы изменились или заказ недоступен. Обновите данные.')
}
export async function saveCreatedOrderDeliveryExpenses(db:D1Database,orderId:number,entries:DeliveryExpense[],actorId:number|null,lease:{requestId:string;leaseToken:string|null}){
  if(!entries.length)return
  return saveVersion(db,orderId,0,'create:'+lease.requestId,entries,actorId,lease)
}
export async function updateOrderDeliveryExpenses(db:D1Database,orderId:number,input:{requestId?:unknown;expectedRevision?:unknown;entries?:unknown},actor:AuthUser|null){
  checkActor(actor)
  await requireDeliveryExpenseSchema(db)
  const order=await orderForExpense(db,orderId)
  const expected=input.expectedRevision
  const key=String(input.requestId||'')
  if(typeof expected!=='number'||!Number.isSafeInteger(expected)||expected<0||!/^[-\w]{10,100}$/.test(key)||!Array.isArray(input.entries))
    throw new OrderInputValidationError('Обновите расходы и повторите сохранение.')
  const requestId='edit:'+key
  const old=await current(db,orderId)
  const prior=await db.prepare('SELECT revision,entries_json,order_id,created_by_user_id FROM order_delivery_expense_versions WHERE request_id=?').bind(requestId).first<Version>()
  if(!prior&&(old?.revision||0)!==expected)throw fail('Расходы изменились. Откройте форму заново.')
  const entries=await normalizeDeliveryExpenses(db,input.entries,order.order_date,prior?versionRows(prior):versionRows(old))
  if(!prior&&JSON.stringify(entries)===JSON.stringify(versionRows(old)))return {ok:true,revision:expected,entries,alreadySaved:true}
  return saveVersion(db,orderId,expected,requestId,entries,actor!.id)
}
export async function readDeliveryExpensesForPeriod(db:D1Database,start:string,end:string,channel:FinanceSalesChannel='all'){
  if(!await deliveryExpenseSchemaAvailable(db))return []
  const result=await db.prepare(`SELECT json_extract(p.value,'$.date') AS date,
      json_extract(p.value,'$.method') AS method,SUM(json_extract(p.value,'$.amount')) AS amount
    FROM order_delivery_expense_versions v JOIN json_each(v.entries_json) p
    WHERE v.min_date<=? AND v.max_date>=?
      AND ${financeOrderChannelSql(channel,'v.order_id','v.order_ref')}
      AND NOT EXISTS(SELECT 1 FROM order_delivery_expense_versions newer WHERE newer.order_id=v.order_id AND newer.revision>v.revision)
      AND json_extract(p.value,'$.date') BETWEEN ? AND ?
    GROUP BY 1,2 ORDER BY 1,2`).bind(end,start,start,end).all<{date:string;method:string;amount:number}>()
  return result.results||[]
}

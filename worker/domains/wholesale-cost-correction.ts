import {canManageWholesaleCosts} from '../../shared/wholesaleAccess.ts'
import type {AuthUser} from '../core/types.ts'
import {invalidWholesaleMarginOrders} from './wholesale-lifecycle-margin.ts'

type Input={requestId?:unknown;expectedCost?:unknown;expectedQuantity?:unknown;expectedLineTotal?:unknown;unitCost?:unknown;reason?:unknown}
type Audit={request_id:string;order_id:number;item_id:number;quantity:number;line_total:number;previous_cost:number|null;next_cost:number;reason:string;actor_user_id:number;created_at:string;product_name:string}
function fail(message:string,status=409){return Object.assign(new Error(message),{status})}
const validCost=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=1000000000
function authorizedActor(actor:AuthUser|null){
 if(!actor||!canManageWholesaleCosts(actor)||!Number.isSafeInteger(actor.id)||actor.id<=0)throw fail('Нет доступа.',403)
 return actor.id
}
export async function readWholesaleCostHistory(db:D1Database,orderId:number,actor:AuthUser|null){
 authorizedActor(actor)
 const rows=await db.prepare(`SELECT request_id,order_id,item_id,quantity,line_total,previous_cost,next_cost,reason,actor_user_id,created_at,product_name
  FROM wholesale_cost_corrections WHERE order_id=? ORDER BY created_at DESC,request_id DESC LIMIT 100`).bind(orderId).all<Audit>()
 return rows.results||[]
}
export async function correctWholesaleCost(db:D1Database,orderId:number,itemId:number,input:Input,actor:AuthUser|null){
 const actorId=authorizedActor(actor)
 const order=await db.prepare("SELECT id FROM orders WHERE id=? AND sales_channel='wholesale'").bind(orderId).first<{id:number}>()
 if(!order)throw fail('Оптовый заказ не найден.',404)
 const key=typeof input.requestId==='string'?input.requestId:''
 const reason=typeof input.reason==='string'?input.reason.trim():''
 const previous=input.expectedCost,next=input.unitCost,qty=input.expectedQuantity,total=input.expectedLineTotal
 if(!Number.isSafeInteger(orderId)||orderId<=0||!Number.isSafeInteger(itemId)||itemId<=0||
  !/^[-\w]{10,100}$/.test(key)||!reason||reason.length>500||!validCost(next)||(previous!==null&&!validCost(previous))||
  typeof qty!=='number'||!Number.isSafeInteger(qty)||qty<=0||typeof total!=='number'||!Number.isSafeInteger(total)||total<0)throw fail('Проверьте себестоимость и причину изменения.',400)
 if(previous===next)throw fail('Себестоимость не изменилась.',400)
 const replay=async()=>{
  const row=await db.prepare('SELECT * FROM wholesale_cost_corrections WHERE request_id=?').bind(key).first<Audit>()
  if(!row)return null
  if(row.order_id!==orderId||row.item_id!==itemId||row.actor_user_id!==actorId||row.quantity!==qty||row.line_total!==total||row.previous_cost!==previous||row.next_cost!==next||row.reason!==reason)throw fail('Запрос уже сохранён с другими данными.')
  return {ok:true,alreadySaved:true}
 }
 const saved=await replay();if(saved)return saved
 if((await invalidWholesaleMarginOrders(db,[orderId])).has(orderId))throw fail('Сначала завершите или проверьте операции заказа.')
 try{
  const result=await db.prepare(`INSERT INTO wholesale_cost_corrections(request_id,order_id,order_ref,item_id,product_name,quantity,line_total,previous_cost,next_cost,reason,actor_user_id,created_at)
   SELECT ?,o.id,o.external_id,i.id,i.product_name_snapshot,i.quantity,i.line_total,i.wholesale_unit_cost_snapshot,?,?,?,?
   FROM orders o JOIN order_items i ON i.order_id=o.id
   WHERE o.id=? AND i.id=? AND i.quantity=? AND i.line_total=? AND i.wholesale_unit_cost_snapshot IS ?
    AND o.sales_channel='wholesale' AND o.order_status NOT IN ('deleted','archived') AND o.archived_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM critical_operations co WHERE co.status='started' AND (
      (co.target_type='order' AND co.target_id=o.id)
      OR (co.target_type='exchange' AND EXISTS(SELECT 1 FROM exchanges e WHERE e.id=co.target_id AND e.order_id=o.id))
      OR (co.target_type='return' AND EXISTS(SELECT 1 FROM returns r WHERE r.id=co.target_id AND r.order_id=o.id))
      OR CAST(json_extract(co.context_json,'$.orderId') AS INTEGER)=o.id
      OR CAST(json_extract(co.context_json,'$.plan.orderId') AS INTEGER)=o.id
    ))`).bind(key,next,reason,actorId,new Date().toISOString(),orderId,itemId,qty,total,previous).run()
  if(Number(result.meta?.changes||0)===1)return {ok:true,alreadySaved:false}
 }catch(error){
  const saved=await replay();if(saved)return saved
  if(!String(error).includes('WHOLESALE_COST_STALE'))throw error
 }
 const prior=await replay();if(prior)return prior
 throw fail('Заказ изменился или недоступен. Обновите данные.')
}

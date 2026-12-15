import {isWholesaleManager} from '../../shared/wholesaleAccess.ts'
import type {AuthUser} from '../core/types.ts'
import {json} from '../core/http.ts'
const deny=()=>json({ok:false,message:'Доступны только операции с оптовыми заказами.'},{status:403})
const scopedReads=new Set(['/api/orders','/api/orders/open-debts','/api/returns','/api/exchanges','/api/workshop','/api/workshop/counts','/api/orders/source-picker'])
const supportReads=new Set(['/api/auth/me','/api/health','/api/reference-data','/api/catalog','/api/inventory','/api/wholesale/capabilities'])
const bodyOrders=new Set(['/api/payments','/api/exchanges','/api/exchanges/batch','/api/exchanges/set','/api/returns/preview-v2'])
function id(v:unknown):number|null{const n=typeof v==='number'?v:typeof v==='string'&&/^\d+$/.test(v)?Number(v):NaN;return Number.isSafeInteger(n)&&n>0?n:null}
export async function restrictWholesaleManager(db:D1Database,request:Request,url:URL,user:AuthUser):Promise<Response|null>{
 if(!isWholesaleManager(user))return null
 const p=url.pathname,m=request.method
 const order=async(v:unknown)=>{const n=id(v);return n!==null&&!!await db.prepare("SELECT id FROM orders WHERE id=? AND sales_channel='wholesale'").bind(n).first()}
 const related=async(table:'returns'|'exchanges'|'workshop_tasks',v:unknown)=>{const n=id(v);return n!==null&&!!await db.prepare("SELECT t.id FROM "+table+" t JOIN orders o ON o.id=t.order_id WHERE t.id=? AND o.sales_channel='wholesale'").bind(n).first()}
 if(m==='GET'&&scopedReads.has(p)){url.searchParams.set('salesChannel','wholesale');return null}
 if(m==='GET'&&supportReads.has(p)){
  if(p==='/api/inventory'){url.searchParams.set('includeMovements','0');url.searchParams.delete('q')}
  return null
 }
 if(m==='POST'&&p==='/api/auth/change-password')return null
 if(m==='GET'&&p==='/api/wholesale/orders')return null
 const match=p.match(/^\/api\/orders\/(\d+)(\/.*)?$/)
 if(match){
  const suffix=match[2]||''
  const allowed=(m==='GET'&&/^(?:|\/shipping\/(?:plan|dispatches|workshop-catalog)|\/returns\/v2\/preview|\/return-cancel-choices|\/exchange-cancel-chain|\/exchange-old-price-candidates|\/delivery-expenses)$/.test(suffix))||
   (m==='PATCH'&&suffix==='')||
   (m==='POST'&&/^\/(?:shipping(?:\/(?:prepare|dispatches|correct|workshop-catalog|dispatch-items\/\d+\/correct))?|stock-handover|returns\/v2(?:\/\d+\/(?:receipt|cancel))?|exchange-cancel-chain)$/.test(suffix))||
   (m==='PUT'&&suffix==='/delivery-expenses')
  return allowed&&await order(match[1])?null:deny()
 }
 if(m==='POST'&&p==='/api/orders'){
  const b=await request.clone().json().catch(()=>null) as {salesChannel?:unknown}|null
  return b?.salesChannel==='wholesale'?null:deny()
 }
 if(m==='POST'&&bodyOrders.has(p)){
  const b=await request.clone().json().catch(()=>null) as {orderId?:unknown}|null
  return await order(b?.orderId)?null:deny()
 }
 const relation=p.match(/^\/api\/(returns|exchanges|workshop)\/(\d+)(\/.*)?$/)
 if(relation){
  const table=relation[1]==='workshop'?'workshop_tasks':relation[1] as 'returns'|'exchanges'
  const suffix=relation[3]||''
  const allowed=table==='workshop_tasks'&&m==='PATCH'&&suffix===''||table!=='workshop_tasks'&&m==='POST'&&suffix==='/cancel'||table==='exchanges'&&m==='PATCH'&&suffix==='/financials'
  return allowed&&await related(table,relation[2])?null:deny()
 }
 if(p==='/api/workshop/bulk'&&m==='PATCH'){
  const b=await request.clone().json().catch(()=>null) as {ids?:unknown}|null
  if(!Array.isArray(b?.ids)||!b.ids.length||b.ids.length>500)return deny()
  const ids=[...new Set(b.ids.map(id))]
  if(ids.some(x=>x===null))return deny()
  const count=await db.prepare("SELECT COUNT(*) AS n FROM workshop_tasks t JOIN orders o ON o.id=t.order_id WHERE t.id IN (SELECT value FROM json_each(?)) AND o.sales_channel='wholesale'").bind(JSON.stringify(ids)).first<{n:number}>()
  return Number(count?.n)===ids.length?null:deny()
 }
 if(m==='POST'&&p==='/api/returned-items/receive'){
  const b=await request.clone().json().catch(()=>null) as {operationType?:unknown;operationId?:unknown}|null
  return (b?.operationType==='return'||b?.operationType==='exchange')&&await related(b.operationType==='return'?'returns':'exchanges',b.operationId)?null:deny()
 }
 return deny()
}

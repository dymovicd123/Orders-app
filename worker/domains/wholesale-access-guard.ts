import {canAccessWholesale} from '../../shared/wholesaleAccess.ts'
import type {AuthUser} from '../core/types.ts'
import {json} from '../core/http.ts'
import {readTableColumnSet} from '../core/sql.ts'
import {toInt} from '../core/text.ts'
const denied=()=>json({ok:false,message:'Нет доступа к оптовым заказам.'},{status:403})
const scopedReads=new Set(['/api/orders','/api/orders/open-debts','/api/workshop','/api/workshop/counts','/api/clients','/api/returns','/api/exchanges','/api/activity','/api/reports/orders-summary','/api/reports/finance','/api/reports/city-orders','/api/finance/money-history','/api/dashboard'])
const bodyOrderPaths=new Set(['/api/payments','/api/returns/preview-v2','/api/exchanges','/api/exchanges/batch','/api/exchanges/set'])
export async function restrictWholesaleAccess(db:D1Database,request:Request,url:URL,user:AuthUser):Promise<Response|null>{
 if(canAccessWholesale(user))return null
 const path=url.pathname,method=request.method
 const orderMatch=path.match(/^\/api\/orders\/(\d+)(?:\/|$)/)
 const related=path.match(/^\/api\/(returns|exchanges|workshop)\/(\d+)(?:\/|$)/)
 const readScope=method==='GET'&&(scopedReads.has(path)||/^\/api\/clients\/\d+$/.test(path))
 const bodyOrder=method==='POST'&&bodyOrderPaths.has(path)
 const bulk=path==='/api/workshop/bulk'&&method==='PATCH'
 const receive=path==='/api/returned-items/receive'&&method==='POST'
 if(!orderMatch&&!related&&!readScope&&!bodyOrder&&!bulk&&!receive)return null
 if(readScope&&url.searchParams.get('salesChannel')==='wholesale')return denied()
 if(!(await readTableColumnSet(db,'orders')).has('sales_channel'))return null
 if(readScope){url.searchParams.set('salesChannel','retail');return null}
 const isOrder=async(id:unknown)=>!!(await db.prepare("SELECT 1 AS found FROM orders WHERE id=? AND sales_channel='wholesale'").bind(toInt(id,0)).first())
 const isRelated=async(table:'returns'|'exchanges'|'workshop_tasks',ids:unknown[])=>!!(await db.prepare("SELECT 1 AS found FROM "+table+" t JOIN orders o ON o.id=t.order_id WHERE t.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?)) AND o.sales_channel='wholesale' LIMIT 1").bind(JSON.stringify(ids.map(id=>toInt(id,0)).filter(id=>id>0))).first())
 if(orderMatch&&await isOrder(orderMatch[1]))return denied()
 if(related&&await isRelated(related[1]==='workshop'?'workshop_tasks':related[1]==='returns'?'returns':'exchanges',[related[2]]))return denied()
 if(bodyOrder||bulk||receive){
  const body=await request.clone().json().catch(()=>null) as {orderId?:unknown;ids?:unknown;operationType?:unknown;operationId?:unknown}|null
  if(bodyOrder&&await isOrder(body?.orderId))return denied()
  if(bulk&&Array.isArray(body?.ids)&&await isRelated('workshop_tasks',body.ids))return denied()
  if(receive&&(body?.operationType==='return'||body?.operationType==='exchange')&&await isRelated(body.operationType==='return'?'returns':'exchanges',[body.operationId]))return denied()
 }
 return null
}

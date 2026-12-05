import {summarizeRealized,moneyValid} from '../../shared/realized-profit.ts'
import type {RealizedEntry,ProfitIdentity} from '../../shared/realized-profit.ts'
import type {MarginBasis,PerformanceOrder} from '../../shared/business-performance.ts'
import {realizedItemsSql} from './realized-profit.ts'
export const orderProfitOrdersSql=`SELECT id,sales_channel,total_amount,pricing_mode,0 AS changed FROM orders WHERE order_status<>'deleted' AND order_date BETWEEN ?1 AND ?2 AND (?3='all' OR sales_channel=?3) ORDER BY id LIMIT 3001`
export const orderProfitItemsSql=realizedItemsSql.replace('ORDER BY oi.order_id,oi.id LIMIT 12001',"AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete') ORDER BY oi.order_id,oi.id LIMIT 12001")
export type CohortItem={itemId:number;orderId:number;channel:string;productId:number|null;variantId:number|null;name:string;material:string;length:string;gender:string;category:string;color:string;size:string;quantity:number;price:number;lineTotal:number;wholesaleCost:number|null;catalogCost:number|null}
export type ArchivedSales={channel:string;n:number;revenue:number}
export function summarizeOrderProfit(orders:PerformanceOrder[],items:CohortItem[],archives:ArchivedSales[],invalid:ReadonlySet<number>,start:string,end:string){
 const entries:RealizedEntry[]=[], byOrder=new Map<number,CohortItem[]>(),channels=new Map<string,{channel:string;orders:number;revenue:number;unallocatedRevenue:number}>()
 const channel=(key:string)=>{let x=channels.get(key);if(!x){x={channel:key,orders:0,revenue:0,unallocatedRevenue:0};channels.set(key,x)}return x}
 for(const i of items){const list=byOrder.get(i.orderId)||[];list.push(i);byOrder.set(i.orderId,list)}
 let unallocatedOrders=0,unallocatedRevenue=0,orderRevenue=0
 for(const o of orders){
  if(!moneyValid(o.total_amount))throw Error('Некорректная сумма заказа.')
  const c=channel(o.sales_channel);c.orders++;c.revenue+=o.total_amount;orderRevenue+=o.total_amount
  const rows=byOrder.get(o.id)||[]
  const reconciled=['retail','wholesale'].includes(o.sales_channel)&&o.pricing_mode==='itemized_v1'&&(rows.length>0||o.total_amount===0)&&rows.every(i=>moneyValid(i.quantity)&&i.quantity>0&&moneyValid(i.price)&&moneyValid(i.lineTotal)&&i.quantity*i.price===i.lineTotal)&&rows.reduce((n,i)=>n+i.lineTotal,0)===o.total_amount
  if(!reconciled){unallocatedOrders++;unallocatedRevenue+=o.total_amount;c.unallocatedRevenue+=o.total_amount;continue}
  for(const i of rows){
   const wholesale=o.sales_channel==='wholesale',raw=wholesale?i.wholesaleCost:i.catalogCost
   const cost=moneyValid(raw)&&!invalid.has(o.id)&&Number.isSafeInteger(raw*i.quantity)?raw*i.quantity:null
   const basis:MarginBasis=cost!==null?(wholesale?'snapshot':'estimate'):'unknown'
   const identity:ProfitIdentity={...i,modelKey:i.productId?'id:'+i.productId:'name:'+i.name,variantKey:JSON.stringify([i.variantId,i.material,i.length,i.gender,i.category,i.color,i.size])}
   entries.push({identity,date:start,quantity:i.quantity,revenue:i.lineTotal,cost,basis,kind:'sale'})
  }
 }
 const retainedOrders=archives.reduce((n,a)=>n+a.n,0),retainedRevenue=archives.reduce((n,a)=>n+a.revenue,0)
 for(const a of archives){const c=channel(a.channel);c.orders+=a.n;c.revenue+=a.revenue;c.unallocatedRevenue+=a.revenue}
 orderRevenue+=retainedRevenue;unallocatedRevenue+=retainedRevenue
 const quality={unresolvedOrders:0,unresolvedReturns:0,unresolvedExchanges:0,unresolvedShipments:0,returnsAmount:0,restoredCost:0,estimatedEvents:0,unknownEvents:0}
 const s=summarizeRealized(entries,quality,start,end)
 return {...s,realization:undefined,orderCount:orders.length+retainedOrders,orderRevenue,unallocatedOrders,unallocatedRevenue,retainedOrders,retainedRevenue,channelSales:[...channels.values()]}
}

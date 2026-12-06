import {summarizeRealized,moneyValid} from '../../shared/realized-profit.ts'
import type {RealizedEntry,ProfitIdentity} from '../../shared/realized-profit.ts'
import type {MarginBasis,PerformanceOrder,MissingCostItem} from '../../shared/business-performance.ts'
import {realizedItemsSql} from './realized-profit.ts'
export const orderProfitOrdersSql=`SELECT id,sales_channel,total_amount,pricing_mode,0 AS changed FROM orders WHERE order_status<>'deleted' AND order_date BETWEEN ?1 AND ?2 AND (?3='all' OR sales_channel=?3) ORDER BY id LIMIT 3001`
export const executionCostSql=String.raw`
(SELECT CASE WHEN COUNT(*)=1 AND typeof(MAX(ep.cost_price))='integer' AND MAX(ep.cost_price)>=0 THEN MAX(ep.cost_price) END
 FROM catalog_stock_positions sp JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id
 JOIN catalog_products cp ON cp.id=sp.product_id
 WHERE oi.variant_id IS NULL AND oi.product_id=sp.product_id
 AND (TRIM(COALESCE(oi.product_name_snapshot,''))=TRIM(cp.name) OR (TRIM(COALESCE(oi.material_snapshot,''))<>'' AND TRIM(TRIM(oi.product_name_snapshot),'«»')=TRIM(oi.material_snapshot)||' — '||TRIM(cp.name)))
 AND sp.material=COALESCE(NULLIF(TRIM(oi.material_snapshot),''),'СТАНДАРТ')
 AND sp.length=COALESCE(NULLIF(TRIM(oi.length_snapshot),''),'СТАНДАРТ')
 AND ep.category=CASE WHEN oi.audience_type IN ('adult','ADULT','ВЗРОСЛЫЙ','Взрослый','ВЗРОСЛАЯ') THEN 'adult'
 WHEN oi.audience_type IN ('child','CHILD','KID','KIDS','ДЕТСКИЙ','Детский','ДЕТСКАЯ','ДЕТИ') THEN 'child' END)
`
export const workshopCompletionCostSql=String.raw`
CASE WHEN o.sales_channel='retail' AND oi.is_workshop=1 THEN (SELECT CASE WHEN COUNT(*)>0 AND SUM(w.quantity)=oi.quantity AND SUM(CASE WHEN w.unit_cost IS NULL OR typeof(w.unit_cost)<>'integer' OR w.unit_cost<0 OR w.amount_delta IS NOT w.unit_cost*w.quantity
  OR w.workshop_task_id IS NULL OR wt.id IS NULL OR wt.order_id IS NOT oi.order_id OR wt.order_item_id IS NOT oi.id
  OR wt.status NOT IN ('done','ready') OR wt.quantity IS NOT w.quantity OR wt.product_id IS NOT oi.product_id OR wt.variant_id IS NOT oi.variant_id
  OR w.external_order_id IS NOT o.external_id OR w.product_name_snapshot IS NOT oi.product_name_snapshot
  OR wt.product_name_snapshot IS NOT oi.product_name_snapshot
  OR CASE WHEN json_valid(w.details_snapshot) THEN
    COALESCE(json_extract(w.details_snapshot,'$.gender'),'')<>COALESCE(oi.gender_snapshot,'') OR
    COALESCE(json_extract(w.details_snapshot,'$.color'),'')<>COALESCE(oi.color_snapshot,'') OR
    COALESCE(json_extract(w.details_snapshot,'$.size'),'')<>COALESCE(oi.size_snapshot,'') OR
    COALESCE(json_extract(w.details_snapshot,'$.material'),'')<>COALESCE(oi.material_snapshot,'') OR
    COALESCE(json_extract(w.details_snapshot,'$.length'),'')<>COALESCE(oi.length_snapshot,'')
   ELSE 1 END
  OR EXISTS(SELECT 1 FROM workshop_settlement_events a WHERE a.related_event_id=w.id AND a.event_type='price_adjustment')
  THEN 1 ELSE 0 END)=0 THEN SUM(w.amount_delta) END
  FROM workshop_settlement_events w LEFT JOIN workshop_tasks wt ON wt.id=w.workshop_task_id
  WHERE w.order_id=oi.order_id AND w.order_item_id=oi.id AND w.event_type='completion'
  AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events r WHERE r.related_event_id=w.id AND r.event_type='completion_reversal')) END
`
export const orderProfitItemsSql=realizedItemsSql.replace(' AS catalogCost,',' AS catalogCost, '+executionCostSql+' AS executionCost, '+workshopCompletionCostSql+' AS workshopCostTotal,').replace('ORDER BY oi.order_id,oi.id LIMIT 12001',"AND oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete') ORDER BY oi.order_id,oi.id LIMIT 12001")
export const orderProfitItemsWithSnapshotsSql=orderProfitItemsSql.replace('oi.quantity,oi.unit_price AS price,',`oi.quantity,
 CASE WHEN o.sales_channel='retail' THEN (
  SELECT SUM((di.quantity-di.cancelled_quantity)*s.unit_cost)
  FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
  LEFT JOIN retail_dispatch_cost_snapshots s ON s.dispatch_id=di.dispatch_id AND s.order_item_id=di.order_item_id
  WHERE di.order_item_id=oi.id AND d.order_id=o.id AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity
  HAVING SUM(di.quantity-di.cancelled_quantity)=oi.quantity
   AND SUM(CASE WHEN s.dispatch_id IS NULL OR s.order_id<>o.id OR s.variant_id IS NOT oi.variant_id
    OR di.variant_id IS NOT oi.variant_id OR s.source_type<>di.source_type OR s.quantity<>di.quantity
    OR s.unit_price IS NOT oi.unit_price OR s.unit_cost IS NULL OR typeof(s.unit_cost)<>'integer' OR s.unit_cost<0 THEN 1 ELSE 0 END)=0
 ) ELSE NULL END AS snapshotCostTotal,oi.unit_price AS price,`)
export type CohortItem={itemId:number;orderId:number;channel:string;productId:number|null;variantId:number|null;name:string;material:string;length:string;gender:string;category:string;color:string;size:string;quantity:number;price:number;lineTotal:number;wholesaleCost:number|null;catalogCost:number|null;executionCost?:number|null;snapshotCostTotal?:number|null;workshopCostTotal?:number|null}
export type ArchivedSales={channel:string;n:number;revenue:number}
export function summarizeOrderProfit(orders:PerformanceOrder[],items:CohortItem[],archives:ArchivedSales[],invalid:ReadonlySet<number>,start:string,end:string){
 const missingCostItems:MissingCostItem[]=[]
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
   const wholesale=o.sales_channel==='wholesale',raw=wholesale?i.wholesaleCost:i.catalogCost??i.executionCost??null
   const recordedCost=moneyValid(i.snapshotCostTotal)?i.snapshotCostTotal:moneyValid(i.workshopCostTotal)?i.workshopCostTotal:null
   const captured=!wholesale&&recordedCost!==null
   const cost=invalid.has(o.id)?null:captured?recordedCost!:moneyValid(raw)&&Number.isSafeInteger(raw*i.quantity)?raw*i.quantity:null
   if(cost===null)missingCostItems.push({orderId:i.orderId,itemId:i.itemId,channel:o.sales_channel,name:i.name,productId:i.productId,variantId:i.variantId,material:i.material,length:i.length,gender:i.gender,category:i.category,color:i.color,size:i.size,quantity:i.quantity,revenue:i.lineTotal,reason:invalid.has(o.id)?'unverified_order':i.productId===null?'unlinked_product':'missing_price'})
   const basis:MarginBasis=cost!==null?(wholesale||captured?'snapshot':'estimate'):'unknown'
   const identity:ProfitIdentity={...i,modelKey:i.productId?'id:'+i.productId:'name:'+i.name,variantKey:JSON.stringify([i.variantId,i.material,i.length,i.gender,i.category,i.color,i.size])}
   entries.push({identity,date:start,quantity:i.quantity,revenue:i.lineTotal,cost,basis,kind:'sale'})
  }
 }
 const retainedOrders=archives.reduce((n,a)=>n+a.n,0),retainedRevenue=archives.reduce((n,a)=>n+a.revenue,0)
 for(const a of archives){const c=channel(a.channel);c.orders+=a.n;c.revenue+=a.revenue;c.unallocatedRevenue+=a.revenue}
 orderRevenue+=retainedRevenue;unallocatedRevenue+=retainedRevenue
 const quality={unresolvedOrders:0,unresolvedReturns:0,unresolvedExchanges:0,unresolvedShipments:0,returnsAmount:0,restoredCost:0,estimatedEvents:0,unknownEvents:0}
 const s=summarizeRealized(entries,quality,start,end)
 return {...s,missingCostItems:missingCostItems.sort((a,b)=>b.revenue-a.revenue||a.orderId-b.orderId||a.itemId-b.itemId),realization:undefined,orderCount:orders.length+retainedOrders,orderRevenue,unallocatedOrders,unallocatedRevenue,retainedOrders,retainedRevenue,channelSales:[...channels.values()]}
}

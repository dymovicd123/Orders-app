import {moneyValid} from '../../shared/realized-profit.ts'
import type {PerformanceOrder,OrderRevenueBridge} from '../../shared/business-performance.ts'
export const originalContractSql=String.raw`
SELECT o.id AS orderId,COUNT(*) AS n,
 MAX(CASE WHEN json_valid(c.context_json) AND json_extract(c.context_json,'$.plan.externalId')=o.external_id
 AND json_extract(c.context_json,'$.recoveredLegacyCreatePlan') IS NOT 1
 AND COALESCE(json_extract(c.context_json,'$.plan.salesChannel'),'retail')=o.sales_channel
 AND json_extract(c.context_json,'$.plan.pricingMode')='itemized_v1'
 AND json_type(c.context_json,'$.plan.normalizedItems')='array'
 AND json_array_length(c.context_json,'$.plan.normalizedItems')>0
 AND NOT EXISTS(SELECT 1 FROM json_each(c.context_json,'$.plan.normalizedItems') j
  WHERE json_type(j.value,'$.quantity') IS NOT 'integer' OR json_type(j.value,'$.unitPrice') IS NOT 'integer'
  OR json_extract(j.value,'$.quantity')<=0 OR json_extract(j.value,'$.unitPrice')<0)
 THEN (SELECT SUM(json_extract(j.value,'$.quantity')*json_extract(j.value,'$.unitPrice')) FROM json_each(c.context_json,'$.plan.normalizedItems') j) END) AS original
FROM orders o JOIN critical_operations c ON c.target_type='order' AND c.target_id=o.id AND c.operation_type='order_create' AND c.status='completed'
WHERE o.id IN(SELECT value FROM json_each(?1)) GROUP BY o.id
`
export const contractReturnSql=String.raw`
SELECT r.id,r.order_id AS orderId,r.return_date AS date,r.amount AS refund,
 CASE WHEN r.status='completed' AND u.id IS NOT NULL AND u.cash_refund=r.amount
 AND u.initial_total>=u.final_total AND u.final_total>=0
 AND COALESCE((SELECT SUM(ul.contract_reduction) FROM return_v2_unified_lines ul WHERE ul.posting_id=u.id),0)=u.initial_total-u.final_total
 THEN u.initial_total-u.final_total END AS reduction
FROM returns r JOIN orders o ON o.id=r.order_id
LEFT JOIN return_v2_unified_postings u ON u.return_id=r.id AND u.order_id=r.order_id
WHERE o.order_status<>'deleted' AND COALESCE(r.status,'completed')<>'cancelled'
 AND (?4='all' OR o.sales_channel=?4)
 AND (r.order_id IN(SELECT value FROM json_each(?1)) OR r.return_date BETWEEN ?2 AND ?3)
 AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.refund_return_id=r.id AND COALESCE(e.status,'completed')<>'cancelled')
LIMIT 12001
`
export const contractExchangeSql=String.raw`
SELECT e.id,e.order_id AS orderId,e.exchange_date AS date,
 (SELECT CASE WHEN COUNT(*)=1 THEN MAX(c.context_json) END FROM critical_operations c
 WHERE c.target_type='exchange' AND c.target_id=e.id AND c.operation_type='exchange_set_create' AND c.status='completed') AS context,
 EXISTS(SELECT 1 FROM exchange_order_item_price_corrections ec WHERE ec.exchange_id=e.id) AS corrected
FROM exchanges e JOIN orders o ON o.id=e.order_id
WHERE o.order_status<>'deleted' AND COALESCE(e.status,'completed')<>'cancelled'
 AND (?4='all' OR o.sales_channel=?4)
 AND (e.order_id IN(SELECT value FROM json_each(?1)) OR e.exchange_date BETWEEN ?2 AND ?3)
LIMIT 12001
`
export type Original={orderId:number;n:number;original:number|null}
export type ContractReturn={id:number;orderId:number;date:string;refund:number;reduction:number|null}
export type ContractExchange={id:number;orderId:number;date:string;context:string|null;corrected:number}
export function exchangeContractDelta(e:ContractExchange):number|null{
 if(e.corrected||!e.context)return null
 try{const p=JSON.parse(e.context).executionPlan
  if(p?.orderId!==e.orderId||p.exchangeDate!==e.date||![p.baselineTotalAmount,p.finalTotalAmount,p.removedValue,p.addedValue].every(moneyValid)||p.baselineTotalAmount-p.removedValue+p.addedValue!==p.finalTotalAmount)return null
  return p.finalTotalAmount-p.baselineTotalAmount
 }catch{return null}
}
export function summarizeRevenueBridge(orders:PerformanceOrder[],originals:Original[],returns:ContractReturn[],exchanges:ContractExchange[],start:string,end:string,retainedOrders=0):OrderRevenueBridge{
 const byId=new Map(originals.map(r=>[r.orderId,r])),ids=new Set(orders.map(o=>o.id))
 const byReturn=new Map<number,ContractReturn[]>(),byExchange=new Map<number,ContractExchange[]>()
 for(const r of returns){const a=byReturn.get(r.orderId)||[];a.push(r);byReturn.set(r.orderId,a)}
 for(const e of exchanges){const a=byExchange.get(e.orderId)||[];a.push(e);byExchange.set(e.orderId,a)}
 let originalKnown=0,originalOrders=0,matchedOrders=0,unverifiedOrders=retainedOrders,unexplainedDelta=0,unexplainedOrders=0,unreconciledCurrentRevenue=0,unreconciledOriginalRevenue=0
 for(const o of orders){const c=byId.get(o.id)
  if(c?.n!==1||!moneyValid(c.original)){unverifiedOrders++;unreconciledCurrentRevenue+=o.total_amount;continue}
  originalKnown+=c.original;originalOrders++
  const r=byReturn.get(o.id)||[],e=byExchange.get(o.id)||[],d=e.map(exchangeContractDelta)
  if(r.some(x=>!moneyValid(x.reduction))||d.some(x=>x===null)){unverifiedOrders++;unreconciledCurrentRevenue+=o.total_amount;unreconciledOriginalRevenue+=c.original;continue}
  const expected=c.original-r.reduce((n,x)=>n+x.reduction!,0)+d.reduce<number>((n,x)=>n+(x??0),0)
  if(expected===o.total_amount)matchedOrders++
  else{unexplainedOrders++;unexplainedDelta+=o.total_amount-expected}
 }
 const rr=returns.filter(r=>r.date>=start&&r.date<=end),ee=exchanges.filter(e=>e.date>=start&&e.date<=end)
 const validReturns=rr.filter(r=>moneyValid(r.reduction)),validExchanges=ee.map(e=>({e,delta:exchangeContractDelta(e)})).filter(x=>x.delta!==null)
 const cohortReturns=returns.filter(r=>ids.has(r.orderId)&&moneyValid(r.reduction)),cohortExchanges=exchanges.filter(e=>ids.has(e.orderId)).map(exchangeContractDelta).filter((d):d is number=>d!==null)
 return {unreconciledCurrentRevenue,unreconciledOriginalRevenue,originalKnown,originalOrders,orderCount:orders.length+retainedOrders,originalComplete:originalOrders===orders.length&&retainedOrders===0,matchedOrders,unverifiedOrders,unexplainedOrders,unexplainedDelta,cohortReturnReduction:cohortReturns.reduce((n,r)=>n+r.reduction!,0),cohortExchangeDelta:cohortExchanges.reduce((n,d)=>n+d,0),periodReturnCount:rr.length,periodReturnKnownCount:validReturns.length,periodReturnReduction:validReturns.reduce((n,r)=>n+r.reduction!,0),periodExchangeCount:ee.length,periodExchangeKnownCount:validExchanges.length,periodExchangeDelta:validExchanges.reduce((n,x)=>n+x.delta!,0),periodPriorOrderReturns:validReturns.filter(r=>!ids.has(r.orderId)).reduce((n,r)=>n+r.reduction!,0),periodPriorOrderExchanges:validExchanges.filter(x=>!ids.has(x.e.orderId)).reduce((n,x)=>n+x.delta!,0)}
}
export async function readOrderRevenueBridge(db:D1Database,orders:PerformanceOrder[],start:string,end:string,channel:string,retainedOrders:number){
 const ids=JSON.stringify(orders.map(o=>o.id))
 const [c,r,e]=await Promise.all([db.prepare(originalContractSql).bind(ids).all<Original>(),db.prepare(contractReturnSql).bind(ids,start,end,channel).all<ContractReturn>(),db.prepare(contractExchangeSql).bind(ids,start,end,channel).all<ContractExchange>()])
 if((r.results||[]).length>12000||(e.results||[]).length>12000)throw Error('Слишком много операций для полной сверки.')
 return summarizeRevenueBridge(orders,c.results||[],r.results||[],e.results||[],start,end,retainedOrders)
}

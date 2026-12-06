export type PerformanceChannel='all'|'retail'|'wholesale'
export type MarginBasis='snapshot'|'estimate'|'unknown'
export type PerformanceOrder={id:number;sales_channel:string;total_amount:number;pricing_mode:string;changed:number}
export type PerformanceLine={orderId:number;product:string;quantity:number;revenue:number;unitPrice:number|null;cost:number|null;snapshotCostTotal?:number|null}
export type MarginPart={quantity:number;revenue:number;cost:number;profit:number;margin:number|null}
export type PerformanceModel={name:string;channel:string;basis:MarginBasis;quantity:number;revenue:number;cost:number|null;profit:number|null;margin:number|null}
import type {AutomaticProfit} from './automatic-profit.ts'
export type ProfitVariant={modelKey:string;name:string;variantKey:string;material:string;length:string;gender:string;category:string;color:string;size:string;channel:string;basis:MarginBasis;quantity:number;revenue:number;cost:number|null;profit:number|null;margin:number|null;unknownQuantity:number}
export type RealizationQuality={unresolvedOrders:number;unresolvedReturns:number;unresolvedExchanges:number;unresolvedShipments:number;returnsAmount:number;restoredCost:number;estimatedEvents:number;unknownEvents:number}
export type OrderRevenueBridge={crossPeriodChanges?:number;reviewOrders?:{orderId:number;current:number;original:number|null;expected:number|null;reason:'original_unknown'|'operation_unknown'|'amount_mismatch'}[];periodUnknownReturns?:{id:number;orderId:number;date:string;refund:number}[];cohortLaterReturnReduction?:number;cohortLaterExchangeDelta?:number;unreconciledCurrentRevenue:number;unreconciledOriginalRevenue:number;originalKnown:number;originalOrders:number;orderCount:number;originalComplete:boolean;matchedOrders:number;unverifiedOrders:number;unexplainedOrders:number;unexplainedDelta:number;cohortReturnReduction:number;cohortExchangeDelta:number;periodReturnCount:number;periodReturnKnownCount:number;periodReturnReduction:number;periodExchangeCount:number;periodExchangeKnownCount:number;periodExchangeDelta:number;periodPriorOrderReturns:number;periodPriorOrderExchanges:number}
export type MissingCostItem={orderId:number;itemId:number;channel:string;name:string;productId:number|null;variantId:number|null;material:string;length:string;gender:string;category:string;color:string;size:string;quantity:number;revenue:number;reason:'missing_price'|'unlinked_product'|'unverified_order'}
export const missingCostReasonLabel=(r:MissingCostItem['reason'])=>r==='unlinked_product'?'Нет связи с моделью':r==='unverified_order'?'Требуется проверка заказа':'Нет подтверждённой цены'
export const missingCostDescription=(r:MissingCostItem)=>[r.name,r.material,r.length,r.gender,r.category,r.color,r.size].filter(Boolean).join(' · ')
export type PerformanceSnapshot={missingCostItems?:MissingCostItem[];revenueBridge?:OrderRevenueBridge;channelSales?:{channel:string;orders:number;revenue:number;unallocatedRevenue:number}[];orderCohort?:{returnsCount:number;exchangeCount:number;cashRefunds:number};variants?:ProfitVariant[];realization?:RealizationQuality;basis?:'order'|'shipment';automaticProfit?:AutomaticProfit;ok:true;startDate:string;endDate:string;channel:PerformanceChannel;orderCount:number;orderRevenue:number;unallocatedOrders:number;unallocatedRevenue:number;unknownQuantity:number;unknownRevenue:number;retainedOrders:number;retainedRevenue:number;historical:MarginPart;retailHistorical?:MarginPart;estimated:MarginPart;models:PerformanceModel[];expenses:{dds:{category:string;article:string;amount:number}[];workshop:{charged:number;paid:number;unpriced:number};target:{type:string;kztMinor:number|null;usdMinor:number|null;days:number;usdWithoutKztDays?:number}[]}}
export const performanceNote='Прибыль по заказам = продажи с учётом изменения суммы заказов минус себестоимость и расходы. Сохранённые цены используются в первую очередь; оценки по каталогу выделены отдельно. Неизвестные суммы не считаются нулём. Закупки, возвраты и выплаты цеху не вычитаются повторно. Зарплата — только по расходам ДДС; оклады и расчётные начисления отдельно. Реклама — сумма розничного и оптового Таргета; при отсутствии суммы в тенге — по ДДС. Суммы двух источников не складываются. Общий рекламный бюджет ДДС не распределяется по каналам.'
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const empty=():MarginPart=>({quantity:0,revenue:0,cost:0,profit:0,margin:null})
function finish(p:MarginPart){p.profit=p.revenue-p.cost;p.margin=p.revenue>0?p.profit/p.revenue*100:null;return p}
export function summarizePerformance(orders:PerformanceOrder[],lines:PerformanceLine[],invalidWholesale:ReadonlySet<number>){
 const historical=empty(),retailHistorical=empty(),estimated=empty(),models=new Map<string,PerformanceModel>(),byOrder=new Map<number,PerformanceLine[]>()
 let orderRevenue=0,unallocatedRevenue=0,unallocatedOrders=0,unknownQuantity=0,unknownRevenue=0
 for(const l of lines){const a=byOrder.get(l.orderId)||[];a.push(l);byOrder.set(l.orderId,a)}
 for(const o of orders){
  if(!valid(o.total_amount))throw Error('Некорректная сумма заказа.')
  orderRevenue+=o.total_amount
  const items=byOrder.get(o.id)||[],wholesale=o.sales_channel==='wholesale',retail=o.sales_channel==='retail'
  const reconciled=(wholesale||retail)&&o.pricing_mode==='itemized_v1'&&
    (wholesale?!invalidWholesale.has(o.id):o.changed===0)&&
    (items.length>0||(wholesale&&o.changed===1&&o.total_amount===0))&&
    items.every(l=>valid(l.quantity)&&l.quantity>0&&valid(l.revenue)&&valid(l.unitPrice)&&l.unitPrice*l.quantity===l.revenue)&&
    items.reduce((n,l)=>n+l.revenue,0)===o.total_amount
  if(!reconciled){unallocatedOrders++;unallocatedRevenue+=o.total_amount;continue}
  for(const l of items){
   const captured=retail&&valid(l.snapshotCostTotal),known=captured||(valid(l.cost)&&Number.isSafeInteger(l.cost*l.quantity)),basis:MarginBasis=known?(wholesale||captured?'snapshot':'estimate'):'unknown'
   const key=JSON.stringify([l.product,o.sales_channel,basis])
   const m=models.get(key)||{name:l.product,channel:o.sales_channel,basis,quantity:0,revenue:0,cost:known?0:null,profit:null,margin:null}
   m.quantity+=l.quantity;m.revenue+=l.revenue
   if(known){const cost=captured?l.snapshotCostTotal!:l.cost!*l.quantity,p=wholesale?historical:captured?retailHistorical:estimated;p.quantity+=l.quantity;p.revenue+=l.revenue;p.cost+=cost;m.cost=m.cost!+cost}
   else{unknownQuantity+=l.quantity;unknownRevenue+=l.revenue}
   models.set(key,m)
  }
 }
 return {orderCount:orders.length,orderRevenue,unallocatedOrders,unallocatedRevenue,unknownQuantity,unknownRevenue,historical:finish(historical),retailHistorical:finish(retailHistorical),estimated:finish(estimated),models:[...models.values()].map(m=>({...m,profit:m.cost===null?null:m.revenue-m.cost,margin:m.cost===null||!m.revenue?null:(m.revenue-m.cost)/m.revenue*100})).sort((a,b)=>b.revenue-a.revenue||a.name.localeCompare(b.name,'ru'))}
}
export const performanceChannelLabel=(s:string)=>s==='retail'?'Розница':s==='wholesale'?'Опт':s==='all'?'Все продажи':'Не определён'
export const marginBasisLabel=(s:MarginBasis)=>s==='snapshot'?'Сохранённая себестоимость':s==='estimate'?'Оценка по каталогу':'Не оценено'

export type PerformanceChannel='all'|'retail'|'wholesale'
export type MarginBasis='snapshot'|'estimate'|'unknown'
export type PerformanceOrder={id:number;sales_channel:string;total_amount:number;pricing_mode:string;changed:number}
export type PerformanceLine={orderId:number;product:string;quantity:number;revenue:number;unitPrice:number|null;cost:number|null;snapshotCostTotal?:number|null}
export type MarginPart={quantity:number;revenue:number;cost:number;profit:number;margin:number|null}
export type PerformanceModel={name:string;channel:string;basis:MarginBasis;quantity:number;revenue:number;cost:number|null;profit:number|null;margin:number|null}
export type PerformanceSnapshot={ok:true;startDate:string;endDate:string;channel:PerformanceChannel;orderCount:number;orderRevenue:number;unallocatedOrders:number;unallocatedRevenue:number;unknownQuantity:number;unknownRevenue:number;retainedOrders:number;retainedRevenue:number;historical:MarginPart;retailHistorical?:MarginPart;estimated:MarginPart;models:PerformanceModel[];expenses:{dds:{category:string;article:string;amount:number}[];workshop:{charged:number;paid:number;unpriced:number};target:{type:string;kztMinor:number|null;usdMinor:number|null;days:number}[]}}
export const performanceNote='Текущий состав полностью отправленных заказов, оформленных в выбранном периоде; это не закрытая бухгалтерская история. Для опта — сохранённая себестоимость позиции при согласованной истории заказа, для розницы — сохранённая каталожная себестоимость при выдаче, если вся позиция подтверждена журналом, иначе оценка по текущей цене каталога, только согласованные заказы без активных возвратов и обменов. Неизвестные цены, несогласованные и архивные позиции без детализации не подменяются нулём. Деньги по датам оплаты и возврата отображаются отдельно в сводке. ДДС, цех и бюджет рекламы показаны как самостоятельные источники; они могут пересекаться с себестоимостью и между собой, поэтому не вычитаются автоматически. Чистая прибыль подтверждается отдельным закрытием периода.'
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

import type {FeeEstimate} from './business-fees.ts'
import type {PerformanceSnapshot} from './business-performance.ts'
import {DDS_CATEGORIES} from './dds-categories.ts'

export type ExpenseGroup='payroll'|'premises'|'packaging'|'services'|'marketing'|'delivery'|'returnLogistics'|'commissions'|'tax'|'stock'|'refunds'|'unclassified'
export type ExpenseLine={category:string;article:string;amount:number;group:ExpenseGroup;included:boolean;reviewReason?:string}
export type AutoProfitEvidence={delivery:number|null;partialOrders:number;returnsCount:number;exchangeCount:number;fees?:FeeEstimate}
export type AdvertisingExpense={retailKzt?:number|null;wholesaleKzt?:number|null;targetKzt:number|null;ddsKzt:number|null;includedKzt:number;source:'target'|'dds'|'none';differenceKzt:number|null;usdWithoutKztDays:number}
export type AutomaticProfit={fees?:FeeEstimate;expenseExcluded?:number;stockPurchases?:number;unclassifiedExpenses?:number;commissionDeferred?:number;coveredRevenue:number;knownCost:number;gross:number;missingRevenue:number;expenseTotal:number;tax:number;result:number;net:number|null;margin:number|null;expenseLines:ExpenseLine[];expenseGroups:{group:ExpenseGroup;amount:number}[];issues:string[];estimated:boolean;delivery:number|null;workshop:number;adBudgetKzt:number|null;advertising?:AdvertisingExpense}
const norm=(s:string)=>s.trim().toLocaleLowerCase('ru')
export function profitDisplay(data:PerformanceSnapshot){
 const a=data.automaticProfit
 if(!a)return {value:null,label:'Расчёт прибыли недоступен',partial:true,coverage:null}
 const hasKnown=[data.historical,data.retailHistorical,data.estimated].some(p=>p&&p.quantity!==0)
 const coverage=data.orderRevenue>0?Math.max(0,Math.min(100,a.coveredRevenue/data.orderRevenue*100)):null
 return {value:a.net!==null?a.net:hasKnown||data.orderRevenue===0?a.result:null,label:a.net!==null?'Расчётная чистая прибыль':'Прибыль по учтённым данным',partial:a.net===null,coverage}
}
export const expenseGroupLabels:Record<ExpenseGroup,string>={payroll:'Зарплата',premises:'Помещение',packaging:'Упаковка',services:'Сервисы и связь',marketing:'Реклама и контент',delivery:'Доставка',returnLogistics:'Входящая и обратная доставка',commissions:'Комиссии',tax:'Налоги',stock:'Закуп и поставка товара',refunds:'Возвраты',unclassified:'Прочие расходы'}
const approved=new Map(DDS_CATEGORIES.map(c=>[norm(c.name),new Set(c.articles.map(norm))]))
export function expenseGroup(category:string,article:string):ExpenseGroup{
 const c=norm(category),a=norm(article)
 if(c==='доставка клиенту'&&a)return 'delivery'
 if(c.startsWith('зарплата —')&&a)return 'payroll'
 if(c==='упаковка'&&a)return 'packaging'
 if(c==='сервисы и связь'&&a)return 'services'
 if(c==='маркетинг и контент'&&a)return 'marketing'
 if(c==='помещение')return 'premises'
 if(c==='доставка к нам'&&a==='возврат казпочта')return 'returnLogistics'
 if(c==='доставка к нам'&&a.includes('упаковка'))return 'packaging'
 if(c==='закуп товара'&&['закуп - пакет','закуп — пакет'].includes(a))return 'packaging'
 if(c==='закуп товара'&&['закуп - каспий','закуп-магазин'].includes(a))return 'stock'
 if(c==='доставка к нам'&&a==='курьер-товар')return 'stock'
 if(c==='доставка к нам'&&!approved.get(c)?.has(a))return 'returnLogistics'
 if(c==='закуп товара')return 'stock'
 if(c==='налоги и комиссии')return a==='налоги'?'tax':'commissions'
 if(!approved.get(c)?.has(a))return 'unclassified'
 if(c==='закуп товара'||c==='доставка к нам')return 'stock'
 if(c==='доставка клиенту')return 'delivery'
 if(c==='прочее')return a==='возвраты клиентам'?'refunds':'unclassified'
 if(c.startsWith('зарплата —'))return 'payroll'
 if(c==='упаковка')return 'packaging'
 if(c==='сервисы и связь')return 'services'
 if(c==='маркетинг и контент')return 'marketing'
 if(c==='помещение')return 'premises'
 if(c==='налоги и комиссии')return a==='налоги'?'tax':'commissions'
 return 'unclassified'
}
export function automaticProfit(data:PerformanceSnapshot,e:AutoProfitEvidence):AutomaticProfit{
 const parts=[data.historical,data.retailHistorical,data.estimated].filter(p=>p!==undefined)
 const coveredRevenue=parts.reduce((n,p)=>n+p.revenue,0),knownCost=parts.reduce((n,p)=>n+p.cost,0)
 const gross=coveredRevenue-knownCost,missingRevenue=Math.abs(data.orderRevenue-coveredRevenue)
 const expenseLines:ExpenseLine[]=data.expenses.dds.map(r=>({...r,group:expenseGroup(r.category,r.article),included:false}))
 const ddsDelivery=expenseLines.filter(r=>r.group==='delivery')
 const orderDelivery=e.delivery
 const bothDelivery=orderDelivery!==null&&orderDelivery!==0&&ddsDelivery.some(r=>r.amount!==0)
 for(const r of expenseLines)r.included=!(data.orderCohort&&(r.group==='commissions'||(e.fees&&r.group==='tax')))&&!['stock','refunds'].includes(r.group)&&(r.group!=='delivery'||orderDelivery===0)
 if(orderDelivery!==null&&orderDelivery!==0)expenseLines.push({category:'Доставка',article:'Расходы из заказов',amount:orderDelivery,group:'delivery',included:true})
 if(data.orderCohort&&e.fees){
  expenseLines.push({category:'Расчёт по ставкам',article:'Комиссия по известным способам оплаты',amount:e.fees.commission,group:'commissions',included:true},{category:'Расчёт по ставкам',article:'Налог 3% от текущих сумм заказов',amount:e.fees.tax,group:'tax',included:true})
 }
 const ads=data.expenses.target
 const kzt=ads.filter(r=>r.kztMinor!==null)
 const targetMinor=kzt.length?kzt.reduce((n,r)=>n+(r.kztMinor??0),0):null
 const adBudgetKzt=targetMinor===null?null:targetMinor/100
 const channelBudget=(wholesale:boolean)=>{const rows=kzt.filter(r=>(r.type==='wholesale')===wholesale);return rows.length?rows.reduce((n,r)=>n+(r.kztMinor??0),0)/100:null}
 const retailKzt=channelBudget(false),wholesaleKzt=channelBudget(true)
 const ddsAds=expenseLines.filter(r=>r.group==='marketing'&&norm(r.article)==='таргет (рекламный бюджет)')
 const ddsKzt=ddsAds.length?ddsAds.reduce((n,r)=>n+r.amount,0):null
 const usdWithoutKztDays=ads.reduce((n,r)=>n+(r.usdWithoutKztDays??((r.usdMinor??0)>0&&(r.kztMinor===null||r.kztMinor===0)?1:0)),0)
 const advertising:AdvertisingExpense={retailKzt,wholesaleKzt,targetKzt:adBudgetKzt,ddsKzt,includedKzt:adBudgetKzt??ddsKzt??0,source:targetMinor!==null?'target':ddsKzt!==null?'dds':'none',differenceKzt:targetMinor!==null&&ddsKzt!==null?(targetMinor-Math.round(ddsKzt*100))/100:null,usdWithoutKztDays}
 if(targetMinor!==null){
  for(const r of ddsAds)r.included=false
  if(retailKzt!==null)expenseLines.push({category:'Маркетинг и контент',article:'Таргет · розничная реклама',amount:retailKzt,group:'marketing',included:true})
  if(wholesaleKzt!==null)expenseLines.push({category:'Маркетинг и контент',article:'Таргет · оптовая реклама',amount:wholesaleKzt,group:'marketing',included:true})
 }
 const groups=new Map<ExpenseGroup,number>()
 for(const r of expenseLines)if(r.included)groups.set(r.group,Math.round(((groups.get(r.group)||0)+r.amount)*100)/100)
 const expenseGroups=[...groups].map(([group,amount])=>({group,amount})).sort((a,b)=>b.amount-a.amount)
 const expenseTotal=Math.round(expenseGroups.reduce((n,r)=>n+r.amount*100,0))/100,tax=groups.get('tax')||0
 const result=Math.round((gross-expenseTotal)*100)/100
 const issues:string[]=[]
 if(data.unknownQuantity||missingRevenue||coveredRevenue!==data.orderRevenue)issues.push('Не вся себестоимость известна')
 if(data.unallocatedOrders&&!data.realization)issues.push('Есть заказы без полной истории')
 if(data.retainedOrders)issues.push('Есть заказы без детализации')
 if(e.partialOrders)issues.push('Отправки без полной истории: '+e.partialOrders)
 const bridge=data.orderCohort?data.revenueBridge:undefined
 if(bridge){
  const returnsUnknown=bridge.periodReturnCount-bridge.periodReturnKnownCount,exchangesUnknown=bridge.periodExchangeCount-bridge.periodExchangeKnownCount
  if(returnsUnknown>0)issues.push('Возвраты без подтверждённой истории: '+returnsUnknown)
  if(exchangesUnknown>0)issues.push('Обмены без подтверждённой истории: '+exchangesUnknown)
  if(bridge.unverifiedOrders||bridge.unexplainedOrders)issues.push('Заказы с неполной сверкой суммы: '+(bridge.unverifiedOrders+bridge.unexplainedOrders))
  if((bridge.crossPeriodChanges??0)>0)issues.push('Изменения заказов между периодами: '+bridge.crossPeriodChanges)
  else if(bridge.crossPeriodChanges===undefined&&(e.returnsCount||e.exchangeCount))issues.push('Не завершена сверка дат изменений заказов')
 }else{
  if(e.returnsCount)issues.push((data.orderCohort?'Возвраты периода требуют сверки по датам: ':'Возвраты без подтверждённой истории: ')+e.returnsCount)
  if(e.exchangeCount)issues.push((data.orderCohort?'Обмены периода требуют сверки по датам: ':'Обмены без подтверждённой истории: ')+e.exchangeCount)
 }
 if(expenseLines.some(r=>r.group==='refunds'&&r.amount!==0))issues.push('Возвраты в ДДС требуют сверки')
 if(orderDelivery===null)issues.push('Расходы на доставку недоступны')
 if(bothDelivery)issues.push('Доставка есть в заказах и ДДС')
 if(data.orderCohort&&e.fees){if(e.fees.unknownPaymentAmount>0)issues.push('Не определена ставка комиссии для части оплат');if(e.fees.vatExcluded)issues.push('НДС на комиссию кредита / Red не учтён');if(expenseLines.some(r=>!r.included&&['tax','commissions'].includes(r.group)&&r.amount!==0))issues.push('Фактические налоги и комиссии ДДС требуют сверки с расчётными')}
 if(data.expenses.workshop.unpriced)issues.push('Есть работы цеха без цены')
 if(advertising.differenceKzt!==null&&advertising.differenceKzt!==0)issues.push('Расходы на таргет отличаются от ДДС')
 if(usdWithoutKztDays>0)issues.push('Есть рекламные расходы без суммы в тенге')
 const net=issues.length?null:result
 return {fees:e.fees,expenseExcluded:expenseLines.filter(r=>!r.included).reduce((n,r)=>n+r.amount,0),stockPurchases:expenseLines.filter(r=>r.group==='stock').reduce((n,r)=>n+r.amount,0),unclassifiedExpenses:expenseLines.filter(r=>r.group==='unclassified'&&!r.included).reduce((n,r)=>n+r.amount,0),commissionDeferred:data.orderCohort?expenseLines.filter(r=>r.group==='commissions'&&!r.included).reduce((n,r)=>n+r.amount,0):0,coveredRevenue,knownCost,gross,missingRevenue,expenseTotal,tax,result,net,margin:net!==null&&data.orderRevenue>0?net/data.orderRevenue*100:null,expenseLines,expenseGroups,issues,estimated:data.realization?data.realization.estimatedEvents>0:data.estimated.quantity>0,delivery:orderDelivery,workshop:data.expenses.workshop.charged,adBudgetKzt,advertising}
}

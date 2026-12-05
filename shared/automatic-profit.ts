import type {PerformanceSnapshot} from './business-performance.ts'
import {DDS_CATEGORIES} from './dds-categories.ts'

export type ExpenseGroup='payroll'|'premises'|'packaging'|'services'|'marketing'|'delivery'|'commissions'|'tax'|'stock'|'refunds'|'unclassified'
export type ExpenseLine={category:string;article:string;amount:number;group:ExpenseGroup;included:boolean}
export type AutoProfitEvidence={delivery:number|null;partialOrders:number;returnsCount:number;exchangeCount:number}
export type AutomaticProfit={coveredRevenue:number;knownCost:number;gross:number;missingRevenue:number;expenseTotal:number;tax:number;result:number;net:number|null;margin:number|null;expenseLines:ExpenseLine[];expenseGroups:{group:ExpenseGroup;amount:number}[];issues:string[];estimated:boolean;delivery:number|null;workshop:number;adBudgetKzt:number|null}
const norm=(s:string)=>s.trim().toLocaleLowerCase('ru')
export const expenseGroupLabels:Record<ExpenseGroup,string>={payroll:'Зарплата',premises:'Помещение',packaging:'Упаковка',services:'Сервисы и связь',marketing:'Реклама и контент',delivery:'Доставка',commissions:'Комиссии',tax:'Налоги',stock:'Закуп и поставка товара',refunds:'Возвраты',unclassified:'Прочие / не распределены'}
const approved=new Map(DDS_CATEGORIES.map(c=>[norm(c.name),new Set(c.articles.map(norm))]))
export function expenseGroup(category:string,article:string):ExpenseGroup{
 const c=norm(category),a=norm(article)
 if(!approved.get(c)?.has(a))return 'unclassified'
 if(c==='закуп товара'||c==='доставка к нам')return 'stock'
 if(c==='доставка клиенту')return 'delivery'
 if(c==='прочее')return a==='возвраты клиентам'?'refunds':'unclassified'
 if(c.startsWith('зарплата —'))return 'payroll'
 if(c==='упаковка')return 'packaging'
 if(c==='сервисы и связь')return 'services'
 if(c==='маркетинг и контент')return 'marketing'
 if(c==='помещение')return a==='ремонт и оборудование'?'unclassified':'premises'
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
 for(const r of expenseLines)r.included=!['stock','refunds','unclassified'].includes(r.group)&&(r.group!=='delivery'||orderDelivery===0)
 if(orderDelivery!==null&&orderDelivery!==0)expenseLines.push({category:'Доставка',article:'Расходы из заказов',amount:orderDelivery,group:'delivery',included:true})
 const groups=new Map<ExpenseGroup,number>()
 for(const r of expenseLines)if(r.included)groups.set(r.group,(groups.get(r.group)||0)+r.amount)
 const expenseGroups=[...groups].map(([group,amount])=>({group,amount})).sort((a,b)=>b.amount-a.amount)
 const expenseTotal=expenseGroups.reduce((n,r)=>n+r.amount,0),tax=groups.get('tax')||0
 const result=gross-expenseTotal
 const issues:string[]=[]
 if(data.unknownQuantity||missingRevenue||coveredRevenue!==data.orderRevenue)issues.push('Не вся себестоимость известна')
 if(data.unallocatedOrders&&!data.realization)issues.push('Есть заказы без полной истории')
 if(data.retainedOrders)issues.push('Есть заказы без детализации')
 if(e.partialOrders)issues.push('Отправки без полной истории: '+e.partialOrders)
 if(e.returnsCount)issues.push('Возвраты без подтверждённой истории: '+e.returnsCount)
 if(e.exchangeCount)issues.push('Обмены без подтверждённой истории: '+e.exchangeCount)
 if(expenseLines.some(r=>r.group==='refunds'&&r.amount!==0))issues.push('Возвраты в ДДС требуют сверки')
 if(orderDelivery===null)issues.push('Расходы на доставку недоступны')
 if(bothDelivery)issues.push('Доставка есть в заказах и ДДС')
 if(expenseLines.some(r=>r.group==='unclassified'&&r.amount!==0))issues.push('Есть нераспределённые расходы ДДС')
 if(data.expenses.workshop.unpriced)issues.push('Есть работы цеха без цены')
 const ads=data.expenses.target
 const kzt=ads.filter(a=>a.kztMinor!==null)
 const adBudgetKzt=kzt.length?kzt.reduce((n,a)=>n+(a.kztMinor||0)/100,0):null
 const recordedAds=expenseLines.filter(r=>r.group==='marketing'&&norm(r.article)==='таргет (рекламный бюджет)').reduce((n,r)=>n+r.amount,0)
 if((adBudgetKzt!==null&&adBudgetKzt!==0&&adBudgetKzt!==recordedAds)||ads.some(a=>(a.usdMinor||0)!==0))issues.push('Рекламный бюджет не совпадает с расходами ДДС')
 const net=issues.length?null:result
 return {coveredRevenue,knownCost,gross,missingRevenue,expenseTotal,tax,result,net,margin:net!==null&&data.orderRevenue>0?net/data.orderRevenue*100:null,expenseLines,expenseGroups,issues,estimated:data.realization?data.realization.estimatedEvents>0:data.estimated.quantity>0,delivery:orderDelivery,workshop:data.expenses.workshop.charged,adBudgetKzt}
}

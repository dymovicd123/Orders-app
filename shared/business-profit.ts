export const profitFields=[
 {key:'revenue',name:'Чистая выручка',hint:'Реализация за период за вычетом возвратов и скидок, без повторного вычета возвратов денег.'},
 {key:'cogs',name:'Себестоимость реализации',hint:'Только реализованный товар, с учётом возврата стоимости пригодных возвращённых товаров. Закупка запасов не вычитается повторно.'},
 {key:'operating',name:'Операционные расходы ДДС',hint:'Зарплата, аренда и прочие расходы, не включённые в остальные строки и себестоимость.'},
 {key:'delivery',name:'Доставка',hint:'Расход на доставку, не учтённый в ДДС или себестоимости.'},
 {key:'commissions',name:'Комиссии',hint:'Фактические комиссии за вычетом отмен, если ещё не включены в другие расходы.'},
 {key:'advertising',name:'Реклама',hint:'Фактический расход в тенге, без повторного учёта через ДДС и без сложения валют.'},
 {key:'workshop',name:'Цех вне себестоимости',hint:'Только начисленные расходы цеха, ещё не включённые в себестоимость или ДДС. Выплата долга не новый расход.'},
 {key:'otherExpenses',name:'Прочие расходы',hint:'Прочие расходы, не учтённые ранее.'},
 {key:'otherIncome',name:'Прочие доходы',hint:'Доходы вне реализации. Пополнение кассы и ДДС, займы и внутренние перемещения не доход.'},
 {key:'tax',name:'Налоги',hint:'Налоги периода, которые ещё не включены в остальные статьи.'},
] as const
export type ProfitField=typeof profitFields[number]['key']
export type ProfitAmounts=Record<ProfitField,number>
export type ProfitInputs=Partial<ProfitAmounts>
export type ProfitDdsRow={category:string;article:string;amount:number}
export type ProfitSources={basis?:'order'|'shipment';shipmentRevenue:number|null;shipmentOrders:number|null;historicalCost:number|null;estimatedCost:number|null;completeCostEstimate:number|null;missingRevenue:number|null;unallocatedOrders:number|null;retainedOrders:number|null;partiallyShippedOrders:number;returnsCount:number;exchangeCount:number;dds:ProfitDdsRow[];delivery:number;workshopCharged:number;workshopPaid:number;advertisingKztMinor:number|null;adDays:number;warning:string|null}
export type ProfitClosing={id:number;revision:number;amounts:ProfitAmounts;result:ProfitResult;sources:ProfitSources;note:string;createdAt:string;actorId:number}
export type ProfitResult={gross:number;operating:number;beforeTax:number;net:number;margin:number|null}
export type ProfitPeriod={ok:true;startDate:string;endDate:string;completePeriod:boolean;sources:ProfitSources;closing:ProfitClosing|null;history:ProfitClosing[];sourcesChanged:boolean}
const limit=100000000000000
export function validProfitAmounts(value:unknown):value is ProfitAmounts{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return Object.keys(row).length===profitFields.length&&profitFields.every(({key})=>typeof row[key]==='number'&&Number.isSafeInteger(row[key])&&Math.abs(row[key] as number)<=limit)
}
export function calculateBusinessProfit(amounts:ProfitInputs):ProfitResult|null{
 if(!validProfitAmounts(amounts))return null
 const gross=amounts.revenue-amounts.cogs
 const operating=gross-amounts.operating-amounts.delivery-amounts.commissions-amounts.advertising-amounts.workshop
 const beforeTax=operating-amounts.otherExpenses+amounts.otherIncome
 const net=beforeTax-amounts.tax
 return {gross,operating,beforeTax,net,margin:amounts.revenue>0?net/amounts.revenue*100:null}
}
export const profitPeriodNote='Управленческий отчёт за выбранный период: чистая выручка по реализации, себестоимость реализованных товаров и расходы по их экономическому смыслу. Источники системы — подсказки, а не автоматически сверенный бухгалтерский учёт. Неполные поля не заменяются нулём. Подтверждённая версия фиксирует введённые администратором суммы, а не удостоверяет первичные документы. Исторические версии не меняются; последующие исправления создают новую версию.'
export function parseProfitAmount(text:string):number|undefined{
 if(!/^-?\d+(?:[.,]\d{1,2})?$/.test(text.trim()))return undefined
 const n=Math.round(Number(text.trim().replace(',','.'))*100)
 return Number.isSafeInteger(n)&&Math.abs(n)<=limit?n:undefined
}

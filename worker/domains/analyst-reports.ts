import {listOrdersFinanceSummary} from './activity.ts'
import {listFinanceReports} from './finance-reports.ts'
import {readWarehouseCapital} from './warehouse-capital.ts'
import {readStockCoverage} from './warehouse-stock-coverage.ts'
import {getWarehouseAttentionSummary} from './warehouse-attention.ts'
import {listWarehouseDemand} from './warehouse-demand.ts'
import {readWorkshopCounts,listWorkshopTasks} from './workshop.ts'
import {readWorkshopSettlementLedger} from './workshop-settlements.ts'
import {listCallCentreRecords,listLeadRecords} from './team.ts'
import {getDashboardInsights} from './inventory-read.ts'
import {validDate} from '../../shared/targetMetrics.ts'
import type {WarehouseCapitalSnapshot} from '../../shared/warehouse-capital-types.ts'

type Args=Record<string,unknown>
type Reader=(name:string,args:Args)=>Promise<unknown>
const dayMs=86400000
export const localToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
export const shiftDay=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*dayMs).toISOString().slice(0,10)
export function weekPeriods(today:string,weekEnding?:unknown){
 if(!validDate(today))throw Error('Некорректная текущая дата.')
 const weekday=new Date(today+'T00:00:00Z').getUTCDay()
 const end=weekEnding===undefined?shiftDay(today,-(weekday===0?7:weekday)):String(weekEnding)
 if(!validDate(end)||new Date(end+'T00:00:00Z').getUTCDay()!==0||end>=today)throw Error('Укажите воскресенье завершённой недели.')
 const start=shiftDay(end,-6)
 return {week:{startDate:start,endDate:end},previous:{startDate:shiftDay(start,-7),endDate:shiftDay(end,-7)},month:{startDate:end.slice(0,7)+'-01',endDate:end}}
}
export const reportDays=(start:string,end:string)=>Array.from({length:Math.round((Date.parse(end)-Date.parse(start))/dayMs)+1},(_,i)=>shiftDay(start,i))
export function dateRange(a:Args,today=localToday()){
 const startDate=String(a.startDate??''),endDate=String(a.endDate??'')
 if(!validDate(startDate)||!validDate(endDate)||startDate>endDate||endDate>today||Date.parse(endDate)-Date.parse(startDate)>30*dayMs)throw Error('Укажите период до 31 дня.')
 return {startDate,endDate}
}
const channel={type:'string',enum:['all','retail','wholesale'],default:'all'}
const range={startDate:{type:'string',description:'YYYY-MM-DD'},endDate:{type:'string',description:'YYYY-MM-DD'},salesChannel:channel}
const page={offset:{type:'integer',minimum:0,maximum:20000,default:0},limit:{type:'integer',minimum:1,maximum:200,default:100}}
const source={type:'string',enum:['warehouse','boutique']}
const product={type:'string',description:'Фильтр по названию модели (необязательный).'}
const tool=(name:string,description:string,properties:Record<string,unknown>,required:string[]=[])=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}})
export const expandedTools=[
 tool('weekly_business_report','Еженедельный управленческий отчёт за последнюю завершённую неделю пн–вс. Вызывает выбранный раздел; для полного отчёта запросить все разделы, warehouse_coverage для обоих складов и при необходимости детализацию. overview сравнивает неделю, предыдущую неделю и месяц до воскресенья, отдельно розница/опт. Остатки и текущий долг всегда на дату запроса.',{weekEnding:{type:'string',description:'Воскресенье завершённой недели; по умолчанию последнее завершённое.'},section:{type:'string',enum:['overview','finance','profit','warehouse','movements','operations','marketing','commercial','plans','dashboard'],default:'overview'},period:{type:'string',enum:['week','previous','month'],default:'week'}}),
 tool('finance_breakdown','Отчёты по менеджерам, товарам, городам, дням, возвратам, обменам и погашениям долгов. Агрегаты без персональных данных клиентов.',{...range},['startDate','endDate']),
 tool('dds_summary','ДДС: приход средств, расходы по статьям, корректировки, остатки на начало и конец периода, текущий остаток. Не считать закупки автоматически расходом прибыли.',range,['startDate','endDate']),
 tool('warehouse_stock','Все текущие складские позиции с ценами, количеством, резервом, свободным остатком и оценкой; постранично, фильтр по складу и модели.',{...page,source:{type:'string',enum:['all','warehouse','boutique'],default:'all'},product}),
 tool('warehouse_coverage','Прогноз обеспеченности и дефицит по вариантам, риски и спрос моделей. Склад или бутик. Сначала опасные позиции, затем остальные. Тяжёлый отчёт.',{...page,source,product},['source']),
 tool('warehouse_movements','Приходы, списания, продажи, возвраты, перемещения, ревизионные и обратные движения за период по фактическому времени Алматы. Знаки сохраняются; перемещение не считать продажей.',{...range,...page,source:{type:'string',enum:['all','warehouse','boutique'],default:'all'},product},['startDate','endDate']),
 tool('model_trends','Динамика спроса моделей за 30/60/90 дней и предыдущий сопоставимый период или два календарных месяца, с качеством истории.',{days:{type:'integer',enum:[30,60,90],default:30},month:{type:'string',description:'YYYY-MM, необязательно'},salesChannel:channel,...page,product}),
 tool('workshop_summary','Цех: активные, срочные и готовые задачи, просрочка и перечень моделей, долг, выплаты, начисления, корректировки и неоценённые работы за период.',range,['startDate','endDate']),
 tool('manager_activity','Лиды и Call Centre по сотрудникам и дням, продажи розницы, конверсии и качество данных.',range,['startDate','endDate']),
 tool('dashboard_summary','Сводка дашборда за текущий месяц: план, темп и прогноз, новые и повторные клиенты, статус отправки заказов, просрочка цеха.',{}),
]
const num=(n:unknown)=>Number(n??0)
const matches=(name:string,query:unknown)=>!query||name.toLocaleLowerCase('ru').includes(String(query).toLocaleLowerCase('ru'))
export function reportPage<T>(rows:T[],a:Args){
 const offset=a.offset??0,limit=a.limit??100
 if(typeof offset!=='number'||!Number.isInteger(offset)||offset<0||offset>20000||typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>200)throw Error('Некорректная страница.')
 return {rows:rows.slice(offset,offset+limit),totalRows:rows.length,offset,limit,hasMore:offset+limit<rows.length}
}
export function capitalDetail(s:WarehouseCapitalSnapshot,a:Args){
 const risks=new Map<string,{state:string;stockRows:number;quantity:number;free:number;knownCost:number;unknownCostQuantity:number}>()
 const byModel=new Map<string,{product:string;category:string;productId:number|null;variants:number;verifiedVariants:number;currentQuantity:number;verifiedCurrentQuantity:number;averageQuantity:number;issued:number}>()
 for(const r of s.rows){
  const state=r.history?.state??'unknown'
  const x=risks.get(state)||{state,stockRows:0,quantity:0,free:0,knownCost:0,unknownCostQuantity:0}
  x.stockRows++;x.quantity+=r.quantity;x.free+=r.free;x.knownCost+=r.costValue??0;x.unknownCostQuantity+=r.costValue===null?r.quantity:0;risks.set(state,x)
 }
 for(const r of s.turnover||[]){
  const key=JSON.stringify([r.productId,r.product,r.category]),x=byModel.get(key)||{product:r.product,category:r.category,productId:r.productId,variants:0,verifiedVariants:0,currentQuantity:0,verifiedCurrentQuantity:0,averageQuantity:0,issued:0}
  x.variants++;x.currentQuantity+=r.currentQuantity
  if(r.issued!==null&&r.averageQuantity!==null){x.verifiedVariants++;x.verifiedCurrentQuantity+=r.currentQuantity;x.averageQuantity+=r.averageQuantity;x.issued+=r.issued}
  byModel.set(key,x)
 }
 const models=[...byModel.values()].map(x=>({...x,averageQuantity:x.verifiedVariants?x.averageQuantity:null,issued:x.verifiedVariants?x.issued:null,turnover:x.verifiedVariants===x.variants&&x.averageQuantity>0?x.issued/x.averageQuantity:null,turnoverDays:x.verifiedVariants===x.variants&&x.issued>0?x.averageQuantity/x.issued*(s.historyPeriod?.days??90):null}))
 const rows=s.rows.filter(r=>matches(r.product,a.product)).sort((x,y)=>(y.costValue??0)-(x.costValue??0)||y.quantity-x.quantity||x.stockId-y.stockId)
 const riskPositions=['idle','slow','excess','unknown','new','replenished','other'].map(state=>({state,...reportPage(rows.filter(r=>r.history?.state===state),{offset:a.offset,limit:a.limit??30})}))
 return {risks:[...risks.values()],modelSalesQuality:s.modelSalesQuality,models:models.sort((x,y)=>y.currentQuantity-x.currentQuantity),riskPositions,note:'Оборачиваемость моделей рассчитана только при подтверждённой истории всех вариантов; частично проверенные количества выделены. Риск idle/slow/excess не является прогнозом дефицита.'}
}
function groupCounts<T>(rows:T[],key:(r:T)=>string,value:(r:T)=>number){
 const m=new Map<string,{key:string;count:number;amount:number}>()
 for(const r of rows){const k=key(r),x=m.get(k)||{key:k,count:0,amount:0};x.count++;x.amount+=value(r);m.set(k,x)}
 return [...m.values()].sort((a,b)=>b.amount-a.amount||a.key.localeCompare(b.key))
}
export async function readExpandedReport(db:D1Database,name:string,a:Args,read:Reader):Promise<unknown>{
 if(name==='weekly_business_report'){
  const periods=weekPeriods(localToday(),a.weekEnding),section=String(a.section??'overview'),period=String(a.period??'week')
  if(!['week','previous','month'].includes(period))throw Error('Некорректный период.')
  const dates=periods[period as keyof typeof periods]
  if(section==='overview'){
   const comparison=[]
   for(const [label,r] of Object.entries(periods)){
    const sales=[]
    for(const salesChannel of ['all','retail','wholesale']){const u=new URL('https://report.invalid/?'+new URLSearchParams({...r,salesChannel}));const s=await listOrdersFinanceSummary(db,u);sales.push({salesChannel,...s.overview,netReceipts:s.overview.grossReceived-s.overview.totalReturned})}
    comparison.push({label,...r,sales})
   }
   return {ok:true,periods,comparison,sections:['finance','profit','warehouse','movements','operations','marketing','commercial','plans','dashboard'],instructions:'Запросить каждый раздел отдельно для полной сводки; profit и marketing также за previous и month; warehouse_coverage отдельно для warehouse и boutique. Долги и остатки относятся к дате запроса. Не складывать повторяющиеся показатели каналов all и retail/wholesale. Чистая прибыль и денежные поступления различаются.'}
  }
  const names:Record<string,string>={finance:'finance_summary',profit:'profit_and_models',warehouse:'stock_summary',movements:'warehouse_movements',operations:'workshop_summary',marketing:'target_rnp',commercial:'finance_breakdown',plans:'manager_plans',dashboard:'dashboard_summary'}
  const selected=names[section]
  if(!selected)throw Error('Некорректный раздел.')
  const args=section==='warehouse'?{history:true}:section==='dashboard'?{}:{...dates,...(section==='marketing'?{}:{salesChannel:'all'})}
  const data=await read(selected,args)
  return {ok:true,section,period,periods,data,...(section==='finance'?{dds:await read('dds_summary',dates)}:{})}
 }
 if(name==='warehouse_stock'){
  const s=await readWarehouseCapital(db),source=String(a.source??'all')
  if(!['all','warehouse','boutique'].includes(source))throw Error('Некорректный склад.')
  const rows=s.rows.filter(r=>(source==='all'||r.source===source)&&matches(r.product,a.product)).sort((x,y)=>x.product.localeCompare(y.product,'ru')||x.stockId-y.stockId)
  return {ok:true,capturedAt:s.capturedAt,source,totals:s.totals,bySource:s.bySource,positions:reportPage(rows,a)}
 }
 if(name==='warehouse_coverage'){
  const source=String(a.source??'')
  if(!['warehouse','boutique'].includes(source))throw Error('Некорректный склад.')
  const s=await readStockCoverage(db,new URL('https://report.invalid/?source='+source))
  if(!s.ok||!s.rows)return s
  const priorities=['empty','low','check','insufficient','no-evidence','ok','no-stock','not-stocked','archived']
  const counts:Record<string,number>={}
  for(const r of s.rows)counts[r.risk]=(counts[r.risk]||0)+1
  const rank=(risk:string)=>priorities.includes(risk)?priorities.indexOf(risk):99
  const rows=s.rows.filter(r=>matches(r.product,a.product)).sort((x,y)=>rank(x.risk)-rank(y.risk)||y.regularRetailIssued-x.regularRetailIssued||x.variantId-y.variantId)
  const {rows:_,...meta}=s
  return {...meta,riskCounts:counts,positions:reportPage(rows,a)}
 }
 if(name==='model_trends'){
  const days=String(a.days??30),salesChannel=String(a.salesChannel??'all'),u=new URL('https://report.invalid/?'+new URLSearchParams({mode:'trends',days,channel:salesChannel}))
  if(a.month!==undefined)u.searchParams.set('month',String(a.month))
  const s=await listWarehouseDemand(db,u)
  if(!s.ok||!('currentRows' in s)||!Array.isArray(s.currentRows)||!Array.isArray(s.previousRows))return s
  const {currentRows,previousRows,...meta}=s
  return {...meta,currentRows:reportPage(currentRows.filter(r=>matches(r.product,a.product)),a),previousRows:reportPage(previousRows.filter(r=>matches(r.product,a.product)),a)}
 }
 if(name==='dashboard_summary'){
  const d=await getDashboardInsights(db)
  return {ok:true,generatedAt:d.generatedAt,summary:Object.fromEntries(Object.entries(d.summary).filter(([k])=>!['criticalStockCount','negativeStockCount','zeroStockCount','popularLowStockCount','warehouseWarnings','boutiqueWarnings'].includes(k))),pace:d.pace,daily:d.daily,workshopWarnings:d.workshopWarnings.map(({productName,gender,color,size,material,length,quantity,urgent,dueDate,waitingDays,overdueDays,status})=>({productName,gender,color,size,material,length,quantity,urgent,dueDate,waitingDays,overdueDays,status})),note:'Складские показатели брать из warehouse_stock, warehouse_coverage и stock_summary, не из устаревших нулевых полей дашборда.'}
 }
 const dates=dateRange(a),{startDate:start,endDate:end}=dates,salesChannel=String(a.salesChannel??'all')
 if(!['all','retail','wholesale'].includes(salesChannel))throw Error('Некорректный канал.')
 const url=new URL('https://report.invalid/?'+new URLSearchParams({...dates,salesChannel,start,end,channel:salesChannel,from:start,to:end}))
 if(name==='finance_breakdown'){
  const f=await listFinanceReports(db,url),r=f.reports
  const exchanges=r.exchanges.filter(x=>String(x.status??'completed')!=='cancelled')
  return {ok:true,...dates,salesChannel,overview:f.overview,managers:salesChannel==='wholesale'?[]:r.managers,products:r.products,cities:r.cities,days:r.days,paymentMethods:r.paymentMethods,paymentReconciliationByDay:r.paymentReconciliationByDay,managerDays:salesChannel==='wholesale'?[]:r.managerDays,productDays:r.productDays,cityDays:r.cityDays,returns:{count:r.returns.length,byMethod:groupCounts(r.returns,x=>String(x.payment_method??''),x=>num(x.amount)),byDay:r.returnDays.map(x=>({date:x.date,count:x.count,total:x.total}))},exchanges:{count:exchanges.length,byAction:groupCounts(exchanges,x=>String(x.financial_action??''),x=>num(x.financial_amount))},debtPayments:{count:r.closedDebts.length,byMethod:groupCounts(r.closedDebts,x=>String(x.method??''),x=>num(x.amount)),byDay:r.closedDebtDays.map(x=>({date:x.date,count:x.count,total:x.total}))},note:'Суммы возвратов, обменов и погашений могут уже входить в общий денежный отчёт; не вычитать повторно.'}
 }
 if(name==='dds_summary'){
  if(salesChannel!=='all')throw Error('ДДС не разделён по каналам.')
  const signed="CASE e.kind WHEN 'funding' THEN e.amount WHEN 'reversal_expense' THEN e.amount WHEN 'expense' THEN -e.amount WHEN 'reversal_funding' THEN -e.amount END"
  const adjust="e.category='__dds_balance_adjustment_v1__' AND e.reverses_entry_id IS NULL AND e.kind IN ('funding','reversal_funding')"
  const [totals,categories]=await Promise.all([
   db.prepare(`SELECT COALESCE(SUM(${signed}),0) currentBalance,COALESCE(SUM(CASE WHEN business_date < ? THEN ${signed} ELSE 0 END),0) openingBalance,COALESCE(SUM(CASE WHEN business_date BETWEEN ? AND ? AND (${adjust}) THEN ${signed} ELSE 0 END),0) adjusted,COALESCE(SUM(CASE WHEN business_date BETWEEN ? AND ? AND e.kind IN ('funding','reversal_funding') AND NOT (${adjust}) THEN ${signed} ELSE 0 END),0) added,COALESCE(SUM(CASE WHEN business_date BETWEEN ? AND ? AND e.kind IN ('expense','reversal_expense') THEN -(${signed}) ELSE 0 END),0) spent FROM dds_entries e`).bind(start,start,end,start,end,start,end).first<Record<string,number>>(),
   db.prepare("SELECT CASE WHEN e.kind='expense' THEN e.category ELSE origin.category END category,CASE WHEN e.kind='expense' THEN e.article ELSE origin.article END article,SUM(CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END) amount FROM dds_entries e LEFT JOIN dds_entries origin ON origin.id=e.reverses_entry_id WHERE e.business_date BETWEEN ? AND ? AND e.kind IN ('expense','reversal_expense') GROUP BY 1,2 HAVING SUM(CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END)<>0 ORDER BY amount DESC").bind(start,end).all()
  ])
  return {ok:true,...dates,...totals,closingBalance:num(totals?.openingBalance)+num(totals?.added)-num(totals?.spent)+num(totals?.adjusted),categories:categories.results||[]}
 }
 if(name==='warehouse_movements'){
  if(salesChannel!=='all')throw Error('Движения склада не разделены по каналам.')
  const source=String(a.source??'all')
  if(!['all','warehouse','boutique'].includes(source))throw Error('Некорректный склад.')
  const from=new Date(Date.parse(start+'T00:00:00+05:00')).toISOString(),until=new Date(Date.parse(shiftDay(end,1)+'T00:00:00+05:00')).toISOString()
  const [totals,details]=await Promise.all([
   db.prepare("SELECT inventory_source AS source,movement_type AS movementType,reference_type AS referenceType,COUNT(*) AS count,SUM(quantity_delta) AS netQuantity,SUM(MAX(0,quantity_delta)) AS incoming,SUM(MAX(0,-quantity_delta)) AS outgoing FROM inventory_movements WHERE created_at>=? AND created_at<? AND (?='all' OR inventory_source=?) GROUP BY 1,2,3 ORDER BY 1,2,3").bind(from,until,source,source).all(),
   db.prepare("SELECT inventory_source AS source,movement_type AS movementType,reference_type AS referenceType,product_name_snapshot AS product,gender_snapshot AS gender,color_snapshot AS color,size_snapshot AS size,material_snapshot AS material,length_snapshot AS length,COUNT(*) AS count,SUM(quantity_delta) AS netQuantity,SUM(MAX(0,quantity_delta)) AS incoming,SUM(MAX(0,-quantity_delta)) AS outgoing FROM inventory_movements WHERE created_at>=? AND created_at<? AND (?='all' OR inventory_source=?) GROUP BY 1,2,3,4,5,6,7,8,9 ORDER BY 1,2,3,4,5,6,7,8,9 LIMIT 20001").bind(from,until,source,source).all<{product:string}>()
  ])
  if((details.results||[]).length>20000)throw Error('Слишком много движений; сократите период.')
  return {ok:true,...dates,source,totals:totals.results||[],positions:reportPage((details.results||[]).filter(r=>matches(r.product,a.product)),a),note:'Входы и выходы показывают фактические записи движений, включая обратные; netQuantity сохраняет знак. Перемещение между складом и бутиком не продажа.'}
 }
 if(name==='workshop_summary'){
  if(salesChannel!=='all')throw Error('Расчёты цеха общие для обоих каналов.')
  const [counts,ledger,active]=await Promise.all([readWorkshopCounts(db),readWorkshopSettlementLedger(db,url),listWorkshopTasks(db,new URL('https://report.invalid/?view=active&limit=500&includeCounts=0'))])
  const {events:_,hasMore:__,nextBeforeId:___,...settlements}=ledger
  const tasks=active.tasks.map(({salesChannel,productName,gender,color,size,material,length,quantity,urgent,dueDate,status,orderDate})=>({salesChannel,productName,gender,color,size,material,length,quantity,urgent,dueDate,status,orderDate}))
  return {ok:true,...dates,counts,settlements,closingBalance:ledger.range.openingBalance+ledger.days.reduce((n,r)=>n+num(r.netChange),0),activeTasks:{count:tasks.length,truncated:tasks.length<counts.activeCount,overdueCount:tasks.filter(t=>t.dueDate&&t.dueDate<localToday()).length,rows:tasks.sort((x,y)=>Number(y.urgent)-Number(x.urgent)||x.orderDate.localeCompare(y.orderDate)).slice(0,100),shown:Math.min(100,tasks.length)},note:'Текущие задачи и текущий долг на дату запроса; начисления и выплаты в выбранном периоде. Выплаты цеху не вычитать из прибыли повторно.'}
 }
 if(name==='manager_activity'){
  if(salesChannel==='wholesale')throw Error('Менеджеры работают с розницей.')
  const [l,c]=await Promise.all([listLeadRecords(db,url),listCallCentreRecords(db,url)])
  return {ok:true,...dates,leads:{totals:l.totals,rows:l.rows.map(({date,manager,acceptedCount,badCount,qualifiedCount,salesCount,conversionRate})=>({date,manager,acceptedCount,badCount,qualifiedCount,salesCount,conversionRate}))},callCentre:{totals:c.totals,rows:c.rows.map(({date,manager,acceptedLeads,callsMade,callsAccepted,fakeCount,refusalCount,potentialCount,callAcceptanceRate})=>({date,manager,acceptedLeads,callsMade,callsAccepted,fakeCount,refusalCount,potentialCount,callAcceptanceRate}))}}
 }
 throw Error('Unknown tool')
}
export async function warehouseAttention(db:D1Database){
 const s=await getWarehouseAttentionSummary(db)
 return {total:s.total,counts:s.counts}
}

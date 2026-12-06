import assert from 'node:assert/strict'
import {automaticProfit,expenseGroup,profitDisplay} from '../shared/automatic-profit.ts'
import {buildBusinessPerformanceXlsx} from '../src/features/inventory/views/warehouseReportExcel.ts'
import {buildBusinessPerformanceDocx} from '../src/features/inventory/views/warehouseReportDocument.ts'
import {unzipSync} from 'fflate'
const part=(quantity,revenue,cost)=>({quantity,revenue,cost,profit:revenue-cost,margin:revenue?(revenue-cost)/revenue*100:null})
const d={ok:true,basis:'shipment',startDate:'2026-11-01',endDate:'2026-11-30',channel:'all',orderCount:2,orderRevenue:100000,unallocatedOrders:0,unallocatedRevenue:0,unknownQuantity:0,unknownRevenue:0,retainedOrders:0,retainedRevenue:0,historical:part(2,40000,15000),retailHistorical:part(2,60000,25000),estimated:part(0,0,0),models:[],expenses:{dds:[
 {category:'Зарплата — менеджеры',article:'Оклад',amount:10000},
 {category:'Помещение',article:'Аренда',amount:8000},
 {category:'Налоги и комиссии',article:'Налоги',amount:2000},
 {category:'Налоги и комиссии',article:'Комиссия Kaspi',amount:1000},
 {category:'Закуп товара',article:'Закуп — цех',amount:20000},
 {category:'Маркетинг и контент',article:'Таргет (рекламный бюджет)',amount:5000}
 ],workshop:{charged:12000,paid:10000,unpriced:0},target:[{type:'messages',kztMinor:500000,usdMinor:null,days:3}]}}
const e={delivery:4000,partialOrders:0,returnsCount:0,exchangeCount:0}
const a=automaticProfit(d,e)
assert.equal(a.coveredRevenue,100000);assert.equal(a.knownCost,40000);assert.equal(a.gross,60000)
assert.equal(a.expenseTotal,30000);assert.equal(a.net,30000);assert.equal(a.tax,2000);assert.equal(a.margin,30)
assert(!a.expenseLines.find(r=>r.group==='stock').included)
assert.equal(automaticProfit({...d,unknownQuantity:1,unknownRevenue:0},e).net,null)
assert.equal(automaticProfit(d,{...e,returnsCount:1}).net,null)
assert.equal(automaticProfit(d,{...e,partialOrders:1}).net,null)
assert.equal(automaticProfit(d,{...e,delivery:null}).net,null)
const overlap={...d,expenses:{...d.expenses,dds:[...d.expenses.dds,{category:'Доставка клиенту',article:'Курьер — вокзал',amount:4000}]}}
assert.equal(automaticProfit(overlap,e).net,null)
assert.equal(automaticProfit(overlap,e).expenseTotal,30000)
assert.equal(automaticProfit(overlap,{...e,delivery:0}).net,30000)
assert.equal(expenseGroup('Прочее','Возвраты клиентам'),'refunds')
assert.equal(expenseGroup('Помещение','Ремонт и оборудование'),'premises')
const changed={...d,expenses:{...d.expenses,dds:[...d.expenses.dds,{category:'Новое',article:'Новая статья',amount:500}]}}
assert.equal(automaticProfit(changed,e).net,29500)
const withAds=(target,dds)=>automaticProfit({...d,expenses:{...d.expenses,target,dds:[...d.expenses.dds.filter(r=>r.article!=='Таргет (рекламный бюджет)'),...dds]}},e)
const target=(kztMinor,usdMinor=null,usdWithoutKztDays=0,type='messages')=>({type,kztMinor,usdMinor,days:kztMinor===null?0:1,usdWithoutKztDays})
const dds=(amount)=>({category:'Маркетинг и контент',article:'Таргет (рекламный бюджет)',amount})
const studio={category:'Маркетинг и контент',article:'Студия',amount:15000}
let ad=withAds([target(17246300,37758)],[studio])
assert.equal(ad.expenseTotal,212463);assert.equal(ad.net,-152463);assert.equal(ad.advertising.source,'target')
assert.equal(ad.advertising.includedKzt,172463);assert.equal(ad.expenseGroups.find(r=>r.group==='marketing').amount,187463)
ad=withAds([], [dds(5000)]);assert.equal(ad.net,30000);assert.equal(ad.advertising.source,'dds')
ad=withAds([target(500000,1000)],[dds(5000)]);assert.equal(ad.net,30000);assert.equal(ad.expenseLines.filter(r=>r.included&&r.group==='marketing').length,1)
ad=withAds([target(700000)],[dds(5000)]);assert.equal(ad.result,28000);assert.equal(ad.net,null);assert.equal(ad.advertising.differenceKzt,2000)
ad=withAds([],[]);assert.equal(ad.net,35000);assert.equal(ad.advertising.source,'none')
ad=withAds([target(0)],[dds(5000)]);assert.equal(ad.result,35000);assert.equal(ad.net,null)
ad=withAds([target(null,2000,1)],[dds(5000)]);assert.equal(ad.result,30000);assert.equal(ad.net,null);assert.equal(ad.advertising.source,'dds')
ad=withAds([target(500025,1000,0),target(100050,1000,0,'traffic')],[]);assert.equal(ad.expenseTotal,31000.75);assert.equal(ad.net,28999.25)
ad=withAds([target(500000,1000,1)],[]);assert.equal(ad.net,null)
const wholesaleAd=withAds([target(500000),target(100000,null,0,'traffic'),target(250000,null,0,'wholesale')],[dds(8500)])
assert.equal(wholesaleAd.advertising.targetKzt,8500)
assert.equal(wholesaleAd.advertising.retailKzt,6000)
assert.equal(wholesaleAd.advertising.wholesaleKzt,2500)
assert.equal(wholesaleAd.expenseTotal,33500)
assert.equal(wholesaleAd.net,26500)
assert.equal(wholesaleAd.expenseLines.filter(r=>r.included&&r.group==='marketing').length,2)
assert.equal(wholesaleAd.expenseLines.find(r=>r.article==='Таргет (рекламный бюджет)').included,false)
const mismatchAd=withAds([target(600000),target(250000,null,0,'wholesale')],[dds(6000)])
assert.equal(mismatchAd.net,null)
assert.equal(mismatchAd.advertising.differenceKzt,2500)
assert.equal(mismatchAd.expenseTotal,33500)
const wholesaleSnapshot={...d,expenses:{...d.expenses,target:[target(500000),target(250000,null,0,'wholesale')]},automaticProfit:wholesaleAd}
const wholesaleBook=unzipSync(buildBusinessPerformanceXlsx(wholesaleSnapshot))
assert(Object.entries(wholesaleBook).some(([name,value])=>name.startsWith('xl/worksheets/')&&new TextDecoder().decode(value).includes('Оптовка')))
const wholesaleDoc=await buildBusinessPerformanceDocx(wholesaleSnapshot)
assert(new TextDecoder().decode(unzipSync(new Uint8Array(await wholesaleDoc.arrayBuffer()))['word/document.xml']).includes('Оптовка'))
console.log('WHOLESALE_TARGET_PROFIT_AND_EXPORTS_NO_DOUBLE_COUNT_PASS')
const snapshot={...d,automaticProfit:a}
const zip=unzipSync(buildBusinessPerformanceXlsx(snapshot))
const read=(z,k)=>new TextDecoder().decode(z[k])
assert(read(zip,'xl/worksheets/sheet1.xml').includes('Расчётная чистая прибыль'))
assert(read(zip,'xl/worksheets/sheet1.xml').includes('<v>30000</v>'))
assert(read(zip,'xl/worksheets/sheet1.xml').includes('Таргет · источник'))
const word=await buildBusinessPerformanceDocx(snapshot)
const xml=read(unzipSync(new Uint8Array(await word.arrayBuffer())),'word/document.xml')
assert(xml.includes('Расчётная чистая прибыль')&&xml.includes('30')&&xml.includes('Статьи расходов')&&xml.includes('Таргет · источник'))
const missing={...d,orderRevenue:110000,unknownQuantity:1,unknownRevenue:10000};missing.automaticProfit=automaticProfit(missing,e)
assert.equal(missing.automaticProfit.net,null);assert.equal(profitDisplay(missing).value,30000);assert.equal(profitDisplay(missing).partial,true)
assert.equal(profitDisplay({...d,automaticProfit:a}).partial,false)
console.log('AUTOMATIC_PROFIT_RECORDED_EXPENSES_NO_DOUBLE_COUNT_AND_EXPORTS_PASS')

const salaryDds=automaticProfit({...d,expenses:{...d.expenses,dds:[{category:'Зарплата — менеджеры',article:'Оклад',amount:10000},{category:'Зарплата — менеджеры',article:'Оклад',amount:-2000},{category:'Зарплата — склад',article:'Бонус KPI',amount:500}]}}, {...e,delivery:0})
assert.equal(salaryDds.expenseGroups.find(r=>r.group==='payroll').amount,8500)
const noSalary=automaticProfit({...d,salary:{totalSalary:950890},expenses:{...d.expenses,dds:[]}}, {...e,delivery:0})
assert.equal(noSalary.expenseGroups.some(r=>r.group==='payroll'),false)

const cohort={...d,basis:'order',orderCohort:{returnsCount:1,exchangeCount:1,cashRefunds:2000},revenueBridge:{crossPeriodChanges:0,periodReturnCount:1,periodReturnKnownCount:1,periodExchangeCount:1,periodExchangeKnownCount:1,unverifiedOrders:0,unexplainedOrders:0}}
const verified=automaticProfit(cohort,{...e,returnsCount:1,exchangeCount:1})
assert.equal(verified.net,31000)
assert.equal(verified.issues.length,0)
const cross=automaticProfit({...cohort,revenueBridge:{...cohort.revenueBridge,crossPeriodChanges:1}},e)
assert.equal(cross.net,null);assert(cross.issues.includes('Изменения заказов между периодами: 1'))
const mismatch=automaticProfit({...cohort,revenueBridge:{...cohort.revenueBridge,unexplainedOrders:1}},e)
assert.equal(mismatch.net,null)
const unknown=automaticProfit({...cohort,revenueBridge:{...cohort.revenueBridge,periodReturnKnownCount:0}},{...e,returnsCount:1})
assert.equal(unknown.net,null);assert(unknown.issues.includes('Возвраты без подтверждённой истории: 1'))
assert.equal(automaticProfit({...cohort,revenueBridge:undefined},{...e,returnsCount:1}).net,null)
console.log('AUTOMATIC_PROFIT_VERIFIED_COHORT_CHANGES_PASS')

const {estimateBusinessFees}=await import('../shared/business-fees.ts')
const fees=estimateBusinessFees([{method:'КРЕДИТ',amount:10000},{method:'RED',amount:10000},{method:'РАССРОЧКА',amount:10000},{method:'KASPI PAY',amount:10000},{method:'ТЕРМИНАЛ',amount:60000}],100000)
assert.equal(fees.commission,2680);assert.equal(fees.tax,3000);assert.equal(fees.unknownPaymentAmount,60000);assert.equal(fees.vatExcluded,true)
const charged=automaticProfit(cohort,{...e,fees})
assert.equal(charged.expenseTotal,32680);assert.equal(charged.result,27320);assert.equal(charged.net,null);assert.equal(charged.tax,3000)
assert.equal(charged.expenseLines.filter(r=>r.included&&r.group==='tax').length,1)
assert.equal(expenseGroup('Доставка к нам','Возврат Казпочта'),'returnLogistics')
const returned=automaticProfit({...cohort,expenses:{...cohort.expenses,dds:[...cohort.expenses.dds,{category:'Доставка к нам',article:'Возврат Казпочта',amount:4440}]}},{...e,fees})
assert.equal(returned.expenseTotal,charged.expenseTotal+4440)
console.log('COHORT_TAX_AND_PAYMENT_FEES_NO_DOUBLE_COUNT_PASS')

const allOrdinary=automaticProfit({...cohort,expenses:{...cohort.expenses,dds:[...cohort.expenses.dds,{category:'Доставка к нам',article:'Курьер Астана',amount:30000},{category:'Помещение',article:'Ремонт и оборудование',amount:28000},{category:'Доставка к нам',article:'Возврат Казпочта',amount:4440},{category:'Прочее',article:'Прочее',amount:9500}]}},{...e,fees})
assert.equal(allOrdinary.expenseTotal,charged.expenseTotal+71940)
assert.equal(allOrdinary.unclassifiedExpenses,0)
assert.equal(allOrdinary.expenseGroups.find(r=>r.group==='returnLogistics').amount,34440)
assert.equal(allOrdinary.expenseLines.find(r=>r.article==='Закуп — цех').included,false)
assert.equal(allOrdinary.issues.some(r=>r.includes('нераспределённые')),false)
assert.equal(allOrdinary.commissionDeferred,1000)
console.log('ORDINARY_DDS_EXPENSES_INCLUDED_WITHOUT_CLASSIFICATION_BLOCK_PASS')

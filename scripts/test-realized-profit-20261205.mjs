import assert from 'node:assert/strict'
import {realizedEntries} from '../worker/domains/realized-profit.ts'
import {summarizeRealized,profitGroups,profitExecutionKey} from '../shared/realized-profit.ts'
import {automaticProfit} from '../shared/automatic-profit.ts'
import {buildBusinessPerformanceXlsx} from '../src/features/inventory/views/warehouseReportExcel.ts'
import {buildBusinessPerformanceDocx} from '../src/features/inventory/views/warehouseReportDocument.ts'
import {unzipSync} from 'fflate'
const item=(id,extra={})=>({orderId:1,itemId:id,channel:'retail',productId:1,variantId:id,name:'ШАПАН',material:'Замша',length:'Стандарт',gender:'ЖЕН',category:'adult',color:'Красный',size:String(42+id*2),quantity:1,price:10000,lineTotal:10000,stockStatus:'written_off',wholesaleCost:null,catalogCost:8000,priceCorrected:0,...extra})
const dispatch=(i,id,date,quantity=1)=>({orderId:i.orderId,itemId:i.itemId,id,date,status:'sent',quantity,cancelled:0,variantId:i.variantId,source:'warehouse',snapshotOrder:i.orderId,snapshotQuantity:quantity,snapshotVariant:i.variantId,snapshotSource:'warehouse',snapshotPrice:i.price,snapshotCost:4000})
const order=(extra={})=>({id:1,channel:'retail',pricing:'itemized_v1',shipping:'partial',shipDate:null,total:20000,busy:0,...extra})
const base={orders:[order()],items:[item(1),item(2,{stockStatus:'reserved'})],dispatches:[dispatch(item(1),1,'2026-11-30')],corrections:[],returns:[],returnLines:[],exchanges:[],exchangeLines:[],lifecycle:[],legacyFlags:[],invalidReturns:new Set()}
const report=(e,start='2026-11-01',end='2026-11-30')=>{const x=realizedEntries(e,start,end);return summarizeRealized(x.entries,x.quality,start,end)}
let p=report(base)
assert.equal(p.orderRevenue,10000);assert.equal(p.retailHistorical.cost,4000);assert.equal(p.unallocatedOrders,0);assert.equal(p.variants.length,1)
const returned={...base,items:[item(1,{quantity:0,lineTotal:0}),item(2,{stockStatus:'reserved'})],returns:[{orderId:1,id:1,date:'2026-12-01',amount:3000,postingId:1,reduction:10000,exchangeRefund:0,baselineOnly:0,proven:1}],returnLines:[{orderId:1,returnId:1,itemId:1,action:'physical_return_pending',quantity:1,price:10000,reduction:10000,receiptId:1,destination:'warehouse',receivedAt:'2026-12-03T12:00:00Z'}],lifecycle:[{orderId:1,operationType:'return',operationId:1,receiptId:1,itemId:1,kind:'return_in',quantity:1,date:'2026-12-03',proven:1}]}
p=report(returned,'2026-12-01','2026-12-31')
assert.equal(p.orderRevenue,-10000);assert.equal(p.retailHistorical.cost,-4000);assert.equal(p.retailHistorical.profit,-6000);assert.equal(p.realization.restoredCost,4000);assert.equal(p.realization.unresolvedReturns,0)
p=report({...returned,lifecycle:[],returnLines:[{...returned.returnLines[0],receivedAt:null,destination:null}]},'2026-12-01','2026-12-31')
assert.equal(p.orderRevenue,-10000);assert.equal(p.retailHistorical.cost,0);assert.equal(p.realization.unresolvedReturns,0)
p=report({...returned,lifecycle:[{...returned.lifecycle[0],proven:0}]},'2026-12-01','2026-12-31')
assert.equal(p.realization.unresolvedReturns,1);assert.equal(p.realization.restoredCost,0)
const unshipped={...base,returns:[{orderId:1,id:2,date:'2026-11-30',amount:0,postingId:2,reduction:10000,exchangeRefund:0,baselineOnly:0,proven:1}],returnLines:[{orderId:1,returnId:2,itemId:2,action:'cancel_unresolved_reservation',quantity:1,price:10000,reduction:10000,receiptId:null,destination:null,receivedAt:null}]}
p=report(unshipped);assert.equal(p.orderRevenue,10000);assert.equal(p.realization.unresolvedReturns,0)
p=report({...unshipped,returns:[{...unshipped.returns[0],proven:0}]});assert.equal(p.realization.unresolvedReturns,1)
p=report({...unshipped,legacyFlags:[{orderId:1,legacyReturn:1,legacyBaseline:0}]});assert.equal(p.realization.unresolvedReturns,0)
p=report({...unshipped,invalidReturns:new Set([2])});assert.equal(p.realization.unresolvedReturns,1)
p=report({...unshipped,returns:[{...unshipped.returns[0],baselineOnly:1,reduction:0}],returnLines:[]});assert.equal(p.realization.unresolvedReturns,0)
const cancellation={...base,dispatches:[{...base.dispatches[0],status:'cancelled',cancelled:1}],corrections:[{orderId:1,dispatchId:1,date:'2026-12-01',quantity:1,restored:1}]}
p=report(cancellation,'2026-12-01','2026-12-31');assert.equal(p.orderRevenue,-10000);assert.equal(p.retailHistorical.cost,-4000);assert.equal(p.unallocatedOrders,0)
const old=item(1,{quantity:0,lineTotal:0}),replacement=item(2,{price:15000,lineTotal:15000,catalogCost:6500})
const exchange={...base,items:[old,replacement],exchanges:[{orderId:1,id:3,date:'2026-12-01',corrected:0,context:JSON.stringify({executionPlan:{orderId:1,exchangeDate:'2026-12-01',oldItems:[{orderItemId:1,quantity:1,unitPrice:10000,removedValue:10000,wasIssued:true,physicalState:'warehouse'}],newItems:[{productId:1,variantId:2,shipmentState:'sent',item:{quantity:1,unitPrice:15000}}]}})}],exchangeLines:[{orderId:1,exchangeId:3,receiptId:3,itemId:1,role:'old',quantity:1,destination:'warehouse',receivedAt:'2026-12-01',planKey:'exchange:set:old:1'},{orderId:1,exchangeId:3,receiptId:4,itemId:2,role:'new',quantity:1,destination:'warehouse',receivedAt:null,planKey:'exchange:set:new:1'}],lifecycle:[{orderId:1,operationType:'exchange',operationId:3,receiptId:3,itemId:1,kind:'exchange_old_in',quantity:1,date:'2026-12-01',proven:1},{orderId:1,operationType:'exchange',operationId:3,receiptId:4,itemId:2,kind:'exchange_new_out',quantity:1,date:'2026-12-01',proven:1}]}
p=report(exchange,'2026-12-01','2026-12-31')
assert.equal(p.orderRevenue,5000);assert.equal(p.retailHistorical.cost,-4000);assert.equal(p.estimated.cost,6500);assert.equal(p.realization.unresolvedExchanges,0)
assert.equal(p.variants.length,2)
const group=profitGroups(p.variants,r=>r.modelKey,r=>r.name)[0]
assert.equal(group.profit,2500);assert.equal(group.margin,50);assert.equal(profitGroups(group.rows,profitExecutionKey,r=>r.material).length,1)
const snapshot={ok:true,basis:'shipment',startDate:'2026-12-01',endDate:'2026-12-31',channel:'all',...p,retainedOrders:0,retainedRevenue:0,expenses:{dds:[],workshop:{charged:0,paid:0,unpriced:0},target:[]}}
snapshot.automaticProfit=automaticProfit(snapshot,{delivery:0,partialOrders:0,returnsCount:0,exchangeCount:0})
assert.equal(snapshot.automaticProfit.net,2500)
const decode=(b)=>new TextDecoder().decode(b)
const warehouse=unzipSync(buildBusinessPerformanceXlsx(snapshot,'models'))
assert(decode(warehouse['xl/workbook.xml']).includes('Варианты'))
assert(decode(warehouse['xl/worksheets/sheet2.xml']).includes('Замша'))
const finance=unzipSync(buildBusinessPerformanceXlsx(snapshot,'summary'))
assert(!decode(finance['xl/workbook.xml']).includes('name="Модели"'))
const doc=await buildBusinessPerformanceDocx(snapshot,'models')
assert(decode(unzipSync(new Uint8Array(await doc.arrayBuffer()))['word/document.xml']).includes('Красный'))
const finDoc=await buildBusinessPerformanceDocx(snapshot,'summary')
assert(!decode(unzipSync(new Uint8Array(await finDoc.arrayBuffer()))['word/document.xml']).includes('Прибыльность моделей'))
console.log('REALIZED_PROFIT_PARTIAL_RETURNS_EXCHANGE_DETAIL_EXPORTS_PASS')

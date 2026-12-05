import assert from 'node:assert/strict'
import {buildModelDemand,modelDemandEstimate} from '../shared/model-stock-demand.ts'
const rows=[{productId:1,product:'Хит',variantId:1,active:1,free:2,risk:'ok',stockRows:1,activeReserved:0,issued:0},{productId:1,product:'Хит',variantId:2,active:1,free:null,risk:'not-stocked',stockRows:0,activeReserved:0,issued:0}]
const trend=[{productKey:'product:1',product:'Хит',source:'warehouse',sold:30,fallbackQuantity:0},{productKey:'product:1',product:'Хит',source:'boutique',sold:100,fallbackQuantity:0}]
const q={originalOrders:30,fallbackOrders:0,missingOrders:0,retainedOrders:0}
const d=buildModelDemand(trend,q,rows,'warehouse')['product:1']
assert.equal(d.ordered,30)
const a=modelDemandEstimate(rows,d)
assert.equal(a.daysLeft,2);assert.equal(a.rate,1);assert.equal(a.hot,true);assert.equal(a.complete,true)
assert.equal(modelDemandEstimate([{...rows[0],free:-1},rows[1]],d).daysLeft,null)
assert.equal(modelDemandEstimate(rows,{...d,ordered:0}).daysLeft,null)
assert.equal(buildModelDemand(trend,{...q,missingOrders:1},rows,'warehouse')['product:1'].complete,false)
const amb=buildModelDemand([{product:'Хит',source:'warehouse',sold:5}],q,[...rows,{productId:2,product:'Хит'}],'warehouse');assert.equal(amb['product:1'].ordered,0);assert.equal(amb['product:1'].complete,false)
assert.equal(buildModelDemand([{product:'Хит',source:'warehouse',sold:5}],q,rows,'warehouse')['product:1'].matchedByName,5)
console.log('MODEL_DEMAND_UNSHIPPED_SOURCE_RISK_AND_STOCK_QUALITY_PASS')

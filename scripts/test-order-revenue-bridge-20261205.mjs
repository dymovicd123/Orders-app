import assert from 'node:assert/strict'
import {summarizeRevenueBridge} from '../worker/domains/order-revenue-bridge.ts'
const orders=[{id:1,total_amount:800},{id:2,total_amount:550},{id:3,total_amount:400},{id:4,total_amount:200}]
const original=[{orderId:1,n:1,original:1000},{orderId:2,n:1,original:500},{orderId:3,n:1,original:450}]
const returns=[{id:1,orderId:1,date:'2026-12-03',refund:0,reduction:200},{id:2,orderId:7,date:'2026-12-02',refund:200,reduction:300},{id:3,orderId:3,date:'2026-12-01',refund:50,reduction:null}]
const exchanges=[{id:1,orderId:2,date:'2026-12-03',corrected:0,context:JSON.stringify({executionPlan:{orderId:2,exchangeDate:'2026-12-03',baselineTotalAmount:500,removedValue:100,addedValue:150,finalTotalAmount:550}})}]
const a=summarizeRevenueBridge(orders,original,returns,exchanges,'2026-12-01','2026-12-05')
assert.equal(a.originalKnown,1950);assert.equal(a.originalComplete,false);assert.equal(a.matchedOrders,2);assert.equal(a.unverifiedOrders,2)
assert.equal(a.unreconciledCurrentRevenue,600);assert.equal(a.unreconciledOriginalRevenue,450);
assert.equal(a.periodReturnReduction,500);assert.equal(a.periodPriorOrderReturns,300);assert.equal(a.periodReturnKnownCount,2);assert.equal(a.periodReturnCount,3);assert.equal(a.cohortReturnReduction,200);assert.equal(a.periodExchangeDelta,50)
const b=summarizeRevenueBridge([{id:1,total_amount:780}],original,returns,[],'2026-12-01','2026-12-05')
assert.equal(b.unexplainedDelta,-20);assert.equal(b.unexplainedOrders,1);assert.equal(b.matchedOrders,0)
console.log('ORDER_REVENUE_BRIDGE_NO_DOUBLE_SUBTRACTION_PASS')

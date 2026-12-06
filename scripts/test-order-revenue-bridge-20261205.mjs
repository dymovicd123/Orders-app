import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {summarizeRevenueBridge,contractReturnSql} from '../worker/domains/order-revenue-bridge.ts'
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

assert.equal(a.reviewOrders.length,2)
assert.equal(a.periodUnknownReturns[0].id,3)
const later=summarizeRevenueBridge([{id:1,total_amount:800}],original,[{id:1,orderId:1,date:'2026-12-06',refund:0,reduction:200}],[],'2026-12-01','2026-12-05')
assert.equal(later.cohortLaterReturnReduction,200)
assert.equal(later.periodReturnReduction,0)
const db=new DatabaseSync(':memory:')
db.exec(`CREATE TABLE orders(id INTEGER,order_status TEXT,sales_channel TEXT);
CREATE TABLE returns(id INTEGER,order_id INTEGER,return_date TEXT,amount INTEGER,status TEXT);
CREATE TABLE return_v2_unified_postings(id INTEGER,order_id INTEGER,return_id INTEGER,cash_refund INTEGER,initial_total INTEGER,final_total INTEGER,full_termination INTEGER,intent_fingerprint TEXT);
CREATE TABLE return_v2_unified_lines(posting_id INTEGER,contract_reduction INTEGER);
CREATE TABLE return_v2_unified_cancellations(posting_id INTEGER);
CREATE TABLE return_v2_legacy_baselines(posting_id INTEGER,order_id INTEGER,original_sale INTEGER,normalized_sale INTEGER,reduction INTEGER);
CREATE TABLE return_v2_legacy_baseline_returns(return_id INTEGER,posting_id INTEGER,order_id INTEGER,original_cash_refund INTEGER);
CREATE TABLE return_v2_legacy_baseline_items(return_item_id INTEGER,posting_id INTEGER,order_item_id INTEGER,quantity INTEGER,sold_unit_price INTEGER,reduction INTEGER);
CREATE TABLE return_items(id INTEGER,return_id INTEGER,order_item_id INTEGER,quantity INTEGER,contract_quantity_applied INTEGER);
CREATE TABLE order_items(id INTEGER,order_id INTEGER);
CREATE TABLE exchanges(refund_return_id INTEGER,status TEXT);
INSERT INTO orders VALUES(1,'active','retail');
INSERT INTO returns VALUES(1,1,'2026-11-08',1000,'completed'),(2,1,'2026-11-28',0,'completed');
INSERT INTO return_v2_unified_postings VALUES(20,1,2,0,0,0,1,'{"historicalBaselineOnly":1}');
INSERT INTO return_v2_legacy_baselines VALUES(20,1,1000,0,1000);
INSERT INTO return_v2_legacy_baseline_returns VALUES(1,20,1,1000);
INSERT INTO order_items VALUES(5,1);
INSERT INTO return_items VALUES(10,1,5,2,0);
INSERT INTO return_v2_legacy_baseline_items VALUES(10,20,5,2,500,1000);`)
const read=()=>db.prepare(contractReturnSql).all({'?1':'[1]','?2':'2026-11-01','?3':'2026-11-30','?4':'all'})
assert.equal(read().find(r=>r.id===1).reduction,1000)
assert.equal(read().find(r=>r.id===2).reduction,0)
assert.equal(read().reduce((n,r)=>n+(r.reduction??0),0),1000)
db.exec("UPDATE return_items SET quantity=1")
assert.equal(read().find(r=>r.id===1).reduction,null)
db.exec("UPDATE return_items SET quantity=2; INSERT INTO return_v2_unified_cancellations VALUES(20)")
assert.equal(read().find(r=>r.id===1).reduction,null)
db.exec("DELETE FROM return_v2_unified_cancellations; INSERT INTO return_v2_legacy_baseline_returns VALUES(3,20,1,100)")
assert.equal(read().find(r=>r.id===1).reduction,null)
console.log('HISTORICAL_RETURN_BASELINE_NO_DOUBLE_COUNT_PASS')

assert.equal(a.crossPeriodChanges,1)
assert.equal(later.crossPeriodChanges,1)
const samePeriod=summarizeRevenueBridge([{id:1,total_amount:800}],original,[{id:1,orderId:1,date:'2026-12-03',refund:200,reduction:200}],[],'2026-12-01','2026-12-05')
assert.equal(samePeriod.crossPeriodChanges,0)
assert.equal(samePeriod.matchedOrders,1)
const zeroNet=summarizeRevenueBridge([{id:1,total_amount:800}],original,[{id:1,orderId:1,date:'2026-12-03',refund:200,reduction:200},{id:2,orderId:1,date:'2026-12-08',refund:0,reduction:0}],[],'2026-12-01','2026-12-05')
assert.equal(zeroNet.crossPeriodChanges,0)
console.log('ORDER_COHORT_CROSS_PERIOD_EVIDENCE_PASS')

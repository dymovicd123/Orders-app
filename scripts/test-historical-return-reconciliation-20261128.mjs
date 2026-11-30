import assert from 'node:assert/strict'
import fs from 'node:fs'
import {listReturnHistory} from '../worker/domains/activity.ts'
import {DatabaseSync} from 'node:sqlite'
import {postUnifiedReturnV2Prototype} from '../worker/domains/return-v2-unified-posting-prototype.ts'
import {previewUnifiedReturnV2LineEvidence} from '../worker/domains/return-v2-unified-line-evidence.ts'
import {readVersionedReturnMoney} from '../worker/domains/return-v2-financial-projection.ts'
import {handleOrderReturnV2Route} from '../worker/routes/order-return-v2.ts'
import {cancelUnifiedReturnV2Prototype} from '../worker/domains/return-v2-unified-cancel-prototype.ts'

const sql=new DatabaseSync(':memory:')
const get=(q,...a)=>sql.prepare(q).get(...a)
const run=(q,...a)=>sql.prepare(q).run(...a)
const rows=(q,...a)=>sql.prepare(q).all(...a)
for(const m of fs.readdirSync('migrations').filter(x=>/^\d{4}.*\.sql$/.test(x)).sort())
  sql.exec(fs.readFileSync('migrations/'+m,'utf8'))
const stamp='2026-11-01T00:00:00.000Z',returnedAt='2026-11-02T00:00:00.000Z'
const stmt=(q,a=[])=>({
  bind(...args){return stmt(q,args)},
  async first(){return get(q,...a)??null},
  async all(){return{results:rows(q,...a)}},
  async run(){const r=run(q,...a);return{meta:{changes:r.changes,last_row_id:Number(r.lastInsertRowid)}}}
})
let batches=0
const db={prepare:q=>stmt(q),async batch(stmts){
  batches++
  sql.exec('SAVEPOINT historical_test')
  try{const out=[];for(const s of stmts)out.push(await s.run());sql.exec('RELEASE historical_test');return out}
  catch(e){sql.exec('ROLLBACK TO historical_test');sql.exec('RELEASE historical_test');throw e}
}}
assert.equal(get('SELECT SUM(v)=? AS ok FROM (SELECT 15000 AS v)','15000').ok,0)
assert.equal(get('SELECT SUM(v)=? AS ok FROM (SELECT 15000 AS v)',15000).ok,1)
run("INSERT INTO managers(id,name,is_active) VALUES(98001,'QA manager',1)")
run("INSERT INTO catalog_products(id,name,category,is_active) VALUES(98002,'QA HISTORICAL RETURN','adult',1)")
run("INSERT INTO catalog_variants(id,product_id,gender,color,material,length,size_label,category,is_active) VALUES(98003,98002,'МУЖ','ЧЕРНЫЙ','СТАНДАРТ','СТАНДАРТ','46','adult',1)")
run("INSERT INTO inventory_stock(id,inventory_source,product_id,variant_id,product_name_snapshot,quantity,reserved_quantity) VALUES(98004,'warehouse',98002,98003,'QA HISTORICAL RETURN',20,0)")
function fixture(id,{selected=false,received=true,qty=1,reserve=false,late=false,cash=5000,refund=cash,price=20000,returnQty=qty,legacy=false}={}){
 const item=id+1000,ret=id*10+200000
 run("INSERT INTO orders(id,external_id,order_date,manager_id,order_status,source_type,workshop_status,shipping_status,pricing_mode,total_amount,received_amount,return_amount,debt_amount,created_at,updated_at) VALUES(?,?,'2026-11-01',98001,'active','warehouse','ready',?,?,?,?,?,?,?,?)",
   id,'QA-OLD-'+id,selected?'sent':'not_sent',legacy?'legacy_manual_total':'itemized_v1',price*qty,cash,refund,Math.max(0,price*qty-cash),stamp,returnedAt)
 run("INSERT INTO order_items(id,order_id,product_id,variant_id,product_name_snapshot,quantity,unit_price,line_total,is_workshop,source_type,stock_writeoff_status,created_at,inventory_obligation_key,inventory_obligation_origin_at) VALUES(?,?,98002,98003,'QA HISTORICAL RETURN',?,?,?,0,'warehouse',?,?,?,?)",
   item,id,qty,price,qty*price,reserve?'reserved':'fulfilled',stamp,'qa-old:'+id,stamp)
 if(reserve){
   run("INSERT INTO inventory_reservations(order_id,order_item_id,inventory_source,product_id,variant_id,quantity,status,created_at,updated_at) VALUES(?,?,'warehouse',98002,98003,?,'active',?,?)",id,item,qty,stamp,stamp)
   run('UPDATE inventory_stock SET reserved_quantity=reserved_quantity+? WHERE id=98004',qty)
 }
 if(cash>0)run("INSERT INTO payments(order_id,payment_date,method,amount,payment_kind,created_at) VALUES(?,'2026-11-01','KASPI',?,'primary',?)",id,cash,late?'2026-11-03T00:00:00.000Z':stamp)
 run("INSERT INTO returns(id,order_id,return_date,amount,payment_method,status,comment,created_at) VALUES(?,?,'2026-11-02',?,'KASPI','completed','QA старый возврат',?)",ret,id,refund,returnedAt)
 if(selected)run("INSERT INTO return_items(return_id,order_item_id,product_name_snapshot,quantity,amount,inventory_source,restocked,physical_tracking,physical_received_at,contract_quantity_applied,created_at) VALUES(?,?,'QA HISTORICAL RETURN',?,0,?, ?,1,?,0,?)",
   ret,item,returnQty,received?'warehouse':null,received?1:0,received?returnedAt:null,returnedAt)
 return{item,ret}
}
const state=id=>({
  order:get('SELECT total_amount,received_amount,return_amount,debt_amount,updated_at FROM orders WHERE id=?',id),
  items:rows('SELECT id,quantity,line_total FROM order_items WHERE order_id=? ORDER BY id',id),
  reservations:rows('SELECT * FROM inventory_reservations WHERE order_id=? ORDER BY id',id),
  stock:rows('SELECT id,quantity,reserved_quantity FROM inventory_stock ORDER BY id'),
  payments:rows('SELECT * FROM payments WHERE order_id=? ORDER BY id',id),
  returns:rows('SELECT * FROM returns WHERE order_id=? ORDER BY id',id),
  receipts:rows('SELECT ri.* FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE r.order_id=? ORDER BY ri.id',id),
  money:rows('SELECT * FROM financial_events WHERE order_id=? ORDER BY id',id),
  movements:rows('SELECT * FROM inventory_movements ORDER BY id'),
  workshops:rows('SELECT * FROM workshop_tasks WHERE order_id=? ORDER BY id',id)
})
const payload=(id,extra={})=>({orderId:id,requestId:'qa-historical-return-'+id,expectedOrderVersion:returnedAt,items:[],refundAmount:0,historicalBaselineOnly:true,...extra})
const api=async(id,method='GET',body,role='admin')=>{
  const path='/api/orders/'+id+'/returns/v2'+(method==='GET'?'/preview':'')
  const res=await handleOrderReturnV2Route(db,new Request('https://local.invalid'+path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})}),path,true,role)
  return {status:res.status,body:await res.json()}
}

// A completed refund without selected goods is not an automatic full cancellation.
// The existing explicitly selected Return V2 action is the correct repair.
const unselected=fixture(98101,{reserve:true})
const old=state(98101)
assert.equal((await api(98101)).body.historicalReconciliation,null)
const preview=await previewUnifiedReturnV2LineEvidence(db,98101)
assert.equal(preview.lines[0].proposedAction,'cancel_unshipped_reservation')
const ordinary=payload(98101,{historicalBaselineOnly:false,items:[{orderItemId:unselected.item,quantity:1}]})
const cancellation=await postUnifiedReturnV2Prototype(db,ordinary)
assert.equal(cancellation.remainingSale,0)
assert.equal(cancellation.cashRefund,0)
const after=state(98101)
assert.equal(after.order.debt_amount,0)
assert.equal(after.order.received_amount,old.order.received_amount)
assert.equal(after.order.return_amount,old.order.return_amount)
assert.equal(after.stock[0].quantity,old.stock[0].quantity)
assert.equal(after.stock[0].reserved_quantity,old.stock[0].reserved_quantity-1)
assert.equal(after.reservations[0].status,'released')
assert.deepEqual(after.payments,old.payments)
assert.deepEqual(after.money,old.money)
assert.deepEqual(after.movements,old.movements)
assert.equal((await readVersionedReturnMoney(db,98101)).customerDebt,0)
assert.equal((await postUnifiedReturnV2Prototype(db,ordinary)).replayed,true)
console.log('HISTORICAL_CASH_ONLY_EXPLICIT_CANCELLATION_PASS')

// All old selected items received: no new selected item, no new cash and no stock.
fixture(98102,{selected:true,qty:2})
const fullBefore=state(98102)
const managerPreview=await api(98102,'GET',undefined,'manager')
assert.equal(managerPreview.body.historicalReconciliation,null)
const adminPreview=await api(98102)
assert.equal(adminPreview.status,200)
assert.equal(adminPreview.body.eligible,false)
assert.deepEqual(adminPreview.body.historicalReconciliation,{saleReduction:40000,quantity:2,alreadyRefunded:5000})
assert.equal((await api(98102,'POST',payload(98102),'manager')).status,403)
assert.equal((await api(98102,'POST',payload(98102,{refundAmount:1}))).status,400)
assert.deepEqual(state(98102),fullBefore)
const posted=await api(98102,'POST',payload(98102))
assert.equal(posted.status,201,JSON.stringify(posted.body))
assert.equal(posted.body.historicalReconciliation,true)
assert.equal(posted.body.remainingSale,0)
assert.equal(posted.body.cashRefund,0)
const fullAfter=state(98102)
assert.equal(fullAfter.order.total_amount,0)
assert.equal(fullAfter.order.debt_amount,0)
assert.equal(fullAfter.order.received_amount,fullBefore.order.received_amount)
assert.equal(fullAfter.order.return_amount,fullBefore.order.return_amount)
for(const key of ['stock','reservations','payments','receipts','money','movements','workshops'])
 assert.deepEqual(fullAfter[key],fullBefore[key],key+' must remain untouched')
assert.equal(fullAfter.returns.length,fullBefore.returns.length+1)
assert.equal(fullAfter.returns.at(-1).amount,0)
assert.equal(get('SELECT COUNT(*) AS n FROM return_v2_unified_lines WHERE posting_id=?',posted.body.postingId).n,0)
assert.equal(get('SELECT SUM(reduction) AS n FROM return_v2_legacy_baseline_items WHERE posting_id=?',posted.body.postingId).n,40000)
assert.equal((await readVersionedReturnMoney(db,98102)).customerDebt,0)
const repeated=await api(98102,'POST',payload(98102))
assert.equal(repeated.status,200)
assert.equal(repeated.body.replayed,true)
assert.deepEqual(state(98102),fullAfter)
assert.equal((await api(98102)).body.cancellation,null)
await assert.rejects(cancelUnifiedReturnV2Prototype(db,{
 postingId:posted.body.postingId,requestId:'qa-historical-undo-98102',reason:'QA',shippedGoodsUnreceivedConfirmed:false,
 reservationsRestoreConfirmed:false,refundRecoveredConfirmed:false
}))
assert.deepEqual(state(98102),fullAfter)
console.log('HISTORICAL_FULLY_RECEIVED_BASELINE_ONLY_PASS')

// Refuse all ambiguous cohorts without changes.
for(const [id,options] of [
 [98103,{selected:true,qty:2,returnQty:1}],
 [98104,{selected:true,received:false}],
 [98105,{selected:true,reserve:true}],
 [98106,{selected:true,late:true}],
 [98107,{selected:true,cash:5000,refund:1000}],
 [98108,{selected:false}]
]){
 fixture(id,options)
 const before=state(id),count=batches
 const p=await api(id)
 assert.equal(p.body.historicalReconciliation,null,JSON.stringify({id,body:p.body}))
 assert.equal((await api(id,'POST',payload(id))).status,409)
 assert.equal(batches,count)
 assert.deepEqual(state(id),before)
}
fixture(98109,{selected:true})
const stale=state(98109)
assert.equal((await api(98109,'POST',payload(98109,{expectedOrderVersion:stamp}))).status,409)
assert.deepEqual(state(98109),stale)
console.log('HISTORICAL_AMBIGUITY_ACCESS_STALE_REPLAY_PASS')
// Legacy manual total: the amount belongs to the whole purchase, not invented
// individual prices. Original 0-priced rows and both receipts remain intact.
const legacyFull=fixture(98110,{selected:true,qty:2,legacy:true,price:22500})
run('UPDATE order_items SET unit_price=0,line_total=0 WHERE order_id=?',98110)
const aggregateBefore=state(98110)
const aggregatePreview=await api(98110)
assert.deepEqual(aggregatePreview.body.historicalReconciliation,{saleReduction:45000,quantity:2,alreadyRefunded:5000,aggregatePricing:true})
assert.equal((await api(98110,'POST',payload(98110))).status,409)
assert.deepEqual(state(98110),aggregateBefore)
const aggregatePayload=payload(98110,{historicalAggregateOnly:true})
const aggregatePosted=await api(98110,'POST',aggregatePayload)
assert.equal(aggregatePosted.status,201,JSON.stringify(aggregatePosted.body))
const aggregateAfter=state(98110)
assert.equal(aggregateAfter.order.total_amount,0);assert.equal(aggregateAfter.order.debt_amount,0)
assert.equal(get('SELECT pricing_mode FROM orders WHERE id=98110').pricing_mode,'itemized_v1')
assert.equal(get('SELECT original_sale FROM return_v2_legacy_baselines WHERE order_id=98110').original_sale,45000)
assert.equal(get('SELECT COALESCE(SUM(reduction),0) AS n FROM return_v2_legacy_baseline_items WHERE order_item_id=?',legacyFull.item).n,0)
for(const key of ['stock','reservations','payments','receipts','money','movements','workshops'])assert.deepEqual(aggregateAfter[key],aggregateBefore[key])
assert.equal((await readVersionedReturnMoney(db,98110)).customerDebt,0)
assert.equal((await api(98110,'POST',aggregatePayload)).body.replayed,true)
assert.deepEqual(state(98110),aggregateAfter)
fixture(98111,{selected:true,qty:2,returnQty:1,legacy:true})
run('UPDATE order_items SET unit_price=0,line_total=0 WHERE order_id=98111')
assert.equal((await api(98111)).body.historicalReconciliation,null)
assert.equal((await api(98111,'POST',payload(98111,{historicalAggregateOnly:true}))).status,409)
console.log('HISTORICAL_LEGACY_AGGREGATE_NO_INVENTED_PRICES_PASS')

// Hide only proven historical reconciliation journals from ordinary history,
// before pagination and counts. Original returns and real zero-cash returns stay visible.
if(!get("SELECT 1 FROM pragma_table_info('orders') WHERE name='manager_snapshot_name'"))
 run('ALTER TABLE orders ADD COLUMN manager_snapshot_name TEXT')
const history=await listReturnHistory(db,new URL('https://test.invalid/api/returns?limit=100'))
const actualIds=rows("SELECT id FROM returns WHERE id NOT IN (?,?) ORDER BY id",posted.body.returnId,aggregatePosted.body.returnId).map(r=>r.id)
const historyRows=history.rows ?? history.returns
assert(Array.isArray(historyRows),JSON.stringify(Object.keys(history)))
assert.deepEqual(historyRows.map(r=>r.id).sort((a,b)=>a-b),actualIds)
assert.equal(history.totalCount,actualIds.length)
assert(historyRows.some(r=>r.id===cancellation.returnId&&r.amount===0))
assert.equal(get('SELECT COUNT(*) n FROM returns WHERE id IN (?,?)',posted.body.returnId,aggregatePosted.body.returnId).n,2)
console.log('HISTORICAL_RECONCILIATION_HIDDEN_FROM_RETURN_HISTORY_PASS')
sql.close()

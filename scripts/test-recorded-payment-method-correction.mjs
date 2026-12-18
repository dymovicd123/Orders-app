import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { stripTypeScriptTypes } from 'node:module'

const source=fs.readFileSync('worker/domains/recorded-payment-method-correction.ts','utf8')
const code=stripTypeScriptTypes(source.replace(/^import .*\n/gm,'').replace(/export /g,''))
const cleanText=v=>String(v??'').trim()
const upperText=v=>cleanText(v).toUpperCase()
const isWholesaleManager=u=>u?.role==='manager'&&u.employeeRole==='Менеджер оптовых заказов'
const assertActivePaymentMethod=async(db,v)=>{if(!['CASH','KASPI RED','KASPI GOLD'].includes(v))throw Error('inactive')}
const financialEventStatement=(db,e)=>db.prepare('INSERT INTO financial_events(event_key,order_id,source_id,event_date,event_type,related_type,amount_delta,payment_method,comment) VALUES(?,?,?,?,?,?,?,?,?)').bind(e.eventKey,e.orderId,e.sourceId,e.eventDate,e.eventType,e.relatedType,e.amountDelta,e.paymentMethod,e.comment)
const financialOperationTypeFromPaymentKind=k=>k==='primary'?'order_payment':k==='debt_close'?'debt_close':'order_extra'
const readReturnV2LegacyMutationGate=async(db,id)=>({v2History:db0.prepare('SELECT COUNT(*) AS n FROM return_v2_unified_postings WHERE order_id=?').get(id).n?'unified':'none'})
const exchangeSetPaymentIds=async(db,id)=>db0.prepare("SELECT ce.entity_id AS id FROM critical_operation_entities ce JOIN critical_operations co ON co.request_id=ce.request_id WHERE co.target_id=? ORDER BY ce.entity_key").all(id).map(x=>x.id)
const fn=new Function('cleanText','upperText','isWholesaleManager','assertActivePaymentMethod','financialEventStatement','financialOperationTypeFromPaymentKind','readReturnV2LegacyMutationGate','exchangeSetPaymentIds',code+'\nreturn correctRecordedPaymentMethod')(cleanText,upperText,isWholesaleManager,assertActivePaymentMethod,financialEventStatement,financialOperationTypeFromPaymentKind,readReturnV2LegacyMutationGate,exchangeSetPaymentIds)
const db0=new DatabaseSync(':memory:')
db0.exec(`
CREATE TABLE orders(id INTEGER PRIMARY KEY,manager_id INTEGER,sales_channel TEXT,order_status TEXT,archived_at TEXT,external_id TEXT,updated_at TEXT,created_at TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER);
CREATE TABLE payments(id INTEGER PRIMARY KEY,order_id INTEGER,amount INTEGER,method TEXT,payment_date TEXT,payment_kind TEXT,comment TEXT);
CREATE TABLE exchanges(id INTEGER PRIMARY KEY,order_id INTEGER,financial_action TEXT,financial_amount INTEGER,payment_method TEXT,payment_id INTEGER,status TEXT);
CREATE TABLE critical_operations(request_id TEXT,operation_type TEXT,target_type TEXT,target_id INTEGER,status TEXT,context_json TEXT);
CREATE TABLE critical_operation_entities(request_id TEXT,entity_type TEXT,entity_id INTEGER,entity_key TEXT);
CREATE TABLE cash_register_settings(id INTEGER,auto_tracking_enabled INTEGER,activated_at TEXT);
CREATE TABLE cash_register_entries(id INTEGER PRIMARY KEY,occurred_at TEXT,business_date TEXT,direction TEXT,amount INTEGER,entry_type TEXT,source_type TEXT,source_id TEXT,source_key TEXT UNIQUE,order_id INTEGER,external_order_id TEXT,payment_method TEXT,comment TEXT,created_by TEXT,created_at TEXT);
CREATE TABLE financial_events(event_key TEXT PRIMARY KEY,order_id INTEGER,source_id INTEGER,event_date TEXT,event_type TEXT,related_type TEXT,amount_delta INTEGER,payment_method TEXT,comment TEXT);
CREATE TABLE return_v2_unified_postings(order_id INTEGER);
CREATE TABLE returns(id INTEGER PRIMARY KEY,order_id INTEGER,amount INTEGER,payment_method TEXT);
INSERT INTO orders VALUES(1,5,'retail','active',NULL,'O1','2026-12-18T10:00:00.000Z','2026-12-01',100000,100000,0,20000),(2,6,'wholesale','active',NULL,'O2','2026-12-18T10:00:00.000Z','2026-12-01',100,100,0,0);
INSERT INTO payments VALUES(1,1,50000,'CASH','2026-12-01','primary',''),(2,1,30000,'KASPI GOLD','2026-12-02','debt_close',''),(3,1,10000,'KASPI GOLD','2026-12-03','extra',''),(4,1,10000,'CASH','2026-12-03','extra',''),(5,2,100,'CASH','2026-12-03','primary','');
INSERT INTO return_v2_unified_postings VALUES(1);
INSERT INTO returns VALUES(1,1,20000,'KASPI GOLD');
INSERT INTO exchanges VALUES(1,1,'extra_payment',20000,'KASPI GOLD + CASH',3,'completed');
INSERT INTO critical_operations VALUES('exchange-set-demo','exchange_set_create','exchange',1,'completed','{"orderId":1}');
INSERT INTO critical_operation_entities VALUES('exchange-set-demo','payment',3,'exchange:set:payment:0'),('exchange-set-demo','payment',4,'exchange:set:payment:1');
INSERT INTO cash_register_settings VALUES(1,1,'2026-11-01');
INSERT INTO cash_register_entries(direction,amount,source_type,source_id,source_key,order_id) VALUES('in',50000,'payment','1','payment:1',1),('in',10000,'payment','4','payment:4',1);
`)
const db={prepare(sql){return {run:()=>db0.prepare(sql).run(),bind(...args){return {first:async()=>db0.prepare(sql).get(...args)??null,all:async()=>({results:db0.prepare(sql).all(...args)}),run:()=>db0.prepare(sql).run(...args)}}}},async batch(statements){db0.exec('BEGIN');try{for(const s of statements)s.run();db0.exec('COMMIT')}catch(e){db0.exec('ROLLBACK');throw e}}}
const actor={role:'manager',managerId:5,id:5,displayName:'Manager',login:'manager'}
const wholesale={...actor,managerId:6,id:6,employeeRole:'Менеджер оптовых заказов'}
function payload(id,next,requestId='correction-test-'+id+'-'+next.replaceAll(' ','')){
 const p=db0.prepare('SELECT * FROM payments WHERE id=?').get(id)
 return {requestId,recordedPaymentMethodCorrection:{paymentId:id,method:next,reason:'Клиент изменил способ оплаты',expectedMethod:p.method,expectedAmount:p.amount,expectedPaymentDate:p.payment_date,expectedPaymentKind:p.payment_kind,expectedComment:p.comment}}
}
const balances=()=>db0.prepare('SELECT total_amount,received_amount,debt_amount,return_amount FROM orders WHERE id=1').get()
const before=balances()
const first=payload(1,'KASPI RED')
await assert.rejects(fn(db,1,first,{...actor,managerId:7}),/Нет доступа/)
await assert.rejects(fn(db,1,{...first,items:[]},actor),/отдельно/)
await assert.rejects(fn(db,1,{...first,recordedPaymentMethodCorrection:{...first.recordedPaymentMethodCorrection,reason:''}},actor),/причину/)
await fn(db,1,first,actor)
assert.equal(db0.prepare('SELECT method FROM payments WHERE id=1').get().method,'KASPI RED')
assert.equal(db0.prepare("SELECT SUM(amount_delta) AS v FROM financial_events").get().v,0)
assert.equal(db0.prepare("SELECT SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) AS v FROM cash_register_entries WHERE order_id=1 AND source_id='1'").get().v,0)
assert.equal((await fn(db,1,first,actor)).alreadySaved,true)
assert.equal(db0.prepare('SELECT COUNT(*) AS n FROM financial_events').get().n,2)
await assert.rejects(fn(db,1,{...first,requestId:'correction-stale-111'},actor),/изменилась/)
await fn(db,1,payload(1,'CASH','correction-back-111'),actor)
assert.equal(db0.prepare("SELECT SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) AS v FROM cash_register_entries WHERE order_id=1 AND source_id='1'").get().v,50000)
await fn(db,1,payload(2,'KASPI RED'),actor)
assert.equal(db0.prepare("SELECT payment_kind FROM payments WHERE id=2").get().payment_kind,'debt_close')
await fn(db,1,payload(3,'KASPI RED'),actor)
assert.equal(db0.prepare('SELECT payment_method FROM exchanges WHERE id=1').get().payment_method,'KASPI RED + CASH')
assert.equal(db0.prepare("SELECT related_type FROM financial_events WHERE source_id=3 LIMIT 1").get().related_type,'exchange_extra')
assert.deepEqual(balances(),before)
assert.equal(db0.prepare('SELECT amount FROM returns WHERE id=1').get().amount,20000)
await assert.rejects(fn(db,2,payload(5,'KASPI RED'),actor),/Нет доступа/)
await fn(db,2,payload(5,'KASPI RED'),wholesale)
db0.exec("INSERT INTO critical_operations VALUES('conflict-order','order_edit','order',1,'started','{}')")
await assert.rejects(fn(db,1,payload(4,'KASPI RED'),actor),/одновременно/)
assert.equal(db0.prepare('SELECT method FROM payments WHERE id=4').get().method,'CASH')
assert.equal(db0.prepare('SELECT SUM(amount_delta) AS v FROM financial_events').get().v,0)
db0.exec(fs.readFileSync('migrations/0164_recorded_payment_cash_reversal.sql','utf8'))
db0.exec("DELETE FROM critical_operations WHERE request_id='conflict-order'")
await fn(db,1,payload(4,'KASPI RED'),actor)
db0.exec("DELETE FROM payments WHERE id=4")
assert.equal(db0.prepare("SELECT COUNT(*) AS n FROM cash_register_entries WHERE source_key='payment-reversal:4'").get().n,0)
await fn(db,1,payload(2,'CASH'),actor)
db0.exec("DELETE FROM payments WHERE id=2")
assert.equal(db0.prepare("SELECT amount FROM cash_register_entries WHERE source_key='payment-reversal:2'").get().amount,30000)
db0.exec("DELETE FROM payments WHERE id=1")
assert.equal(db0.prepare("SELECT amount FROM cash_register_entries WHERE source_key='payment-reversal:1'").get().amount,50000)
console.log('PASS recorded payment method: own orders, wholesale, V2 return, split exchange, signed cash, amount-neutral, stale and idempotent')

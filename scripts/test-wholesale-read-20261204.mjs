import {canAccessWholesale} from '../shared/wholesaleAccess.ts'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {listWholesaleOrders,readWholesaleDetails,readSalesChannelSummary,handleWholesaleRead} from '../worker/domains/wholesale-read.ts'
const sql=new DatabaseSync(':memory:')
sql.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY,external_id TEXT,order_date TEXT,customer_id INTEGER,customer_name_override TEXT,city TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,shipping_status TEXT,sales_channel TEXT,order_status TEXT,wholesale_created_by_user_id INTEGER);
CREATE TABLE customers(id INTEGER PRIMARY KEY,display_name TEXT,phone_normalized TEXT);
CREATE TABLE order_items(id INTEGER PRIMARY KEY,order_id INTEGER,product_name_snapshot TEXT,quantity INTEGER,line_total INTEGER,wholesale_unit_cost_snapshot INTEGER);
CREATE TABLE payments(order_id INTEGER,payment_date TEXT,amount INTEGER);
CREATE TABLE returns(order_id INTEGER,return_date TEXT,amount INTEGER,status TEXT,id INTEGER PRIMARY KEY);
CREATE TABLE exchanges(order_id INTEGER,status TEXT,id INTEGER PRIMARY KEY,refund_return_id INTEGER);
CREATE TABLE return_v2_unified_postings(order_id INTEGER,return_id INTEGER);
CREATE TABLE return_v2_postings(order_id INTEGER);
CREATE TABLE critical_operations(target_type TEXT,target_id INTEGER,operation_type TEXT,status TEXT,step TEXT);
CREATE TABLE order_delivery_expense_versions(order_id INTEGER,revision INTEGER,min_date TEXT,max_date TEXT,entries_json TEXT);
INSERT INTO customers VALUES(1,'Клиент','77001234567');
INSERT INTO orders VALUES(1,'W1','2026-12-01',1,NULL,'Алматы',46000,8000,38000,'not_sent','wholesale','active',1),(2,'R1','2026-12-01',1,NULL,'Алматы',50000,50000,0,'sent','retail','active',NULL),(3,'W2','2026-12-02',1,NULL,'Алматы',1000,0,1000,'not_sent','wholesale','active',1),(4,'W3','2026-12-02',1,NULL,'Алматы',1000,1000,0,'sent','wholesale','deleted',1);
INSERT INTO order_items VALUES(1,1,'Товар',2,46000,15000),(2,2,'Розница',1,50000,NULL),(3,3,'Без цены',1,1000,NULL);
INSERT INTO payments VALUES(1,'2026-12-02',8000),(2,'2026-12-02',50000),(4,'2026-12-02',1000);
INSERT INTO returns(order_id,return_date,amount,status) VALUES(2,'2026-12-02',500,'completed'),(2,'2026-12-02',900,'cancelled');
INSERT INTO order_delivery_expense_versions VALUES(1,1,'2026-12-02','2026-12-02','[{"date":"2026-12-02","amount":100}]'),(1,2,'2026-12-02','2026-12-02','[{"date":"2026-12-02","amount":300}]');`)
sql.exec(readFileSync('migrations/0149_retained_sales_finance.sql','utf8'))
const db={prepare(query){return{bind(...args){return{async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}}}}}}}
const url=new URL('https://test.invalid/api/wholesale/orders?from=2026-12-01&to=2026-12-04')
const list=await listWholesaleOrders(db,url)
assert.deepEqual(list.orders.map(r=>r.id),[3,1])
assert.equal(list.orders[0].grossProfit,null)
assert.equal(list.orders[1].grossProfit,16000)
assert.equal(list.orders[1].marginPercent.toFixed(2),'34.78')
assert.equal((await readWholesaleDetails(db,1)).totals.cost,30000)
assert.equal(await readWholesaleDetails(db,2),null)
const summary=await readSalesChannelSummary(db,url)
assert.equal(summary.all.sales,97000)
assert.equal(summary.all.payments,58000)
assert.equal(summary.all.refunds,500)
assert.equal(summary.all.delivery,300)
assert.equal(summary.all.netCash,57200)
assert.equal(summary.rows.find(x=>x.sales_channel==='wholesale').netCash,7700)
sql.prepare('INSERT INTO retained_sales_finance VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('W1',1,'wholesale','2026-12-01',46000,38000,30000,'[]',JSON.stringify([{date:'2026-12-02',method:'НАЛИЧКА',payments:8000,refunds:0,delivery:300}]),'2026-12-02','2026-12-02','2026-12-04')
assert.deepEqual(await readSalesChannelSummary(db,url),summary,'Live and retained overlap must not double count')
sql.prepare('INSERT INTO retained_sales_finance VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('W-ARCHIVE',100,'wholesale','2026-12-01',20000,0,12000,'[]',JSON.stringify([{date:'2026-12-02',method:'НАЛИЧКА',payments:20000,refunds:500,delivery:400}]),'2026-12-02','2026-12-02','2026-12-04')
const archivedSummary=await readSalesChannelSummary(db,url)
assert.equal(archivedSummary.all.sales,117000)
assert.equal(archivedSummary.all.netCash,76300)
sql.exec("INSERT INTO returns(order_id,return_date,amount,status) VALUES(1,'2026-12-03',0,'completed')")
assert.equal((await readWholesaleDetails(db,1)).reconciled,false)
assert.equal((await listWholesaleOrders(db,url)).orders.find(x=>x.id===1).grossProfit,null)
sql.exec("UPDATE returns SET status='cancelled' WHERE order_id=1; INSERT INTO exchanges VALUES(1,'completed',101,NULL)")
assert.equal((await readWholesaleDetails(db,1)).reconciled,false)
sql.exec("INSERT INTO critical_operations VALUES('exchange',101,'exchange_set_create','completed','completed')")
assert.equal((await readWholesaleDetails(db,1)).totals.grossProfit,16000)
sql.exec("INSERT INTO critical_operations VALUES('exchange',101,'exchange_set_cancel','started','validated')")
assert.equal((await readWholesaleDetails(db,1)).reconciled,false)
assert.equal((await handleWholesaleRead(db,new Request(url),{role:'manager',employeeRole:'Таргетолог'})).status,403)
assert.equal((await handleWholesaleRead(db,new Request('https://test.invalid/api/wholesale/summary'),{role:'manager',employeeRole:'Менеджер'})).status,403)
assert.equal((await handleWholesaleRead(db,new Request(url,{method:'POST'}),{role:'admin'})).status,405)
for(const user of [{role:'admin'},{role:'manager',employeeRole:'Завсклад'}]){
 assert.equal(canAccessWholesale(user),true)
 assert.equal((await handleWholesaleRead(db,new Request(url),user,true)).status,200)
 assert.equal((await (await handleWholesaleRead(db,new Request('https://test.invalid/api/wholesale/capabilities'),user,true)).json()).createEnabled,true)
 assert.equal((await handleWholesaleRead(db,new Request('https://test.invalid/api/wholesale/orders/1'),user,false)).status,200)
}
for(const user of [null,{role:'manager',employeeRole:'Менеджер'},{role:'manager',employeeRole:'Таргетолог'},{role:'manager',employeeRole:'Упаковщик'},{role:'manager',employeeRole:'Логист'},{role:'manager',employeeRole:'Аналитик'}]){
 assert.equal(canAccessWholesale(user),false)
 assert.equal((await handleWholesaleRead(db,new Request(url),user,true)).status,403)
}
const supervisor={id:7,role:'manager',employeeRole:'Завсклад'}
assert.equal((await handleWholesaleRead(db,new Request('https://test.invalid/api/wholesale/summary'),supervisor,true)).status,403)
assert.equal((await handleWholesaleRead(db,new Request('https://test.invalid/api/wholesale/orders/1/items/1/cost',{method:'PUT',body:'{}'}),supervisor,false)).status,409)
sql.close()
console.log('WHOLESALE_READ_PASS')

import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {clientStatsCte} from '../worker/domains/clients.ts'
const db=new DatabaseSync(':memory:')
db.exec(`CREATE TABLE orders(id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER,order_status TEXT,city TEXT,manager_id INTEGER,manager_snapshot_name TEXT,sales_channel TEXT);
CREATE TABLE retained_order_summaries(original_order_id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER,city TEXT,manager_name TEXT,sales_channel TEXT);
CREATE TABLE managers(id INTEGER,name TEXT);
CREATE TABLE customers(id INTEGER,phone_normalized TEXT,display_name TEXT,city TEXT,is_active INTEGER);
INSERT INTO customers VALUES(1,'test','test','',1);
INSERT INTO orders VALUES(1,1,'2026-12-01',100,100,0,0,'active','',NULL,'','retail'),(2,1,'2026-12-01',200,100,100,0,'active','',NULL,'','wholesale');
INSERT INTO retained_order_summaries VALUES(3,1,'2026-10-01',300,300,0,0,'','','retail'),(4,1,'2026-10-01',400,200,200,0,'','','wholesale'),(1,1,'2026-12-01',100,100,0,0,'','','retail');`)
const all=db.prepare(clientStatsCte(false,false)+' SELECT order_count,total_amount,debt_amount FROM stats').get()
const retail=db.prepare(clientStatsCte(false,true)+' SELECT order_count,total_amount,debt_amount FROM stats').get()
assert.deepEqual({...all},{order_count:4,total_amount:1000,debt_amount:300})
assert.deepEqual({...retail},{order_count:2,total_amount:400,debt_amount:0})
console.log('CLIENT_ARCHIVE_CHANNEL_NO_LEAK_OR_DUPLICATE_PASS')

const {listOrdersFinanceSummary}=await import('../worker/domains/activity.ts')
const {listFinanceReports}=await import('../worker/domains/finance-reports.ts')
db.exec("CREATE TABLE payments(order_id INTEGER,payment_date TEXT,amount INTEGER);CREATE TABLE returns(order_id INTEGER,return_date TEXT,amount INTEGER,status TEXT);INSERT INTO payments VALUES(1,'2026-12-01',100),(2,'2026-12-01',100);INSERT INTO returns VALUES(2,'2026-12-01',10,'completed')")
const adapter={prepare(sql){const bind=(...params)=>({bind,first:async()=>db.prepare(sql).get(...params)});return bind()}}
for(const [channel,sales,debt,received,returned] of [['all',300,100,200,10],['retail',100,0,100,0],['wholesale',200,100,100,10]]){
 const q=new URL('https://example.invalid/?startDate=2026-12-01&endDate=2026-12-31&salesChannel='+channel)
 const a=(await listOrdersFinanceSummary(adapter,q)).overview
 assert.deepEqual([a.totalSales,a.currentDebt,a.grossReceived,a.totalReturned],[sales,debt,received,returned])
}
const stub={prepare(sql){const bind=()=>({bind,first:async()=>sql.includes('AS total_debt')?{order_count:1,total_debt:100}:null,all:async()=>({results:sql.includes('ORDER BY o.debt_amount DESC')?[{id:2,debt_amount:100}]:[]})});return bind()}}
const debtReport=await listFinanceReports(stub,new URL('https://example.invalid/?startDate=2026-12-01&endDate=2026-12-31&reportType=debts&salesChannel=wholesale'))
assert.equal(debtReport.overview.currentDebt,100)
assert.equal(debtReport.overview.currentDebtOrders,1)
assert.equal(debtReport.reports.currentDebtTop.length,1)
console.log('FINANCE_DEBT_REPORT_AND_CHANNEL_PASS')

const {clientDebtOutsideCardsSql}=await import('../worker/domains/clients.ts')
db.exec("INSERT INTO customers VALUES(2,'inactive','inactive','',0);INSERT INTO orders VALUES(5,NULL,'2026-12-01',320,0,320,0,'active','',NULL,'','retail'),(6,2,'2026-12-01',50,0,50,0,'active','',NULL,'','wholesale'),(7,NULL,'2026-12-01',900,0,900,0,'deleted','',NULL,'','retail')")
assert.deepEqual({...db.prepare(clientDebtOutsideCardsSql(false)).get()},{n:2,amount:370})
assert.deepEqual({...db.prepare(clientDebtOutsideCardsSql(true)).get()},{n:1,amount:320})

const {productDayDistinctOrdersSql}=await import('../worker/domains/finance-reports.ts')
const {prepareChannelFinanceRead}=await import('../worker/domains/finance-channel.ts')
db.exec("CREATE TABLE order_items(id INTEGER,order_id INTEGER,quantity INTEGER);INSERT INTO order_items VALUES(1,1,1),(2,1,2),(3,2,1),(4,2,1),(5,5,0),(6,7,4)")
for(const [scope,expected] of [['all',2],['retail',1],['wholesale',1]]){
 const result=await prepareChannelFinanceRead(adapter,scope,productDayDistinctOrdersSql).bind('2026-12-01','2026-12-31').first()
 assert.equal(result.order_count,expected)
}
const productStub={prepare(sql){const bind=()=>({bind,first:async()=>null,all:async()=>({results:sql.includes("COUNT(DISTINCT o.id) AS order_count")?[{date:'2026-12-01',order_count:1}]:sql.includes("GROUP BY o.order_date, product")?[{date:'2026-12-01',product:'A',quantity:2,order_count:1},{date:'2026-12-01',product:'B',quantity:1,order_count:1}]:[]})});return bind()}}
const productReport=await listFinanceReports(productStub,new URL('https://example.invalid/?startDate=2026-12-01&endDate=2026-12-31&reportType=products&salesChannel=all'))
assert.deepEqual(productReport.reports.productDays.map(r=>[r.orderCount,r.quantity]),[[1,3]])
console.log('PRODUCT_DAILY_DISTINCT_ORDERS_PASS')

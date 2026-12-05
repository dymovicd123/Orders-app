import assert from 'node:assert/strict'
import {summarizePerformance} from '../shared/business-performance.ts'
import {DatabaseSync} from 'node:sqlite'
import {performanceOrdersSql,performanceLinesSql,performanceDdsSql,performanceWorkshopSql,performanceTargetSql} from '../worker/domains/business-performance.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE orders(id INTEGER PRIMARY KEY,sales_channel TEXT,total_amount INTEGER,pricing_mode TEXT,order_status TEXT,shipping_status TEXT,order_date TEXT);
CREATE TABLE order_items(id INTEGER PRIMARY KEY,order_id INTEGER,product_name_snapshot TEXT,quantity INTEGER,line_total INTEGER,unit_price INTEGER,wholesale_unit_cost_snapshot INTEGER,variant_id INTEGER,product_id INTEGER);
CREATE TABLE returns(order_id INTEGER,status TEXT);CREATE TABLE exchanges(order_id INTEGER,status TEXT);CREATE TABLE return_v2_postings(order_id INTEGER);CREATE TABLE return_v2_unified_postings(order_id INTEGER);CREATE TABLE critical_operations(target_type TEXT,target_id INTEGER,status TEXT);
CREATE TABLE catalog_variants(id INTEGER,product_id INTEGER,stock_position_id INTEGER,category TEXT);CREATE TABLE catalog_products(id INTEGER,name TEXT);CREATE TABLE catalog_stock_positions(id INTEGER,product_id INTEGER);CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);
CREATE TABLE dds_entries(id INTEGER,kind TEXT,amount INTEGER,business_date TEXT,category TEXT,article TEXT,reverses_entry_id INTEGER);
CREATE TABLE workshop_settlement_events(event_type TEXT,amount_delta INTEGER,business_date TEXT,id INTEGER,related_event_id INTEGER);
CREATE TABLE target_daily_metrics(campaign_type TEXT,business_date TEXT,budget_kzt_minor INTEGER,budget_usd_minor INTEGER);
INSERT INTO catalog_products VALUES(1,'ШАПАН');INSERT INTO catalog_variants VALUES(1,1,1,'adult');INSERT INTO catalog_stock_positions VALUES(1,1);INSERT INTO catalog_execution_prices VALUES(1,'adult',600);
INSERT INTO orders VALUES(1,'wholesale',2000,'itemized_v1','active','sent','2026-12-01'),(2,'retail',1500,'itemized_v1','active','sent','2026-12-01'),(3,'retail',1000,'itemized_v1','active','sent','2026-12-01'),(4,'retail',1000,'itemized_v1','active','sent','2026-12-01'),(5,'retail',500,'legacy_manual_total','active','sent','2026-12-01'),(6,'retail',500,'itemized_v1','active','not_sent','2026-12-01'),(7,'wholesale',1000,'itemized_v1','active','sent','2026-12-01'),(8,'retail',1000,'itemized_v1','deleted','sent','2026-12-01');
INSERT INTO order_items VALUES(1,1,'ШАПАН',2,2000,1000,400,1,1),(2,2,'ШАПАН',1,1500,1500,NULL,1,1),(3,3,'ШАПАН',1,1000,1000,NULL,NULL,NULL),(4,4,'ШАПАН',1,1000,1000,NULL,1,1),(5,5,'ШАПАН',1,500,500,NULL,1,1),(6,6,'ШАПАН',1,500,500,NULL,1,1),(7,7,'ШАПАН',1,1000,1000,400,1,1),(8,8,'ШАПАН',1,1000,1000,NULL,1,1);
INSERT INTO returns VALUES(4,'completed');
INSERT INTO dds_entries VALUES(1,'expense',500,'2026-12-01','Транспорт','Такси',NULL),(2,'reversal_expense',500,'2026-12-02','','',1),(3,'funding',10000,'2026-12-01','','',NULL);
INSERT INTO workshop_settlement_events(event_type,amount_delta,business_date) VALUES('completion',300,'2026-12-01'),('payment',-200,'2026-12-01'),('payment_reversal',50,'2026-12-02'),('balance_adjustment',10000,'2026-12-01');
INSERT INTO target_daily_metrics VALUES('messages','2026-12-01',10000,300);
`)
const bind={'?1':'2026-12-01','?2':'2026-12-05','?3':'all'}
const orders=db.prepare(performanceOrdersSql).all(bind)
const lines=db.prepare(performanceLinesSql).all({'?1':JSON.stringify(orders.map(o=>o.id))})
const data=summarizePerformance(orders,lines,new Set([7]))
assert.equal(data.orderCount,6);assert.equal(data.historical.profit,1200);assert.equal(data.estimated.profit,900);assert.equal(data.unknownRevenue,1000);assert.equal(data.unallocatedRevenue,2500);assert.equal(data.orderRevenue,data.historical.revenue+data.estimated.revenue+data.unknownRevenue+data.unallocatedRevenue)
assert.equal(db.prepare(performanceOrdersSql).all({...bind,'?3':'wholesale'}).length,2)
const expenseBind={'?1':bind['?1'],'?2':bind['?2']}
assert.equal(db.prepare(performanceDdsSql).get(expenseBind).amount,0)
assert.equal(db.prepare(performanceWorkshopSql).get(expenseBind).paid,150)
assert.equal(db.prepare(performanceWorkshopSql).get(expenseBind).charged,300)
assert.equal(db.prepare(performanceTargetSql).get(expenseBind).kztMinor,10000)
assert.equal(db.prepare(performanceTargetSql).get(expenseBind).usdWithoutKztDays,0)
db.exec("INSERT INTO target_daily_metrics VALUES('messages','2026-12-02',NULL,1000)")
assert.equal(db.prepare(performanceTargetSql).get(expenseBind).usdWithoutKztDays,1)
console.log('BUSINESS_PERFORMANCE_RECONCILIATION_SEPARATE_COST_BASES_AND_EXPENSES_PASS')

const {buildBusinessPerformanceXlsx}=await import('../src/features/inventory/views/warehouseReportExcel.ts')
const {buildBusinessPerformanceDocx}=await import('../src/features/inventory/views/warehouseReportDocument.ts')
const {unzipSync}=await import('fflate')
const snapshot={ok:true,startDate:'2026-12-01',endDate:'2026-12-05',channel:'all',...data,retainedOrders:0,retainedRevenue:0,expenses:{dds:[{category:'Транспорт',article:'Такси',amount:100}],workshop:{charged:300,paid:150,unpriced:0},target:[{type:'messages',kztMinor:10000,usdMinor:300,days:1}]}}
const x=unzipSync(buildBusinessPerformanceXlsx(snapshot))
assert(new TextDecoder().decode(x['xl/workbook.xml']).includes('Прибыльность'))
assert(new TextDecoder().decode(x['xl/worksheets/sheet2.xml']).includes('Оценка по каталогу'))
const doc=await buildBusinessPerformanceDocx(snapshot)
assert(new TextDecoder().decode(unzipSync(new Uint8Array(await doc.arrayBuffer()))['word/document.xml']).includes('Прибыль = стоимость реализованных товаров'))
console.log('BUSINESS_PERFORMANCE_NATIVE_EXPORTS_PASS')

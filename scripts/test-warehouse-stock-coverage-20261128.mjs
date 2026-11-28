import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { stockCoverageSql, stockCoverageGapsSql, coverageMetrics, coverageWindow } from '../worker/domains/warehouse-stock-coverage.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE inventory_stock (variant_id INTEGER, inventory_source TEXT, quantity INTEGER, reserved_quantity INTEGER);
CREATE TABLE inventory_reservations (variant_id INTEGER, inventory_source TEXT, quantity INTEGER, status TEXT);
CREATE TABLE catalog_products (id INTEGER, name TEXT, is_active INTEGER);
CREATE TABLE catalog_variants (id INTEGER, product_id INTEGER, gender TEXT, color TEXT, material TEXT, length TEXT, size_label TEXT, is_active INTEGER, category TEXT DEFAULT 'adult');
CREATE TABLE order_dispatches (id INTEGER, dispatch_date TEXT, status TEXT);
CREATE TABLE order_dispatch_items (dispatch_id INTEGER, order_item_id INTEGER, variant_id INTEGER, source_type TEXT, quantity INTEGER, cancelled_quantity INTEGER);
CREATE TABLE orders (id INTEGER, order_status TEXT, shipping_status TEXT, shipping_date TEXT);
CREATE TABLE order_items (id INTEGER,order_id INTEGER,is_workshop INTEGER,source_type TEXT,quantity INTEGER,stock_writeoff_status TEXT);
INSERT INTO catalog_products VALUES(1,'Model',1);
INSERT INTO catalog_variants (id,product_id,gender,color,material,length,size_label,is_active) VALUES(1,1,'ЖЕН','Red','Cotton','Standard','44',1),(2,1,'ЖЕН','Red','Cotton','Standard','46',1),(3,1,'ЖЕН','Blue','Cotton','Standard','44',1),(4,1,'ЖЕН','Blue','Cotton','Standard','46',1),(5,1,'ЖЕН','Green','Cotton','Standard','44',1),(6,1,'ЖЕН','Green','Cotton','Standard','46',0),(7,1,'ЖЕН','Black','Cotton','Standard','44',1),(8,1,'ЖЕН','Black','Cotton','Standard','46',1);
INSERT INTO inventory_stock VALUES(1,'warehouse',5,3),(1,'boutique',50,0),(2,'warehouse',6,1),(3,'warehouse',7,0),(5,'warehouse',0,0),(6,'warehouse',8,0),(7,'warehouse',0,0),(NULL,'warehouse',1,0);
INSERT INTO inventory_reservations VALUES(1,'warehouse',3,'active'),(2,'warehouse',2,'active'),(1,'warehouse',12,'fulfilled');
INSERT INTO order_dispatches VALUES(1,'2026-11-02','sent'),(2,'2026-11-20','partially_cancelled'),(3,'2026-11-25','cancelled'),(4,'2026-11-28','sent'),(5,'2026-10-01','sent'),(6,'2026-11-21','sent');
INSERT INTO order_dispatch_items VALUES(1,1,1,'warehouse',7,0),(6,13,1,'warehouse',1,0),(2,2,1,'warehouse',4,2),(3,3,1,'warehouse',5,5),(4,4,1,'warehouse',10,0),(5,5,1,'warehouse',10,0),(1,6,1,'boutique',15,0),(1,7,1,'workshop',99,0),(1,8,2,'warehouse',3,0),(1,9,4,'warehouse',4,0),(1,10,5,'warehouse',2,0),(1,11,6,'warehouse',1,0),(1,12,NULL,'warehouse',1,0);
INSERT INTO orders VALUES(1,'active','sent','2026-11-01'),(2,'active','not_sent','2026-11-01');
INSERT INTO order_items VALUES(100,1,0,'warehouse',2,'written_off'),(101,2,0,'warehouse',3,'reserved'),(1,1,0,'warehouse',8,'written_off');
`)
const binds={'?1':'warehouse','?2':'2026-10-29','?3':'2026-11-27'}
const rows=db.prepare(stockCoverageSql).all(binds)
const get=id=>coverageMetrics(rows.find(r=>r.variantId===id),30,true)
assert.equal(get(1).category,'adult');assert.equal(get(1).issued,10);assert.equal(get(1).issueDays,3);assert.equal(get(1).forecastState,'estimated');assert.equal(get(1).free,2);assert.equal(get(1).rate,10/30);assert.equal(get(1).daysLeft,6);assert.equal(get(1).risk,'low')
assert.equal(get(2).risk,'check');assert.equal(get(2).daysLeft,null)
assert.equal(get(3).risk,'no-evidence');assert.equal(get(3).daysLeft,null)
assert.equal(get(4).physical,null);assert.equal(get(4).risk,'check')
assert.equal(get(5).physical,0);assert.equal(get(5).risk,'empty');assert.equal(get(5).daysLeft,0);assert.equal(get(5).forecastState,'empty')
assert.equal(get(6).risk,'archived')
assert.equal(get(7).risk,'no-stock');assert.equal(get(7).free,0);assert.equal(get(7).daysLeft,null)
assert.equal(get(8).risk,'not-stocked');assert.equal(get(8).physical,null);assert.equal(get(8).free,null)
assert.equal(coverageMetrics(rows[0],30,false).daysLeft,null)
const sample={...rows.find(r=>r.variantId===1),physical:1,reserved:0,activeReserved:0,issued:1,issueDays:1};
for(const days of [30,60,90]){
 const r=coverageMetrics(sample,days,true)
 assert.equal(r.daysLeft,null);assert.equal(r.rate,1/days);assert.equal(r.forecastState,'insufficient');assert.equal(r.risk,'low')
}
assert.equal(coverageMetrics({...sample,physical:10},90,true).risk,'insufficient')
assert.equal(coverageMetrics({...sample,physical:10,issued:30,issueDays:1},90,true).daysLeft,null)
assert.equal(coverageMetrics({...sample,physical:10,issued:4,issueDays:4},30,true).daysLeft,null)
assert.equal(coverageMetrics({...sample,physical:10,issued:5,issueDays:3},30,true).daysLeft,60)
assert.equal(coverageMetrics({...sample,physical:0,reserved:1,activeReserved:1},30,true).risk,'check')
assert.equal(coverageMetrics({...sample,active:0,issued:10,issueDays:5},30,true).daysLeft,null)
assert.equal(coverageMetrics({...sample,physical:0,issued:0,issueDays:0},30,true).daysLeft,null)
const boutique=db.prepare(stockCoverageSql).all({...binds,'?1':'boutique'})
assert.equal(boutique.length,7);assert.equal(boutique.find(r=>r.variantId===1).issued,15);assert.equal(boutique.find(r=>r.variantId===1).physical,50)
assert.equal(coverageMetrics(boutique.find(r=>r.variantId===7),30,true).risk,'not-stocked')
const gaps=db.prepare(stockCoverageGapsSql).get(binds)
assert.equal(gaps.unjournaledLines,1);assert.equal(gaps.unidentifiedDispatches,1);assert.equal(gaps.unidentifiedStock,1)
assert.deepEqual(coverageWindow(new Date('2026-11-27T20:01:00Z'),30),{start:'2026-10-29',end:'2026-11-27'})
assert(!/\b(?:INSERT|UPDATE|DELETE)\s+/i.test(stockCoverageSql+stockCoverageGapsSql))
const demand=readFileSync('worker/domains/warehouse-demand.ts','utf8')
assert(demand.includes("url.searchParams.get('mode') === 'coverage'"))
const ui=readFileSync('src/features/inventory/views/InventoryDemandStatistics.tsx','utf8')
assert(ui.includes("statisticsView==='coverage'")&&ui.includes('<InventoryStockCoverage active={active}/>'))
console.log('STOCK_COVERAGE_EXACT_SKU_SOURCE_CANCELLED_DISPATCH_RESERVES_AND_UNKNOWN_HISTORY_PASS')

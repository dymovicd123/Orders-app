import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {stockAgingSql,stockAgingQualitySql,agingMetrics} from '../worker/domains/warehouse-stock-aging.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE inventory_stock(variant_id INTEGER, inventory_source TEXT, quantity INTEGER);
CREATE TABLE inventory_movements(id INTEGER, variant_id INTEGER, inventory_source TEXT, quantity_after INTEGER, quantity_delta INTEGER,created_at TEXT);
CREATE TABLE catalog_variants(id INTEGER, stock_position_id INTEGER,category TEXT);
CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);
CREATE TABLE order_dispatches(id INTEGER,dispatch_date TEXT,status TEXT);
CREATE TABLE order_dispatch_items(dispatch_id INTEGER,variant_id INTEGER,source_type TEXT,quantity INTEGER,cancelled_quantity INTEGER);
CREATE TABLE orders(id INTEGER,order_status TEXT,shipping_status TEXT,shipping_date TEXT);
CREATE TABLE order_items(id INTEGER,order_id INTEGER,variant_id INTEGER,is_workshop INTEGER,source_type TEXT,quantity INTEGER,stock_writeoff_status TEXT);
INSERT INTO inventory_stock VALUES(1,'warehouse',5),(2,'warehouse',2),(3,'warehouse',4),(4,'warehouse',7),(5,'warehouse',3),(6,'warehouse',5),(7,'warehouse',5),(1,'boutique',9),(8,'warehouse',4);
INSERT INTO catalog_variants VALUES(1,1,'adult'),(2,2,'adult'),(3,3,'adult'),(4,4,'adult'),(5,5,'adult'),(6,6,'adult'),(7,7,'adult'),(8,8,'adult');
INSERT INTO catalog_execution_prices VALUES(1,'adult',1000),(1,'child',999),(2,'adult',100),(5,'adult',200),(8,'adult',300);
INSERT INTO inventory_movements VALUES(1,1,'warehouse',5,5,'2026-08-01T10:00:00Z'),(2,2,'warehouse',2,2,'2026-11-01T10:00:00Z'),(3,4,'warehouse',6,6,'2026-08-01T10:00:00Z'),(4,5,'warehouse',3,3,'2026-08-01T10:00:00Z'),(5,6,'warehouse',5,5,'2026-08-01T10:00:00Z'),(6,7,'warehouse',5,5,'2026-10-05T19:30:00Z'),(7,1,'boutique',9,9,'2026-11-01T10:00:00Z'),(8,8,'warehouse',4,4,'2026-08-01T10:00:00Z');
INSERT INTO order_dispatches VALUES(1,'2026-12-05','sent'),(2,'2026-12-05','cancelled');
INSERT INTO order_dispatch_items VALUES(1,5,'warehouse',1,0),(2,8,'warehouse',2,2);
INSERT INTO orders VALUES(1,'active','sent','2026-11-15');
INSERT INTO order_items VALUES(1,1,6,0,'warehouse',1,'written_off');
`)
const start='2026-10-06',binds={'?1':'warehouse','?2':start}
const h=db.prepare(stockAgingSql).all({...binds,'?3':1}),q=db.prepare(stockAgingQualitySql).get(binds)
const get=(id,physical,free=physical,quality=q)=>agingMetrics({physical,free,active:1},h.find(r=>r.variantId===id),start,quality)
assert.equal(get(1,5,3).agingState,'idle');assert.equal(get(1,5,3).idleQuantity,3);assert.equal(get(1,5,3).idleCost,3000)
assert.equal(get(2,2).agingState,'recent')
assert.equal(get(3,4).agingState,'unknown')
assert.equal(get(4,7).agingState,'unknown')
assert.equal(get(5,3).agingState,'recent')
assert.equal(get(6,5).agingState,'recent')
assert.equal(get(7,5).agingState,'recent')
assert.equal(get(8,4).agingState,'idle')
assert.equal(get(1,5,0).agingState,'not-applicable')
assert.equal(get(1,5,3,{...q,unlinkedDispatch:1}).agingState,'unknown')
assert.equal(db.prepare(stockAgingSql).all({...binds,'?1':'boutique','?3':1})[0].lastMovement.slice(0,10),'2026-11-01')
assert.equal(db.prepare(stockAgingSql).all({...binds,'?3':0}).find(r=>r.variantId===1).currentUnitCost,null)
assert(!/\b(?:INSERT|UPDATE|DELETE)\s+/i.test(stockAgingSql+stockAgingQualitySql))
console.log('STOCK_AGING_ANCHOR_COST_RECENT_DISPATCH_LEGACY_LOCAL_DATE_SOURCE_PASS')

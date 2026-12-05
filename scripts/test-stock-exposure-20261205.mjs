import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {stockExposureSql,verifiedAvailableDays} from '../worker/domains/warehouse-stock-exposure.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE inventory_stock(variant_id INTEGER,inventory_source TEXT,quantity INTEGER);
CREATE TABLE inventory_movements(id INTEGER PRIMARY KEY,variant_id INTEGER,inventory_source TEXT,quantity_delta INTEGER,quantity_after INTEGER,movement_type TEXT,created_at TEXT);
CREATE TABLE inventory_operation_evidence(variant_id INTEGER,inventory_source TEXT,occurred_at TEXT);
CREATE TABLE order_dispatches(id INTEGER,dispatch_date TEXT,status TEXT);
CREATE TABLE order_dispatch_items(dispatch_id INTEGER,variant_id INTEGER,source_type TEXT,movement_id INTEGER,quantity INTEGER,cancelled_quantity INTEGER);
INSERT INTO inventory_stock VALUES(1,'warehouse',3),(2,'warehouse',3),(3,'warehouse',4),(1,'boutique',9);
INSERT INTO inventory_movements VALUES
 (1,1,'warehouse',4,4,'arrival','2026-10-31T08:00:00Z'),
 (2,1,'warehouse',-4,0,'sale','2026-11-03T08:00:00Z'),
 (3,1,'warehouse',5,5,'arrival','2026-11-21T08:00:00Z'),
 (4,1,'warehouse',-2,3,'sale','2026-11-22T08:00:00Z'),
 (5,2,'warehouse',5,5,'arrival','2026-10-31T08:00:00Z'),
 (6,2,'warehouse',-1,3,'sale','2026-11-02T08:00:00Z'),
 (7,1,'boutique',9,9,'arrival','2026-10-31T08:00:00Z');
INSERT INTO order_dispatches VALUES(1,'2026-11-03','sent'),(2,'2026-11-22','sent');
INSERT INTO order_dispatch_items VALUES(1,1,'warehouse',2,4,0),(2,1,'warehouse',4,2,0);
`)
const run=source=>db.prepare(stockExposureSql).all(source,'2026-11-01','2026-11-30')
const one=()=>run('warehouse').find(x=>x.variantId===1)
assert.equal(one().availableDays,13)
assert.equal(one().errors,0)
assert.equal(verifiedAvailableDays({physical:3,issued:6,regularRetailDays:2},one(),30),13)
assert.equal(verifiedAvailableDays({physical:3,issued:5,regularRetailDays:2},one(),30),null)
assert(run('warehouse').find(x=>x.variantId===2).errors>0)
assert(run('warehouse').find(x=>x.variantId===3).errors>0)
assert.equal(run('boutique')[0].availableDays,30)
db.exec("INSERT INTO inventory_operation_evidence VALUES(1,'warehouse','2026-11-15')")
assert(one().errors>0)
db.exec("DELETE FROM inventory_operation_evidence; UPDATE order_dispatch_items SET movement_id=999 WHERE dispatch_id=1")
assert(one().errors>0)
console.log('STOCK_EXPOSURE_SOURCE_CHAIN_AND_DISPATCH_EVIDENCE_PASS')

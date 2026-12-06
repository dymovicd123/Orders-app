import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {capitalHistorySql,capitalHistoryQualitySql,capitalHistoryScopeSql,scopeCapitalQuality,classifyCapitalHistory,capitalTurnoverRow} from '../worker/domains/warehouse-capital-history.ts'
import {capitalAnalysis,capitalTurnover} from '../shared/warehouse-capital-analysis.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE inventory_stock(variant_id INTEGER,inventory_source TEXT,quantity INTEGER,reserved_quantity INTEGER);
CREATE TABLE inventory_movements(id INTEGER,variant_id INTEGER,inventory_source TEXT,quantity_delta INTEGER,quantity_after INTEGER,movement_type TEXT,reference_type TEXT,reference_id TEXT,created_at TEXT);
CREATE TABLE order_dispatches(id INTEGER,dispatch_date TEXT,status TEXT);
CREATE TABLE order_dispatch_items(dispatch_id INTEGER,variant_id INTEGER,source_type TEXT,quantity INTEGER,cancelled_quantity INTEGER);
CREATE TABLE orders(id INTEGER,order_status TEXT,shipping_status TEXT,shipping_date TEXT);
CREATE TABLE order_items(id INTEGER,order_id INTEGER,variant_id INTEGER,is_workshop INTEGER,source_type TEXT,quantity INTEGER,stock_writeoff_status TEXT);
INSERT INTO inventory_stock VALUES(1,'warehouse',7,1),(1,'boutique',3,1),(2,'warehouse',10,0),(3,'warehouse',2,0),(4,'warehouse',4,0),(5,'warehouse',10,0),(6,'warehouse',5,0),(7,'warehouse',2,0),(8,'warehouse',1,0);
INSERT INTO inventory_movements VALUES
 (1,1,'warehouse',10,10,'arrival','arrival','a','2026-08-01T08:00:00Z'),
 (2,1,'warehouse',-3,7,'writeoff','transfer_out','t1','2026-11-01T08:00:00Z'),
 (3,1,'boutique',3,3,'arrival','transfer_in','t1','2026-11-01T08:00:00Z'),
 (4,2,'warehouse',11,11,'arrival','arrival','b','2026-08-01T08:00:00Z'),
 (5,2,'warehouse',-1,10,'sale','order_dispatch','s','2026-11-02T08:00:00Z'),
 (6,3,'warehouse',2,2,'arrival','arrival','c','2026-11-01T08:00:00Z'),
 (7,5,'warehouse',5,5,'arrival','arrival','e','2026-08-01T08:00:00Z'),
 (8,5,'warehouse',5,10,'arrival','arrival','f','2026-11-01T08:00:00Z'),
 (9,6,'warehouse',10,10,'arrival','arrival','g','2026-08-01T08:00:00Z'),
 (10,6,'warehouse',-2,5,'writeoff','revision','bad','2026-11-01T08:00:00Z'),
 (11,7,'warehouse',3,3,'arrival','arrival','h','2026-08-01T08:00:00Z'),
 (12,7,'warehouse',-1,2,'sale','order_dispatch','wholesale','2026-11-01T08:00:00Z'),
 (13,8,'warehouse',1,1,'arrival','arrival','i','2026-08-01T08:00:00Z');
INSERT INTO order_dispatches VALUES(1,'2026-11-02','sent'),(2,'2026-11-01','sent'),(3,'2026-11-03','cancelled');
INSERT INTO order_dispatch_items VALUES(1,2,'warehouse',1,0),(2,7,'warehouse',1,0),(3,8,'warehouse',1,1);
INSERT INTO orders VALUES(1,'active','sent','2026-11-02');
INSERT INTO order_items VALUES(1,1,2,0,'warehouse',1,'written_off');
`)
db.exec(`ALTER TABLE inventory_movements ADD COLUMN product_id INTEGER; ALTER TABLE inventory_movements ADD COLUMN product_name_snapshot TEXT; ALTER TABLE order_items ADD COLUMN product_id INTEGER; ALTER TABLE order_items ADD COLUMN product_name_snapshot TEXT; ALTER TABLE order_dispatch_items ADD COLUMN order_item_id INTEGER; ALTER TABLE order_dispatches ADD COLUMN order_id INTEGER; CREATE TABLE catalog_products(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE catalog_variants(id INTEGER PRIMARY KEY,product_id INTEGER); INSERT INTO catalog_products VALUES(11,'A'),(22,'B'); INSERT INTO catalog_variants VALUES(1,11),(2,11),(3,22),(4,22),(5,22),(6,22),(7,22),(8,22);`)
db.exec(`ALTER TABLE catalog_variants ADD COLUMN category TEXT DEFAULT 'adult'; ALTER TABLE order_dispatch_items ADD COLUMN movement_id INTEGER; UPDATE order_dispatch_items SET movement_id=5,order_item_id=1 WHERE dispatch_id=1; UPDATE order_dispatches SET order_id=1 WHERE id=1; UPDATE order_dispatch_items SET movement_id=12 WHERE dispatch_id=2;`)
db.exec("ALTER TABLE orders ADD COLUMN external_id TEXT")
db.exec(`CREATE TABLE exchanges(id INTEGER,order_id INTEGER,status TEXT,new_order_item_id INTEGER); CREATE TABLE exchange_items(exchange_id INTEGER,role TEXT,order_item_id INTEGER,quantity INTEGER,inventory_source TEXT); ALTER TABLE order_items ADD COLUMN created_at TEXT; ALTER TABLE order_items ADD COLUMN stock_quantity_before INTEGER; ALTER TABLE order_items ADD COLUMN stock_quantity_after INTEGER;`)
const start='2026-09-06',end='2026-12-04',bind={'?1':start}
const history=db.prepare(capitalHistorySql).all({...bind,'?2':end}),quality=db.prepare(capitalHistoryQualitySql).get(bind)
const get=(id,physical,free=physical,q=quality)=>classifyCapitalHistory(history.find(r=>r.variantId===id),physical,free,q)
assert.equal(get(1,10,8).state,'idle','transfer preserves business history')
assert.equal(get(2,10).state,'slow')
assert.equal(get(3,2).state,'new')
assert.equal(get(4,4).state,'unknown')
assert.equal(get(5,10).state,'replenished')
assert.equal(get(6,5).state,'unknown')
assert.equal(get(7,2).state,'other','wholesale sale must count')
assert.equal(get(8,1).state,'idle','cancelled dispatch excluded')
assert.equal(get(1,10,8,{...quality,unlinkedOrders:1}).state,'unknown')
const rows=[{product:'A',quantity:7,free:6,reserved:1,costPrice:100,wholesalePrice:150,history:get(1,10,8)},{product:'A',quantity:3,free:2,reserved:1,costPrice:100,wholesalePrice:150,history:get(1,10,8)},{product:'B',quantity:4,free:4,reserved:0,costPrice:null,history:get(4,4)}]
const a=capitalAnalysis(rows)
assert.equal(a.knownCapital,1000);assert.equal(a.idle.cost,800);assert.equal(a.reservedCost,200);assert.equal(a.wholesaleValue,1500);assert.equal(a.groups.unknown.quantity,4)
assert.equal(a.reservedCost+a.idle.cost+a.attentionCost+a.unknownCost+a.otherCost,a.knownCapital)
console.log('CAPITAL_HISTORY_TRANSFER_CHAIN_NEW_STOCK_CHANNELS_AND_MONEY_PASS')

assert.equal(get(1,10,8).averageQuantity,10)
assert.equal(get(1,10,8).availableDays,90)
assert.equal(get(3,2).availableDays,34)
assert.equal(get(3,2).averageQuantity,68/90)
assert.equal(get(4,4).averageQuantity,null)
db.exec("ALTER TABLE order_items ADD COLUMN material_snapshot TEXT")
db.exec("INSERT INTO inventory_movements VALUES(90,NULL,'warehouse',1,1,'arrival','arrival','unlinked','2026-11-15T10:00:00Z',11,'A')")
const scoped=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
assert.equal(scoped.unscoped,0);assert.deepEqual(scoped.affectedProductIds,[11])
assert.equal(get(1,10,8,scoped).state,'unknown')
assert.equal(get(8,1,1,scoped).state,'idle')
db.exec("UPDATE inventory_movements SET product_name_snapshot='Conflict' WHERE id=90")
const ambiguous=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
assert.equal(ambiguous.unscoped,1);assert.equal(get(8,1,1,ambiguous).state,'unknown')
assert.equal(scopeCapitalQuality({unlinkedMovements:1,unlinkedDispatch:0,unlinkedOrders:0},[]).unscoped,1)
db.exec("INSERT INTO inventory_movements VALUES(91,8,'warehouse',1,2,'arrival','arrival','today','2026-12-05T08:00:00Z',22,'B'); UPDATE inventory_stock SET quantity=2 WHERE variant_id=8")
const today=db.prepare(capitalHistorySql).all({...bind,'?2':end}).find(r=>r.variantId===8)
assert.equal(today.averageQuantity,1,'today excluded from completed-day mean')
assert.equal(today.currentQuantity,2,'today reconciles live stock')
console.log('CAPITAL_HISTORY_SCOPED_UNKNOWN_AND_DAILY_EXPOSURE_PASS')

db.exec(`
DELETE FROM inventory_movements WHERE id=90;
INSERT INTO catalog_variants VALUES(9,11,'adult'),(10,22,'adult');
INSERT INTO inventory_movements VALUES(92,9,'warehouse',10,10,'arrival','arrival','soldout','2026-08-01T08:00:00Z',11,'A'),(93,9,'warehouse',-10,0,'sale','order_dispatch','soldout','2026-11-01T08:00:00Z',11,'A');
INSERT INTO order_dispatches VALUES(9,'2026-11-01','sent',9);
INSERT INTO order_dispatch_items VALUES(9,9,'warehouse',10,0,9,93);
INSERT INTO orders VALUES(9,'active','sent','2026-11-01',NULL);
INSERT INTO order_items(id,order_id,variant_id,is_workshop,source_type,quantity,stock_writeoff_status,product_id,product_name_snapshot,material_snapshot) VALUES(9,9,9,0,'warehouse',10,'written_off',11,'A',NULL);
`)
const turnoverHistory=db.prepare(capitalHistorySql).all({...bind,'?2':end})
const clean=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
const depleted=capitalTurnoverRow(turnoverHistory.find(r=>r.variantId===9),clean)
assert.equal(depleted.currentQuantity,0);assert.equal(depleted.issued,10);assert.equal(depleted.averageQuantity,560/90)
const both=capitalTurnover(turnoverHistory.map(r=>capitalTurnoverRow(r,clean)),'all')
assert.equal(both.depleted,1);assert(both.unknown>0)
db.exec("UPDATE order_dispatch_items SET movement_id=NULL WHERE dispatch_id=9")
assert.equal(capitalTurnoverRow(db.prepare(capitalHistorySql).all({...bind,'?2':end}).find(r=>r.variantId===9),clean).issued,null)
console.log('CAPITAL_TURNOVER_DEPLETED_STOCK_AND_RECONCILIATION_PASS')
db.exec("INSERT INTO inventory_movements VALUES(94,NULL,'warehouse',1,1,'arrival','arrival','unique','2026-11-15T10:00:00Z',NULL,'A')")
const unique=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
assert.equal(unique.unscoped,0);assert.deepEqual(unique.affectedProductIds,[11])
db.exec("INSERT INTO catalog_products VALUES(33,'A')")
const duplicate=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
assert.equal(duplicate.unscoped,1)
console.log('CAPITAL_SCOPE_EXACT_UNIQUE_NAME_NO_AMBIGUOUS_MATCH_PASS')
db.exec("DELETE FROM inventory_movements WHERE id=94; INSERT INTO orders VALUES(94,'active','sent','2026-11-15',NULL); INSERT INTO order_items(id,order_id,variant_id,is_workshop,source_type,quantity,stock_writeoff_status,product_id,product_name_snapshot,material_snapshot) VALUES(94,94,NULL,0,'warehouse',1,'legacy_unknown_gender',11,'«ВЕЛЮР — A»', 'ВЕЛЮР')")
const execution=scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind))
assert.equal(execution.unscoped,0);assert.deepEqual(execution.affectedProductIds,[11])
db.exec("UPDATE order_items SET material_snapshot='ШЕРСТЬ' WHERE id=94")
assert.equal(scopeCapitalQuality(db.prepare(capitalHistoryQualitySql).get(bind),db.prepare(capitalHistoryScopeSql).all(bind)).unscoped,1)
console.log('CAPITAL_LEGACY_EXECUTION_NAME_IDENTITY_PASS')

db.exec(`
DELETE FROM order_items WHERE id=94;
INSERT INTO catalog_variants VALUES(12,22,'adult');
INSERT INTO inventory_stock VALUES(12,'warehouse',7,0);
INSERT INTO inventory_movements VALUES(100,12,'warehouse',10,10,'arrival','arrival','old','2026-08-01T08:00:00Z',22,'B'),(101,12,'warehouse',-3,7,'sale','order','legacy-12','2026-11-05T08:00:00Z',22,'B');
INSERT INTO orders VALUES(12,'active','sent','2026-11-05','legacy-12');
INSERT INTO order_items(id,order_id,variant_id,is_workshop,source_type,quantity,stock_writeoff_status,product_id,product_name_snapshot,material_snapshot) VALUES(12,12,12,0,'warehouse',1,'written_off',22,'B',NULL),(13,12,12,0,'warehouse',2,'written_off',22,'B',NULL);
`)
const legacyRow=()=>capitalTurnoverRow(db.prepare(capitalHistorySql).all({...bind,'?2':end}).find(r=>r.variantId===12),clean)
assert.equal(legacyRow().issued,3)
db.exec("UPDATE order_items SET quantity=3 WHERE id=13");assert.equal(legacyRow().issued,null)
db.exec("UPDATE order_items SET quantity=2 WHERE id=13;UPDATE orders SET shipping_date='2026-11-06' WHERE id=12");assert.equal(legacyRow().issued,null)
db.exec("UPDATE orders SET shipping_date='2026-11-05' WHERE id=12;INSERT INTO order_dispatches VALUES(12,'2026-11-05','cancelled',12);INSERT INTO order_dispatch_items VALUES(12,12,'warehouse',3,3,12,101)");assert.equal(legacyRow().issued,null)
db.exec("DELETE FROM order_dispatch_items WHERE dispatch_id=12;DELETE FROM order_dispatches WHERE id=12;INSERT INTO orders VALUES(13,'deleted','sent','2026-11-05','legacy-12')");assert.equal(legacyRow().issued,null)
console.log('CAPITAL_LEGACY_EXACT_ORDER_MOVEMENT_NO_DOUBLE_COUNT_PASS')

db.exec(`
INSERT INTO catalog_variants VALUES(14,22,'adult');
INSERT INTO inventory_stock VALUES(14,'warehouse',4,0);
INSERT INTO inventory_movements VALUES(110,14,'warehouse',5,5,'arrival','arrival','e','2026-08-01T08:00:00Z',22,'B'),(111,14,'warehouse',-1,4,'sale','exchange_new','100','2026-11-05T08:00:00Z',22,'B');
INSERT INTO orders VALUES(14,'active','sent','2026-11-05','exchange-14');
INSERT INTO order_items(id,order_id,variant_id,is_workshop,source_type,quantity,stock_writeoff_status,product_id,product_name_snapshot,created_at,stock_quantity_before,stock_quantity_after) VALUES(14,14,14,0,'warehouse',1,'written_off',22,'B','2026-11-05T08:00:00Z',5,4);
INSERT INTO exchanges VALUES(100,14,'completed',14);
`)
const exRow=()=>capitalTurnoverRow(db.prepare(capitalHistorySql).all({...bind,'?2':end}).find(r=>r.variantId===14),clean)
assert.equal(exRow().issued,1)
db.exec("UPDATE exchanges SET status='cancelled' WHERE id=100");assert.equal(exRow().issued,null)
db.exec("UPDATE exchanges SET status='completed' WHERE id=100;UPDATE order_items SET stock_quantity_after=3 WHERE id=14");assert.equal(exRow().issued,null)
db.exec("UPDATE order_items SET stock_quantity_after=4 WHERE id=14;INSERT INTO order_dispatches VALUES(14,'2026-11-05','cancelled',14);INSERT INTO order_dispatch_items VALUES(14,14,'warehouse',1,1,14,111)");assert.equal(exRow().issued,null)
console.log('CAPITAL_EXCHANGE_EVIDENCE_NO_DOUBLE_COUNT_PASS')

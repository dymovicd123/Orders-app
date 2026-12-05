import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {capitalHistorySql,capitalHistoryQualitySql,classifyCapitalHistory} from '../worker/domains/warehouse-capital-history.ts'
import {capitalAnalysis} from '../shared/warehouse-capital-analysis.ts'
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
const start='2026-09-06',bind={'?1':start}
const history=db.prepare(capitalHistorySql).all(bind),quality=db.prepare(capitalHistoryQualitySql).get(bind)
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

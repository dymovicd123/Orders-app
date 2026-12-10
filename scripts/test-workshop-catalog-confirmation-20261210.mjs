import assert from 'node:assert/strict'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {readWorkshopCatalogConfirmation,confirmWorkshopCatalogVariants} from '../worker/domains/workshop-catalog-confirmation.ts'
const sql=new DatabaseSync(':memory:')
sql.exec(`
CREATE TABLE orders(id INTEGER PRIMARY KEY,order_status TEXT,archived_at TEXT,shipping_status TEXT);
CREATE TABLE order_items(id INTEGER PRIMARY KEY,order_id INTEGER,product_id INTEGER,variant_id INTEGER,product_name_snapshot TEXT,audience_type TEXT,gender_snapshot TEXT,material_snapshot TEXT,length_snapshot TEXT,color_snapshot TEXT,size_snapshot TEXT,quantity INTEGER,is_workshop INTEGER,stock_writeoff_status TEXT);
CREATE TABLE workshop_tasks(order_id INTEGER,order_item_id INTEGER,quantity INTEGER,status TEXT);
CREATE TABLE order_dispatch_items(order_item_id INTEGER);
CREATE TABLE catalog_products(id INTEGER PRIMARY KEY,name TEXT,category TEXT,is_active INTEGER,external_id TEXT,gender_scope TEXT);
CREATE TABLE catalog_product_aliases(alias_key TEXT,product_id INTEGER);
CREATE TABLE catalog_value_aliases(kind TEXT,alias_key TEXT,canonical_value TEXT);
CREATE TABLE catalog_stock_positions(id INTEGER PRIMARY KEY,product_id INTEGER,category TEXT,gender_scope TEXT,material TEXT,length TEXT,is_default INTEGER,is_active INTEGER,sort_order INTEGER,created_at TEXT,updated_at TEXT);
CREATE TABLE catalog_variants(id INTEGER PRIMARY KEY,external_id TEXT,product_id INTEGER,stock_position_id INTEGER,category TEXT,gender TEXT,color TEXT,material TEXT,length TEXT,size_label TEXT,is_active INTEGER,sort_order INTEGER,created_at TEXT,updated_at TEXT);
CREATE TABLE reference_values(id INTEGER PRIMARY KEY,kind TEXT,value TEXT,is_active INTEGER);
CREATE TABLE inventory_stock(variant_id INTEGER,quantity INTEGER);
CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);
INSERT INTO catalog_products VALUES(1,'ПИДЖАК','adult',1,NULL,'female');
INSERT INTO catalog_stock_positions VALUES(10,1,'adult','unisex','ДРАП','СТАНДАРТ',0,1,0,'','');
INSERT INTO catalog_variants VALUES(10,NULL,1,10,'adult','ЖЕН','БОРДОВЫЙ','ДРАП','СТАНДАРТ','50',1,0,'','');
INSERT INTO reference_values(kind,value,is_active) VALUES('material','ШЕРСТЬ',1),('length','СТАНДАРТ',1),('color','БОРДОВЫЙ',1),('size','50',1);
INSERT INTO orders VALUES(1,'active',NULL,'not_sent'),(2,'active',NULL,'sent');
INSERT INTO order_items VALUES(1,1,1,NULL,'ПИДЖАК','ВЗРОСЛЫЙ','ЖЕН','ШЕРСТЬ','СТАНДАРТ','БОРДОВЫЙ','50',1,1,'workshop'),(2,1,1,NULL,'ПИДЖАК','ВЗРОСЛЫЙ','ЖЕН','ШЕРСТЬ','СТАНДАРТ','БОРДОВЫЙ','50',1,1,'workshop'),(3,2,1,NULL,'ПИДЖАК','ВЗРОСЛЫЙ','ЖЕН','ШЕРСТЬ','СТАНДАРТ','БОРДОВЫЙ','50',1,1,'workshop'),(4,1,1,NULL,'ПИДЖАК','ВЗРОСЛЫЙ','ЖЕН','ШЕРСТЬ','СТАНДАРТ','БОРДОВЫЙ','50',1,0,'workshop');
INSERT INTO workshop_tasks VALUES(1,1,1,'done'),(1,2,1,'active'),(2,3,1,'done'),(1,4,1,'done');
`)
const stmt=(q,binds=[])=>({bind(...params){return stmt(q,params)},async first(){return sql.prepare(q).get(...binds)||null},async all(){return {results:sql.prepare(q).all(...binds)}},async run(){const r=sql.prepare(q).run(...binds);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}})
const db={prepare:q=>stmt(q)}
const initial=await readWorkshopCatalogConfirmation(db,1)
assert.equal(initial.length,1)
assert.equal(initial[0].state,'new')
assert.equal((await readWorkshopCatalogConfirmation(db,2)).length,0)
await assert.rejects(()=>confirmWorkshopCatalogVariants(db,1,{confirmed:false,items:initial}))
assert.equal(sql.prepare('SELECT COUNT(*) n FROM catalog_variants').get().n,1)
assert.equal((await confirmWorkshopCatalogVariants(db,1,{confirmed:true,items:[{orderItemId:1,fingerprint:'wrong'}]})).created,0)
const result=await confirmWorkshopCatalogVariants(db,1,{confirmed:true,items:initial})
assert.equal(result.created,1)
assert.equal(sql.prepare("SELECT COUNT(*) n FROM catalog_stock_positions WHERE material='ШЕРСТЬ'").get().n,1)
assert.equal(sql.prepare("SELECT COUNT(*) n FROM catalog_variants WHERE material='ШЕРСТЬ'").get().n,1)
assert.equal(sql.prepare('SELECT COUNT(*) n FROM inventory_stock').get().n,0)
assert.equal(sql.prepare('SELECT COUNT(*) n FROM catalog_execution_prices').get().n,0)
assert.equal(sql.prepare('SELECT variant_id FROM order_items WHERE id=1').get().variant_id,null)
assert.equal((await confirmWorkshopCatalogVariants(db,1,{confirmed:true,items:initial})).created,0)
assert.equal((await readWorkshopCatalogConfirmation(db,1)).length,0)
sql.exec("UPDATE order_items SET material_snapshot='НЕИЗВЕСТНЫЙ' WHERE id=1")
assert.equal((await readWorkshopCatalogConfirmation(db,1))[0].state,'review')
console.log('WORKSHOP_CATALOG_EXPLICIT_CONFIRMATION_NO_PRICES_STOCK_OR_HISTORY_WRITES_PASS')

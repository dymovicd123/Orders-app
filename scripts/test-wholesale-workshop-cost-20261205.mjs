import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readWholesaleOrderItemCost} from '../worker/domains/wholesale-margin.ts'
const sql=new DatabaseSync(':memory:')
sql.exec(`
CREATE TABLE catalog_products(id INTEGER,name TEXT,is_active INTEGER);
CREATE TABLE catalog_stock_positions(id INTEGER,product_id INTEGER,material TEXT,length TEXT,is_active INTEGER);
CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);
CREATE TABLE catalog_variants(id INTEGER,product_id INTEGER,stock_position_id INTEGER,category TEXT,is_active INTEGER);
CREATE TABLE catalog_value_aliases(kind TEXT,alias_key TEXT,canonical_value TEXT);
INSERT INTO catalog_products VALUES(1,'A',1),(2,'B',1),(3,'C',0);
INSERT INTO catalog_stock_positions VALUES(10,1,'ДЖИНСА','СТАНДАРТ',1),(11,1,'СТАНДАРТ','СТАНДАРТ',1),(20,2,'ДРАП','СТАНДАРТ',1),(30,3,'ДЖИНСА','СТАНДАРТ',1);
INSERT INTO catalog_execution_prices VALUES(10,'adult',10000),(10,'child',7000),(11,'adult',5000),(20,'adult',NULL),(30,'adult',8000);
INSERT INTO catalog_variants VALUES(100,1,10,'adult',1);
`)
const db={prepare(q){return {bind(...args){return {all:async()=>({results:sql.prepare(q).all(...args)}),first:async()=>sql.prepare(q).get(...args)||null}}}}}
const item={isWorkshop:true,material:'ДЖИНСА',length:'СТАНДАРТ',category:'adult',size:'58'}
assert.equal(await readWholesaleOrderItemCost(db,1,0,item),10000)
assert.equal(await readWholesaleOrderItemCost(db,1,0,{...item,size:'48'}),10000)
assert.equal(await readWholesaleOrderItemCost(db,1,0,{...item,category:'child',size:'5 лет'}),7000)
assert.equal(await readWholesaleOrderItemCost(db,1,100,item),10000)
assert.equal(await readWholesaleOrderItemCost(db,1,0,{...item,isWorkshop:false}),null)
assert.equal(await readWholesaleOrderItemCost(db,1,0,{...item,material:'ДРАП'}),null)
assert.equal(await readWholesaleOrderItemCost(db,1,0,{...item,material:''}),null)
assert.equal(await readWholesaleOrderItemCost(db,0,0,item),null)
assert.equal(await readWholesaleOrderItemCost(db,3,0,item),null)
assert.equal(await readWholesaleOrderItemCost(db,2,0,{...item,material:'ДРАП'}),null)
sql.exec("INSERT INTO catalog_stock_positions VALUES(12,1,'ДЖИНСА','СТАНДАРТ',1)")
assert.equal(await readWholesaleOrderItemCost(db,1,0,item),null)
console.log('WHOLESALE_WORKSHOP_EXECUTION_COST_EXACT_CATEGORY_NO_SKU_PASS')

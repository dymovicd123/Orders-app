import assert from 'node:assert/strict'
import {calendarTrendWindows} from '../shared/warehouse-model-trends.ts'
import {expenseGroup,automaticProfit} from '../shared/automatic-profit.ts'
import {unifiedCoverageMetrics} from '../worker/domains/warehouse-stock-coverage.ts'
const now=new Date('2026-12-05T17:00:00Z')
assert.deepEqual(calendarTrendWindows(now,'2026-12'),{current:{start:'2026-12-01',end:'2026-12-05'},previous:{start:'2026-11-01',end:'2026-11-05'}})
assert.deepEqual(calendarTrendWindows(now,'2026-11'),{current:{start:'2026-11-01',end:'2026-11-30'},previous:{start:'2026-10-01',end:'2026-10-31'}})
assert.equal(expenseGroup('Зарплата — остальные','Программист'),'payroll')
assert.equal(expenseGroup('Упаковка','Пакет'),'packaging')
assert.equal(expenseGroup('Закуп товара','Закуп - пакет'),'packaging')
assert.equal(expenseGroup('Помещение','Охрана'),'premises')
assert.equal(expenseGroup('Помещение','Ремонт и оборудование'),'unclassified')
const r={active:1,stockRows:1,physical:2,reserved:0,activeReserved:0,issued:4,regularRetailIssued:4,regularRetailDays:2,regularRetailOrders:2}
assert.equal(unifiedCoverageMetrics(r,true,true).hitWarning,true)
assert.equal(unifiedCoverageMetrics({...r,physical:3},true,true).hitWarning,undefined)
const {executionCostSql}=await import('../worker/domains/order-profit-cohort.ts')
const {DatabaseSync}=await import('node:sqlite')
const db=new DatabaseSync(':memory:')
db.exec("CREATE TABLE catalog_products(id INTEGER,name TEXT);CREATE TABLE catalog_stock_positions(id INTEGER,product_id INTEGER,material TEXT,length TEXT);CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);CREATE TABLE order_items(product_id INTEGER,variant_id INTEGER,product_name_snapshot TEXT,material_snapshot TEXT,length_snapshot TEXT,audience_type TEXT);INSERT INTO catalog_products VALUES(1,'Модель');INSERT INTO catalog_stock_positions VALUES(1,1,'СТАНДАРТ','СТАНДАРТ');INSERT INTO catalog_execution_prices VALUES(1,'adult',300),(1,'child',200);INSERT INTO order_items VALUES(1,NULL,'Модель','','','adult'),(1,NULL,'Модель','','','child'),(1,NULL,'Другая','','','adult'),(1,NULL,'Модель','ШЕЛК','','adult'),(1,4,'Модель','','','adult')")
assert.deepEqual(db.prepare('SELECT '+executionCostSql+' AS cost FROM order_items oi').all().map(r=>r.cost),[300,200,null,null,null])
db.exec("INSERT INTO catalog_stock_positions VALUES(2,1,'ШЕЛК','СТАНДАРТ');INSERT INTO catalog_execution_prices VALUES(2,'adult',500);INSERT INTO order_items VALUES(1,NULL,'«ШЕЛК — Модель»','ШЕЛК','','ADULT'),(1,NULL,'«ВЕЛЮР — Модель»','ШЕЛК','','ADULT'),(NULL,NULL,'Модель','ШЕЛК','','ADULT')")
assert.deepEqual(db.prepare('SELECT '+executionCostSql+' AS cost FROM order_items oi ORDER BY rowid DESC LIMIT 3').all().map(r=>r.cost),[null,null,500])
const {modelsWithoutSales}=await import('../shared/warehouse-capital-analysis.ts')
const stock={productId:1,product:'Модель',modelOrdered:0,free:3,costPrice:100,history:{state:'idle',minimum:1,additions:0}}
assert.equal(modelsWithoutSales([stock,{...stock,free:2,history:{state:'new'}}])[0].agedCost,300)
assert.equal(modelsWithoutSales([{...stock,modelOrdered:1}]).length,0)
assert.equal(modelsWithoutSales([{...stock,modelOrdered:null}]).length,0)
console.log('CLIENT_ANALYTICS_REQUIREMENTS_PASS')

import assert from 'node:assert/strict'
import {summarizeOrderProfit,orderProfitOrdersSql} from '../worker/domains/order-profit-cohort.ts'
import {DatabaseSync} from 'node:sqlite'
const db=new DatabaseSync(':memory:')
db.exec("CREATE TABLE orders(id INTEGER,sales_channel TEXT,total_amount INTEGER,pricing_mode TEXT,order_status TEXT,shipping_status TEXT,order_date TEXT); INSERT INTO orders VALUES(1,'retail',1000,'itemized_v1','active','not_sent','2026-12-01'),(2,'wholesale',2000,'itemized_v1','active','sent','2026-12-01'),(3,'retail',300,'itemized_v1','deleted','sent','2026-12-01'),(4,'retail',500,'legacy_manual_total','active','not_sent','2026-12-02')")
const orders=db.prepare(orderProfitOrdersSql).all({'?1':'2026-12-01','?2':'2026-12-05','?3':'all'})
const item=(id,channel,price,cost)=>({itemId:id,orderId:id,channel,productId:1,variantId:id,name:'Товар',material:'',length:'',gender:'',category:'adult',color:'',size:'',quantity:1,price,lineTotal:price,wholesaleCost:cost,catalogCost:cost})
const s=summarizeOrderProfit(orders,[item(1,'retail',1000,300),item(2,'wholesale',2000,600)],[{channel:'retail',n:1,revenue:100}],new Set(),'2026-12-01','2026-12-05')
assert.equal(s.orderCount,4)
assert.equal(s.orderRevenue,3600)
assert.equal(s.unallocatedRevenue,600)
assert.equal(s.estimated.revenue,1000)
assert.equal(s.historical.revenue,2000)
assert.equal(s.variants.length,2)
assert.equal(s.channelSales.reduce((n,x)=>n+x.revenue,0),s.orderRevenue)
assert.equal(s.historical.revenue+s.estimated.revenue+s.unknownRevenue+s.unallocatedRevenue,s.orderRevenue)
const historic=summarizeOrderProfit([orders[0]],[{...item(1,'retail',1000,300),snapshotCostTotal:250}],[],new Set(),'2026-12-01','2026-12-05')
assert.equal(historic.retailHistorical.cost,250)
assert.equal(historic.estimated.revenue,0)
const fallback=summarizeOrderProfit([orders[0]],[{...item(1,'retail',1000,null),executionCost:350}],[],new Set(),'2026-12-01','2026-12-05')
assert.equal(fallback.estimated.cost,350)
console.log('ORDER_COHORT_UNSHIPPED_CHANNEL_AND_ARCHIVE_RECONCILIATION_PASS')

const gap=summarizeOrderProfit([orders[0]],[{...item(1,'retail',1000,null),productId:null,variantId:null}],[],new Set(),'2026-12-01','2026-12-05')
assert.equal(gap.unknownRevenue,1000)
assert.equal(gap.missingCostItems.length,1)
assert.equal(gap.missingCostItems[0].reason,'unlinked_product')
assert.equal(gap.missingCostItems[0].orderId,1)
assert.equal(gap.missingCostItems[0].revenue,1000)
assert.equal(historic.missingCostItems.length,0)

const {workshopCompletionCostSql,orderProfitItemsSql}=await import('../worker/domains/order-profit-cohort.ts')
assert(orderProfitItemsSql.includes(' AS workshopCostTotal,'))
const costDb=new DatabaseSync(':memory:')
costDb.exec(`
CREATE TABLE orders(id INTEGER,external_id TEXT,sales_channel TEXT);
CREATE TABLE order_items(id INTEGER,order_id INTEGER,is_workshop INTEGER,product_id INTEGER,variant_id INTEGER,product_name_snapshot TEXT,gender_snapshot TEXT,color_snapshot TEXT,size_snapshot TEXT,material_snapshot TEXT,length_snapshot TEXT,quantity INTEGER);
CREATE TABLE workshop_tasks(id INTEGER,order_id INTEGER,order_item_id INTEGER,status TEXT,quantity INTEGER,product_id INTEGER,variant_id INTEGER,product_name_snapshot TEXT);
CREATE TABLE workshop_settlement_events(id INTEGER,workshop_task_id INTEGER,order_id INTEGER,order_item_id INTEGER,external_order_id TEXT,product_name_snapshot TEXT,details_snapshot TEXT,quantity INTEGER,unit_cost INTEGER,amount_delta INTEGER,event_type TEXT,related_event_id INTEGER);
INSERT INTO orders VALUES(1,'order-1','retail');
INSERT INTO order_items VALUES(10,1,1,2,3,'Модель','ЖЕН','КРАСНЫЙ','42','ШЕРСТЬ','СТАНДАРТ',2);
INSERT INTO workshop_tasks VALUES(20,1,10,'ready',2,2,3,'Модель');
INSERT INTO workshop_settlement_events VALUES(30,20,1,10,'order-1','Модель','{"gender":"ЖЕН","color":"КРАСНЫЙ","size":"42","material":"ШЕРСТЬ","length":"СТАНДАРТ"}',2,300,600,'completion',NULL);
`)
const known=()=>costDb.prepare('SELECT '+workshopCompletionCostSql+' AS amount FROM order_items oi JOIN orders o ON o.id=oi.order_id').get().amount
assert.equal(known(),600)
costDb.exec("UPDATE order_items SET quantity=1");assert.equal(known(),null)
costDb.exec("UPDATE order_items SET quantity=2,color_snapshot='СИНИЙ'");assert.equal(known(),null)
costDb.exec("UPDATE order_items SET color_snapshot='КРАСНЫЙ';UPDATE workshop_tasks SET variant_id=999");assert.equal(known(),null)
costDb.exec("UPDATE workshop_tasks SET variant_id=3;INSERT INTO workshop_settlement_events(id,event_type,related_event_id) VALUES(31,'price_adjustment',30)");assert.equal(known(),null)
costDb.exec("DELETE FROM workshop_settlement_events WHERE id=31;INSERT INTO workshop_settlement_events(id,event_type,related_event_id) VALUES(32,'completion_reversal',30)");assert.equal(known(),null)
costDb.exec("DELETE FROM workshop_settlement_events WHERE id=32;UPDATE order_items SET is_workshop=0");assert.equal(known(),null)
const ws=summarizeOrderProfit([orders[0]],[{...item(1,'retail',1000,350),workshopCostTotal:250}],[],new Set(),'2026-12-01','2026-12-05')
assert.equal(ws.retailHistorical.cost,250);assert.equal(ws.estimated.cost,0)
const preferDispatch=summarizeOrderProfit([orders[0]],[{...item(1,'retail',1000,350),workshopCostTotal:250,snapshotCostTotal:275}],[],new Set(),'2026-12-01','2026-12-05')
assert.equal(preferDispatch.retailHistorical.cost,275)
console.log('WORKSHOP_HISTORICAL_COST_EVIDENCE_PASS')

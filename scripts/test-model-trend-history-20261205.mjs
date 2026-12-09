import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {modelTrendHistorySql,decodeModelTrendHistory,modelTrendFinanceSql,decodeModelTrendFinance} from '../worker/domains/warehouse-model-trend-history.ts'
import {modelTrends} from '../shared/warehouse-model-trends.ts'
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE orders(id INTEGER PRIMARY KEY,external_id TEXT,sales_channel TEXT,order_date TEXT,order_status TEXT,pricing_mode TEXT);
CREATE TABLE retained_order_summaries(original_order_id INTEGER,external_id TEXT,sales_channel TEXT,order_date TEXT,order_status TEXT);
CREATE TABLE critical_operations(request_id TEXT,target_id INTEGER,target_type TEXT,operation_type TEXT,status TEXT,context_json TEXT);
CREATE TABLE order_items(id INTEGER,order_id INTEGER,product_id INTEGER,product_name_snapshot TEXT,is_workshop INTEGER,source_type TEXT,audience_type TEXT,quantity INTEGER,stock_writeoff_status TEXT,unit_price INTEGER);
CREATE TABLE returns(id INTEGER,order_id INTEGER,return_date TEXT,status TEXT);
CREATE TABLE return_items(return_id INTEGER,order_item_id INTEGER,quantity INTEGER);
CREATE TABLE exchanges(refund_return_id INTEGER,status TEXT);
CREATE TABLE catalog_products(id INTEGER,name TEXT);
INSERT INTO catalog_products VALUES(1,'Новое название'),(2,'Замена');
INSERT INTO orders VALUES(1,'A','retail','2026-11-01','active','itemized_v1'),(2,'B','retail','2026-11-02','active','itemized_v1'),(3,'C','retail','2026-11-03','deleted','itemized_v1'),(4,'D','wholesale','2026-11-04','active','itemized_v1'),(5,'E','retail','2026-11-05','active','itemized_v1');
INSERT INTO retained_order_summaries VALUES(10,'R','retail','2026-11-05','active'),(11,'M','retail','2026-11-06','active'),(1,'A','retail','2026-11-01','active');
INSERT INTO order_items VALUES(1,1,2,'Замена',0,'warehouse','adult',3,'reserved',100),(2,2,1,'Старое название',0,'warehouse','adult',2,'reserved',100),(3,3,1,'Удалён',0,'warehouse','adult',99,'reserved',100),(4,4,1,'Опт',0,'warehouse','adult',90,'reserved',100),(5,5,1,'Старый',0,'warehouse','adult',1,'reserved',100);
INSERT INTO returns VALUES(1,1,'2026-11-07','completed'),(2,1,'2026-11-07','cancelled');
INSERT INTO return_items VALUES(1,1,1),(2,1,2);
`)
const plan=(ref,n)=>JSON.stringify({plan:{externalId:ref,pricingMode:'itemized_v1',normalizedItems:[{productName:'Исходная модель',quantity:n,sourceType:'warehouse',category:'adult',unitPrice:100}],preResolvedCatalog:[{productId:1}]}})
const insert=db.prepare("INSERT INTO critical_operations VALUES(?,?,'order','order_create','completed',?)")
insert.run('a',1,plan('A',5));insert.run('r',10,plan('R',4));insert.run('bad',5,'{invalid')
const data=decodeModelTrendHistory(db.prepare(modelTrendHistorySql).all('2026-11-01','2026-11-30','retail'))
assert.deepEqual(data.quality,{originalOrders:2,fallbackOrders:2,missingOrders:1,retainedOrders:2})
const model=data.rows.find(r=>r.productKey==='product:1'),replacement=data.rows.find(r=>r.productKey==='product:2')
assert.equal(model.sold,12);assert.equal(model.fallbackQuantity,3);assert.equal(model.product,'Новое название');assert.equal(model.knownRevenue,1200)
assert.equal(replacement.sold,0);assert.equal(replacement.returned,1)
const a=modelTrends({currentRows:data.rows,previousRows:data.rows,currentQuality:data.quality},{source:'all',category:'all'})
assert.equal(a.current.sold,12);assert.equal(a.percent,null);assert.equal(a.current.fallback,3)
const wholesale=decodeModelTrendHistory(db.prepare(modelTrendHistorySql).all('2026-11-01','2026-11-30','wholesale'))
assert.equal(wholesale.rows[0].sold,90)
console.log('MODEL_TRENDS_ORIGINAL_CREATE_PLAN_LEGACY_FALLBACK_ARCHIVE_RETURNS_PASS')

 // Real regression pattern: edited wholesale sale and fully returned retail order.
 db.exec(`
 ALTER TABLE orders ADD COLUMN total_amount INTEGER;
 ALTER TABLE order_items ADD COLUMN line_total INTEGER;
 INSERT INTO orders VALUES(2627,'W2627','wholesale','2026-12-01','active','itemized_v1',166500),(2643,'R2643','retail','2026-12-09','active','itemized_v1',0),(2644,'R2644','retail','2026-12-09','active','itemized_v1',7000),(2645,'R2645','retail','2026-12-09','deleted','itemized_v1',1000);
 INSERT INTO order_items VALUES(2627,2627,2,'Замена',0,'warehouse','adult',12,'reserved',13875,166500),(2643,2643,1,'Возврат',0,'warehouse','adult',0,'reserved',15000,0),(2644,2644,1,'Без распределения',0,'boutique','adult',1,'reserved',5000,5000),(2645,2645,1,'Удалён',0,'warehouse','adult',1,'reserved',1000,1000);
 `)
 const createPlan=(ref,channel,n,price)=>JSON.stringify({plan:{externalId:ref,salesChannel:channel,pricingMode:'itemized_v1',normalizedItems:[{productName:'Исходная модель',quantity:n,sourceType:'warehouse',category:'adult',unitPrice:price}],preResolvedCatalog:[{productId:1}]}})
 insert.run('w2627',2627,createPlan('W2627','wholesale',12,13125))
 insert.run('r2643',2643,createPlan('R2643','retail',1,15000))
 const fin=(channel)=>decodeModelTrendFinance(db.prepare(modelTrendFinanceSql).all('2026-12-01','2026-12-09',channel))
 const financial=fin('all')
 assert.equal(financial.total,173500);assert.equal(financial.unallocated,7000);assert.equal(financial.unallocatedOrders,1)
 assert.equal(fin('wholesale').total,166500);assert.equal(fin('retail').total,7000)
 const current=decodeModelTrendHistory(db.prepare(modelTrendHistorySql).all('2026-12-01','2026-12-09','all'))
 const response={currentRows:current.rows,previousRows:[],currentQuality:current.quality,currentFinance:financial,previousFinance:{total:0,unallocated:0,unallocatedOrders:0,rows:[]}}
 const full=modelTrends(response,{source:'all',category:'all'})
 assert.equal(full.current.sold,14);assert.equal(full.current.revenue,173500)
 assert.equal(full.models.find(m=>m.key==='product:2').current.revenue,166500)
 assert.equal(full.models.find(m=>m.key==='product:1').current.revenue,0)
 assert.equal(full.models.reduce((n,m)=>n+m.current.revenue,0)+full.current.unallocated,full.current.revenue)
 assert.equal(full.previous.moneyKnown,true)
 assert.equal(modelTrends(response,{source:'warehouse',category:'all'}).current.revenue,166500)
 assert.equal(modelTrends(response,{source:'boutique',category:'all'}).current.revenue,0)
 console.log('MODEL_TRENDS_CURRENT_SALES_MATCH_DASHBOARD_EDITS_RETURNS_UNALLOCATED_PASS')

import {createOrder} from '../worker/domains/orders-write.ts'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {parseCreativeChoice} from '../shared/creativeMetrics.ts'
import {handleCreativeRoute,validateOrderCreative,saveCreatedOrderCreative} from '../worker/domains/target-creatives.ts'
import {targetAccessDenied} from '../worker/domains/target.ts'
const sqlite=new DatabaseSync(':memory:')
sqlite.exec(readFileSync('migrations/0154_target_creatives.sql','utf8'))
sqlite.exec(`CREATE TABLE customers(id INTEGER PRIMARY KEY,display_name TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY,external_id TEXT,customer_id INTEGER,customer_name_override TEXT,order_date TEXT,order_status TEXT,total_amount INTEGER,received_amount INTEGER,return_amount INTEGER,sales_channel TEXT);
CREATE TABLE retained_order_summaries(original_order_id INTEGER,external_id TEXT,customer_id INTEGER,customer_name TEXT,order_date TEXT,order_status TEXT,total_amount INTEGER,received_amount INTEGER,return_amount INTEGER,sales_channel TEXT);
CREATE TABLE critical_operations(request_id TEXT,lease_token TEXT,status TEXT,step TEXT,target_id INTEGER,operation_type TEXT);
INSERT INTO customers VALUES(1,'A'),(2,'B'),(3,'C');
INSERT INTO orders VALUES(1,'O1',1,NULL,'2026-11-01','active',100,100,0,'retail'),(2,'O2',1,NULL,'2026-11-01','active',100,100,0,'retail'),(3,'O3',2,NULL,'2026-11-02','active',50,50,0,'retail'),(4,'O4',3,NULL,'2026-11-02','active',0,100,100,'retail'),(5,'O5',3,NULL,'2026-11-02','deleted',100,100,0,'retail'),(6,'O6',3,NULL,'2026-11-02','active',100,0,0,'retail'),(7,'O7',3,NULL,'2026-11-02','active',100,100,0,'wholesale'),(8,'O8',3,NULL,'2026-11-02','active',100,100,0,'retail'),(9,'O9',3,NULL,'2026-11-03','active',100,100,0,'retail');
INSERT INTO retained_order_summaries VALUES(10,'O10',2,'B','2026-11-02','archived',100,100,0,'retail'),(1,'O1',1,'A','2026-11-01','archived',100,100,0,'retail');`)
const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async all(){return{results:sqlite.prepare(sql).all(...args)}},async first(){return sqlite.prepare(sql).get(...args)||null},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}})
const db={prepare:sql=>stmt(sql)}
const target={id:1,role:'manager',employeeRole:'Таргетолог'},admin={id:2,role:'admin'},manager={id:3,role:'manager',employeeRole:'Менеджер'},warehouse={id:4,role:'manager',employeeRole:'Завсклад'}
const request=async(path,method,user,body)=>{const req=new Request('https://local.invalid'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),denied=targetAccessDenied(user,new URL(req.url).pathname,method),res=denied||await handleCreativeRoute(db,req,user);return{status:res.status,data:await res.json()}}
const path='/api/target/creatives',retail={channel:'retail',name:'Видео 1',link:'https://example.com/video'}
assert.equal((await request(path,'POST',manager,retail)).status,403)
assert.equal((await request(path,'POST',target,retail)).status,200)
assert.equal((await request(path,'POST',target,{...retail,name:'видео 1'})).status,409)
assert.equal((await request(path,'POST',target,{...retail,channel:'wholesale'})).status,400)
assert.equal((await request(path,'POST',target,{...retail,name:'Видео 2'})).status,200)
const options='/api/creative-options?channel='
assert.equal((await request(options+'retail','GET',target)).status,403)
assert.equal((await request(options+'wholesale','GET',manager)).status,400)
assert.equal((await request(options+'wholesale','GET',warehouse)).status,400)
assert.deepEqual((await request(options+'retail','GET',manager)).data.options.map(c=>c.id),[1,3])
assert.throws(()=>parseCreativeChoice('creative:0'));assert.throws(()=>parseCreativeChoice('creative:1.5'))
await assert.rejects(()=>validateOrderCreative(db,'wholesale','creative:1'))
await assert.rejects(()=>createOrder(db,{},manager,{requireCreative:true}),/Выберите крео/)
await assert.rejects(()=>createOrder(db,{creativeChoice:''},manager,{requireCreative:true}),/Выберите крео/)
await assert.rejects(()=>createOrder(db,{salesChannel:'wholesale',creativeChoice:'unknown'},admin,{allowWholesale:true,requireCreative:true}),/Крео для оптовки/)
assert.deepEqual(await validateOrderCreative(db,'retail','unknown'),{kind:'unknown',id:null})
assert.deepEqual(await validateOrderCreative(db,'retail','organic'),{kind:'organic',id:null})
const choice=await validateOrderCreative(db,'retail','creative:1')
sqlite.exec("INSERT INTO critical_operations VALUES('create','lease','started','content_written',1,'order_create')")
await saveCreatedOrderCreative(db,1,'O1','retail',choice,3,{requestId:'create',leaseToken:'lease'})
await saveCreatedOrderCreative(db,1,'O1','retail',choice,3,{requestId:'create',leaseToken:'lease'})
sqlite.exec("UPDATE critical_operations SET status='completed';")
const correct=(id,choice,revision=0,user=manager)=>request('/api/orders/'+id+'/creative','PUT',user,{choice,revision})
assert.equal((await correct(2,'creative:1')).status,200)
assert.equal((await correct(2,'unknown')).status,409)
assert.equal((await correct(3,'creative:1')).status,200)
assert.equal((await correct(4,'creative:1')).status,200)
assert.equal((await correct(5,'creative:1')).status,404)
assert.equal((await correct(6,'creative:1')).status,200)
assert.equal((await correct(7,'creative:3')).status,403)
assert.equal((await correct(7,'creative:3',0,admin)).status,403)
assert.equal((await correct(8,'organic')).status,200)
sqlite.exec("INSERT INTO order_creative_attribution(order_ref,sales_channel,kind,creative_id,updated_at) VALUES('O10','retail','creative',1,'2026-11-02')")
assert.equal(targetAccessDenied(target,'/api/target/creative-day','PUT').status,403)
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='target_creative_daily'").get().n,0)
const month=path+'?channel=retail&month=2026-11'
let data=(await request(month,'GET',target)).data
let s=data.stats.find(x=>x.choice==='creative:1')
assert.equal(s.buyers,3);assert.equal(s.orders,5);assert.equal(s.sales,450)
assert.equal(data.stats.find(x=>x.choice==='organic').orders,1);assert.equal(data.stats.find(x=>x.choice==='unrecorded').orders,1)
assert.equal((await request('/api/target/creative-buyers?channel=retail&month=2026-11&choice=creative:1','GET',target)).data.buyers.length,3)
// Daily views are derived from order dates, not attribution update time.
const day1=(await request(month+'&date=2026-11-01','GET',target)).data
assert.deepEqual(day1.stats.map(x=>[x.choice,x.buyers,x.orders,x.sales]),[['creative:1',1,2,200]])
const day2=(await request(month+'&date=2026-11-02','GET',target)).data
assert.deepEqual(day2.stats.find(x=>x.choice==='creative:1'),{choice:'creative:1',buyers:2,orders:3,sales:250,anonymousOrders:0})
assert.equal((await request(month+'&date=2026-11-31','GET',target)).status,400)
assert.equal((await request(month+'&date=2026-12-01','GET',target)).status,400)
assert.equal((await request(month+'&date=2026-11-04','GET',target)).data.stats.length,0)
const detail=(await request(month+'&breakdown=creative:1','GET',target)).data
assert.deepEqual(detail.daily.map(x=>[x.date,x.buyers,x.orders,x.sales]),[['2026-11-02',2,3,250],['2026-11-01',1,2,200]])
assert.equal(detail.daily.reduce((n,x)=>n+x.orders,0),s.orders)
assert.equal(detail.daily.reduce((n,x)=>n+x.sales,0),s.sales)
const allDays=(await request(month+'&breakdown=all','GET',target)).data.daily
assert.deepEqual(allDays.map(x=>[x.date,x.buyers,x.orders,x.sales]),[['2026-11-03',1,1,100],['2026-11-02',2,4,350],['2026-11-01',1,2,200]])
const bySource=(await request(month+'&breakdown=by-source','GET',target)).data.daily
assert.deepEqual(bySource.map(x=>[x.date,x.choice,x.buyers,x.orders,x.sales]),[
 ['2026-11-03','unrecorded',1,1,100],['2026-11-02','creative:1',2,3,250],
 ['2026-11-02','organic',1,1,100],['2026-11-01','creative:1',1,2,200]
])
assert.equal(bySource.filter(x=>x.choice==='creative:1').reduce((n,x)=>n+x.orders,0),5)
assert.equal((await request(month+'&breakdown=by-source&date=2026-11-04','GET',target)).data.daily.length,0)
assert.equal((await request(month+'&breakdown=by-source','GET',manager)).status,403)
const buyerPath='/api/target/creative-buyers?channel=retail&month=2026-11&choice='
const dayBuyers=(await request(buyerPath+'creative:1&date=2026-11-02','GET',target)).data.buyers
assert.deepEqual(dayBuyers.map(x=>[x.customerId,x.orders,x.sales]),[[3,1,100],[2,2,150]])
assert.equal((await request(buyerPath+'all&date=2026-11-02','GET',admin)).data.buyers.length,2)
assert.equal((await request(buyerPath+'all&date=2026-11-02','GET',manager)).status,403)
assert.equal((await request(buyerPath+'all&date=2026-11-02','GET',warehouse)).status,403)
assert.equal((await request(month+'&breakdown=all','GET',manager)).status,403)
assert.equal((await request(month+'&breakdown=bad','GET',target)).status,400)
assert.equal((await request(buyerPath+'creative:1&date=2026-12-01','GET',target)).status,400)
assert.equal((await request(path+'/1','PATCH',target,{...retail,archived:true,revision:1})).status,200)
assert.equal((await request(month+'&breakdown=creative:1','GET',target)).data.daily.reduce((n,x)=>n+x.orders,0),5)
assert.deepEqual((await request(options+'retail','GET',manager)).data.options.map(c=>c.id),[3])
await assert.rejects(()=>validateOrderCreative(db,'retail','creative:1'))
assert.equal((await correct(9,'creative:1')).status,400)
assert.equal((await request('/api/orders/2/creative','GET',manager)).data.options.find(c=>c.id===1).archived,1)
assert.equal((await request(month,'GET',target)).data.stats.find(x=>x.choice==='creative:1').buyers,3)
assert.equal((await request(path+'/1','PATCH',target,{...retail,archived:false,revision:2})).status,200)
assert.equal((await correct(9,'unknown')).status,200)
assert.equal((await request(month,'GET',target)).data.stats.find(x=>x.choice==='unknown').orders,1)
assert.equal((await request(path+'?channel=wholesale&month=2026-11','GET',target)).status,400)
assert.equal(sqlite.prepare("SELECT total_amount FROM orders WHERE id=1").get().total_amount,100)
console.log('CREATIVE_CHANNEL_ARCHIVE_UNIQUE_BUYERS_HISTORY_ORDER_ATTRIBUTION_PASS')
console.log('CREATIVE_DATE_DETAIL_DAY_BUYERS_AND_CHANNEL_ISOLATION_PASS')

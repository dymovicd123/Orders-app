import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {creativeConversion,parseCreativeChoice} from '../shared/creativeMetrics.ts'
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
assert.equal((await request(path,'POST',target,{...retail,channel:'wholesale'})).status,200)
assert.equal((await request(path,'POST',target,{...retail,name:'Видео 2'})).status,200)
const options='/api/creative-options?channel='
assert.equal((await request(options+'retail','GET',target)).status,403)
assert.equal((await request(options+'wholesale','GET',manager)).status,403)
assert.equal((await request(options+'wholesale','GET',warehouse)).data.options.length,1)
assert.deepEqual((await request(options+'retail','GET',manager)).data.options.map(c=>c.id),[1,4])
assert.throws(()=>parseCreativeChoice('creative:0'));assert.throws(()=>parseCreativeChoice('creative:1.5'))
await assert.rejects(()=>validateOrderCreative(db,'retail','creative:3'))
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
assert.equal((await correct(7,'creative:3',0,admin)).status,200)
assert.equal((await correct(8,'organic')).status,200)
sqlite.exec("INSERT INTO order_creative_attribution(order_ref,sales_channel,kind,creative_id,updated_at) VALUES('O10','retail','creative',1,'2026-11-02')")
const day='/api/target/creative-day',payload={channel:'retail',date:'2026-11-01',entries:[{id:1,leads:200,revision:0},{id:4,leads:0,revision:0}]}
assert.equal((await request(day,'PUT',target,payload)).status,200)
assert.equal((await request(day,'PUT',target,{...payload,entries:[{id:1,leads:999,revision:1},{id:4,leads:999,revision:0}]})).status,409)
assert.equal(sqlite.prepare('SELECT leads FROM target_creative_daily WHERE creative_id=1').get().leads,200)
assert.equal((await request(day,'PUT',target,{...payload,entries:[{id:3,leads:12,revision:0}]})).status,409)
assert.equal((await request(day,'PUT',target,{...payload,date:'2099-01-01'})).status,400)
const month=path+'?channel=retail&month=2026-11'
let data=(await request(month,'GET',target)).data
let s=data.stats.find(x=>x.choice==='creative:1')
assert.equal(s.buyers,2);assert.equal(s.orders,4);assert.equal(s.sales,350);assert.equal(creativeConversion(data.days[0].leads,s.buyers),1)
assert.equal(creativeConversion(0,0),null);assert.equal(creativeConversion(null,2),null)
assert.equal(data.stats.find(x=>x.choice==='organic').orders,1);assert.equal(data.stats.find(x=>x.choice==='unrecorded').orders,1)
assert.equal((await request('/api/target/creative-buyers?channel=retail&month=2026-11&choice=creative:1','GET',target)).data.buyers.length,2)
assert.equal((await request(path+'/1','PATCH',target,{...retail,archived:true,revision:1})).status,200)
assert.deepEqual((await request(options+'retail','GET',manager)).data.options.map(c=>c.id),[4])
await assert.rejects(()=>validateOrderCreative(db,'retail','creative:1'))
assert.equal((await correct(9,'creative:1')).status,400)
assert.equal((await request('/api/orders/2/creative','GET',manager)).data.options.find(c=>c.id===1).archived,1)
assert.equal((await request(month,'GET',target)).data.stats.find(x=>x.choice==='creative:1').buyers,2)
assert.equal((await request(path+'/1','PATCH',target,{...retail,archived:false,revision:2})).status,200)
assert.equal((await correct(9,'unknown')).status,200)
assert.equal((await request(month,'GET',target)).data.stats.find(x=>x.choice==='unknown').orders,1)
assert.equal((await request(path+'?channel=wholesale&month=2026-11','GET',target)).data.stats[0].buyers,1)
assert.equal(sqlite.prepare("SELECT total_amount FROM orders WHERE id=1").get().total_amount,100)
console.log('CREATIVE_CHANNEL_ARCHIVE_DAILY_REVISION_UNIQUE_BUYERS_HISTORY_ORDER_ATTRIBUTION_PASS')

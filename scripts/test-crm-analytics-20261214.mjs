import {automationFixture} from './crm-automation-fixture.mjs'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {crmTaskToday} from '../shared/crm-tasks.ts'
import {ratio,analyticsBounds} from '../shared/crm-analytics.ts'
const sql=new DatabaseSync(':memory:')
sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER);
 CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER);
 INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1),(3,'Завсклад',1);
 INSERT INTO app_users VALUES(11,'one','А','manager',1,1),(12,'two','Б','manager',2,1),(13,'stock','Склад','manager',3,1),(20,'admin','Админ','admin',NULL,1);
 CREATE TABLE orders(id INTEGER PRIMARY KEY,external_id TEXT,sales_channel TEXT,order_status TEXT,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER);
 CREATE TABLE retained_order_summaries(original_order_id INTEGER PRIMARY KEY,external_id TEXT,sales_channel TEXT,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER);
`)
for(const f of ['0155_crm_foundation.sql','0156_crm_order_links.sql','0157_crm_inbox.sql','0159_crm_tasks.sql','0160_crm_pipeline_settings.sql','0161_crm_management.sql','0162_crm_analytics_indexes.sql','0162_crm_analytics_indexes.sql'])sql.exec(readFileSync('migrations/'+f,'utf8'))
sql.exec(readFileSync('migrations/0166_crm_positions.sql','utf8'))
sql.exec(readFileSync('migrations/0167_crm_details.sql','utf8'))
automationFixture(sql)
const stmt=(q,args=[])=>({q,args,bind(...v){return stmt(q,v)},async all(){return{success:true,results:sql.prepare(q).all(...args)}},async first(){return sql.prepare(q).get(...args)||null},async run(){return{success:true,meta:{changes:Number(sql.prepare(q).run(...args).changes)}}}})
const db={prepare:q=>stmt(q),async batch(ss){sql.exec('SAVEPOINT analytics_test');try{const r=[];for(const s of ss)r.push(await s.all());sql.exec('RELEASE analytics_test');return r}catch(e){sql.exec('ROLLBACK TO analytics_test; RELEASE analytics_test');throw e}}}
const admin={id:20,role:'admin',login:'admin',displayName:'Админ'},one={id:11,role:'manager',managerId:1,employeeRole:'Менеджер',login:'one',displayName:'А'},two={...one,id:12,managerId:2,login:'two'},stock={...one,id:13,managerId:3,employeeRole:'Завсклад'}
const today=crmTaskToday(),from=new Date(Date.parse(today)-2*86400000).toISOString().slice(0,10),old=new Date(Date.parse(from)-86400000).toISOString().slice(0,10),bounds=analyticsBounds({from,to:today,source:'',owner:''})
const at=(minutes)=>new Date(Date.parse(bounds.start)+minutes*60000).toISOString()
const ids=Array.from({length:5},()=>crypto.randomUUID()),[a,b,c,d,e]=ids
const lead=sql.prepare('INSERT INTO crm_leads(id,name,source,stage,owner_user_id,due_date,loss_reason,created_at,updated_at,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?,20,\'Админ\')')
lead.run(a,'A','whatsapp','new',11,from,'',at(0),at(0))
lead.run(b,'B','instagram','new',11,'','',at(20),at(20))
lead.run(c,'C','whatsapp','new',12,'','',at(30),at(30))
lead.run(d,'D','manual','new',null,'','',at(40),at(40))
lead.run(e,'E','manual','new',12,'','',new Date(Date.parse(bounds.start)-1).toISOString(),at(0))
const move=(id,stage,reason='',t=60)=>sql.prepare('UPDATE crm_leads SET stage=?,loss_reason=?,revision=revision+1,updated_at=? WHERE id=?').run(stage,reason,at(t),id)
move(a,'contacted');move(a,'won','',70);move(b,'lost','Не подошёл размер');move(c,'offer');move(c,'contacted','',80);move(e,'won')
const order=sql.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?)'),archive=sql.prepare('INSERT INTO retained_order_summaries VALUES(?,?,?,?,?,?,?,?,?)'),link=sql.prepare('INSERT INTO crm_order_links VALUES(?,?,?,?,?,?)')
order.run(1,'O1','retail','active',1,from,10000,8000,2000,500);link.run(1,'O1',a,1,11,at(60))
order.run(2,'O2','retail','active',1,today,20000,20000,0,0);link.run(2,'O2',a,1,11,at(70))
archive.run(1,'O1','retail',1,from,90000,90000,0,0) // current wins, no double count
archive.run(3,'O3','retail',3,old,30000,28000,2000,1000);link.run(3,'O3',c,3,12,at(70))
order.run(4,'O4','retail','deleted',1,from,100000,100000,0,0);link.run(4,'O4',a,1,11,at(70))
order.run(5,'O5','retail','active',99,from,100000,100000,0,0);link.run(5,'O5',b,2,11,at(70))
order.run(6,'O6','wholesale','active',3,from,100000,100000,0,0);link.run(6,'O6',c,3,12,at(70))
link.run(7,'O7',c,3,12,at(70))
order.run(8,'O8','retail','active',5,from,40000,40000,0,0);link.run(8,'O8',e,5,12,at(70))
order.run(9,'O9','retail','active',5,from,90000,90000,0,0) // unlinked
const task=sql.prepare("INSERT INTO crm_tasks(id,lead_id,title,due_date,state,created_at,updated_at,completed_at,creator_id,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,11,11,'A')")
task.run(crypto.randomUUID(),a,'Открытая',from,'open',at(1),at(1),null)
task.run(crypto.randomUUID(),b,'Выполнена',from,'done',at(1),at(5),at(5))
task.run(crypto.randomUUID(),c,'Сегодня',today,'open',at(1),at(1),null)
sql.exec("INSERT INTO crm_channel_accounts VALUES('acc','whatsapp','WhatsApp','ext','connected'); INSERT INTO crm_contacts VALUES('p','Клиент','', '2026-01-01T00:00:00.000Z')")
const convo=sql.prepare('INSERT INTO crm_conversations VALUES(?,?,?,?,?,?)')
convo.run('c1','acc','t1','p',a,at(60));convo.run('c2','acc','t2','p',c,at(60));convo.run('c3','acc','t3','p',null,at(60))
const message=sql.prepare("INSERT INTO crm_messages(id,conversation_id,account_id,direction,body,origin,status,occurred_at,created_at,merged_into_id) VALUES(?,?,'acc',?,'','provider',?,?,?,?)")
message.run('m1','c1','in','received',at(10),at(10),null)
message.run('q1','c1','out','queued',at(11),at(11),null)
message.run('f1','c1','out','failed',at(12),at(12),null)
message.run('r1','c1','out','sent',at(20),at(20),null)
message.run('dup','c1','out','sent',at(15),at(15),'r1')
message.run('m2','c1','in','received',at(25),at(25),null)
message.run('m3','c2','in','received',at(40),at(40),null)
message.run('q2','c2','out','uncertain',at(45),at(45),null)
message.run('m4','c3','in','received',at(10),at(10),null)
message.run('r4','c3','out','sent',at(11),at(11),null)
const path='analytics?from='+from+'&to='+today
const call=async(user=admin,suffix='',method='GET')=>{const r=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/'+path+suffix,{method}),user);return {status:r.status,data:await r.json()}}
const ok=async(user=admin,suffix='')=>{const r=await call(user,suffix);assert.equal(r.status,200,JSON.stringify(r.data));return r.data}
assert.equal((await call(null)).status,401);assert.equal((await call(stock)).status,403);assert.equal((await call(one,'&owner=12')).status,403);assert.equal((await call(admin,'','POST')).status,405)
sql.prepare("INSERT INTO crm_rules VALUES('default',1,?,20,?)").run(JSON.stringify({limits:[{stage:'contacted',hours:1}]}),at(0))
let r=await ok();
assert.equal(r.progress.automation.wonSeconds,4200)
assert.equal(r.progress.delayed.length,1)
assert.equal(r.progress.delayed[0].id,c)
assert.equal(r.progress.stages.find(s=>s.stage==='contacted').overdue,1)
assert.equal(r.progress.accounts.length,1)
assert.deepEqual([r.progress.accounts[0].threads,r.progress.accounts[0].answered,r.progress.accounts[0].replySeconds],[2,1,600])
assert.equal(r.progress.authors.length,1)
assert.equal(r.progress.authors[0].messages,1)
assert.equal(r.progress.authors[0].actorId,null)
assert.equal((await ok(one)).progress.authors,undefined)
assert.equal((await ok(one)).progress.delayed.length,0)
sql.prepare("UPDATE crm_messages SET origin='crm',actor_id=12 WHERE id='r1'").run()
assert.equal((await ok(admin,'&owner=11')).progress.authors[0].actorId,12)
assert.equal((await ok(admin,'&owner=12')).progress.authors.length,0)
sql.prepare("UPDATE crm_messages SET origin='provider',actor_id=NULL WHERE id='r1'").run()
assert.deepEqual([r.summary.leads,r.summary.open,r.summary.won,r.summary.lost],[4,2,1,1]);assert.equal(r.summary.withOrders,2);assert.equal(r.summary.orders,3);assert.equal(r.summary.excludedOrders,4);assert.equal(r.summary.totalAmount,60000);assert.equal(r.summary.receivedAmount,56000);assert.equal(r.summary.debtAmount,4000);assert.equal(r.summary.returnAmount,1500)
assert.equal(r.periodOrders.orders,3);assert.equal(r.periodOrders.totalAmount,70000)
assert.deepEqual([r.summary.tasksOpen,r.summary.tasksOverdue,r.summary.tasksDone,r.summary.contactsOverdue],[2,1,1,0])
assert.deepEqual([r.summary.threads,r.summary.answered,r.summary.replySeconds],[2,1,600])
assert.equal(r.stages.find(x=>x.id==='new').reached,4);assert.equal(r.stages.find(x=>x.id==='working').reached,0);assert.equal(r.stages.find(x=>x.id==='contacted').reached,2);assert.equal(r.stages.find(x=>x.id==='offer').reached,1);assert.equal(r.stages.find(x=>x.id==='offer').current,0)
assert.equal(r.lossReasons[0].reason,'Не подошёл размер');assert.equal(r.bySource.reduce((n,x)=>n+x.totalAmount,0),r.summary.totalAmount);assert.equal(r.byOwner.reduce((n,x)=>n+x.leads,0),r.summary.leads);assert.equal(r.byDay.reduce((n,x)=>n+x.leads,0),4)
assert.equal(r.byDay[0].key,from);assert.equal(r.byDay[0].leads,4)
r=await ok(one);assert.equal(r.summary.leads,2);assert.equal(r.summary.orders,2);assert.equal(r.summary.excludedOrders,2);assert.equal(r.byOwner.length,1);assert.equal(r.byOwner[0].key,'11');assert.equal(r.periodOrders.totalAmount,30000);assert.equal(r.owners.length,1)
r=await ok(admin,'&source=whatsapp&owner=12');assert.equal(r.summary.leads,1);assert.equal(r.summary.totalAmount,30000);assert.equal(r.periodOrders.orders,0);assert.equal(r.summary.answered,0)
r=await ok(admin,'&owner=unassigned');assert.equal(r.summary.leads,1);assert.equal(r.summary.orders,0)
r=await ok(admin,'&source=telegram');assert.equal(r.summary.leads,0);assert.equal(r.summary.answered,0);assert.equal(ratio(r.summary.won,r.summary.leads),null)
assert.equal((await call(admin,'&source=bogus')).status,400)
sql.prepare('UPDATE crm_leads SET owner_user_id=12,revision=revision+1,updated_at=? WHERE id=?').run(at(90),a)
assert.equal((await ok(one)).summary.leads,1);assert.equal((await ok(two)).summary.withOrders,2)
assert.equal((await ok()).summary.totalAmount,60000)
const custom='s_'+'c'.repeat(32),pipeline='p_'+'d'.repeat(32)
sql.prepare("UPDATE crm_leads SET pipeline_id=?,stage='working',custom_stage=?,revision=revision+1,updated_at=? WHERE id=?").run(pipeline,custom,at(91),a)
r=await ok(two,'&pipeline='+pipeline)
assert.equal(r.summary.leads,1)
assert.deepEqual(r.stages.find(x=>x.id===custom),{id:custom,current:1,reached:1})
assert.equal(r.stages.find(x=>x.id==='working').current,0)
assert.equal((await ok(one,'&pipeline='+pipeline)).summary.leads,0)
assert.equal((await ok(admin,'&pipeline=default')).summary.leads,3)
console.log('CRM_ANALYTICS_COHORT_SCOPE_STAGES_ORDER_DEDUP_EXCLUSIONS_PERIOD_RESPONSE_TASKS_PASS')
assert.deepEqual((await ok()).responders,[{id:null,name:'Вне CRM',answered:1,replySeconds:600}])
sql.exec("UPDATE crm_messages SET actor_id=11,origin='crm' WHERE id='r1'")
assert.deepEqual((await ok()).responders,[{id:11,name:'А',answered:1,replySeconds:600}])
assert.equal((await ok(one)).responders,undefined)

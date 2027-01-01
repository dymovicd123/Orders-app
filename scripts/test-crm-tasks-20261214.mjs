import {automationFixture} from './crm-automation-fixture.mjs'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {crmTaskToday} from '../shared/crm-tasks.ts'
const sqlite=new DatabaseSync(':memory:')
sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER); INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1); INSERT INTO app_users VALUES(11,'one','А','manager',1,1),(12,'two','Б','manager',2,1),(20,'admin','Админ','admin',NULL,1); CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1);")
for(const file of ['0155_crm_foundation.sql','0159_crm_tasks.sql','0159_crm_tasks.sql','0160_crm_pipeline_settings.sql','0166_crm_positions.sql','0167_crm_details.sql'])sqlite.exec(readFileSync('migrations/'+file,'utf8'))
automationFixture(sqlite)
sqlite.exec(readFileSync('migrations/0157_crm_inbox.sql','utf8'));sqlite.exec(readFileSync('migrations/0161_crm_management.sql','utf8'))
const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async all(){return{results:sqlite.prepare(sql).all(...args)}},async first(){return sqlite.prepare(sql).get(...args)||null},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}})
const db={prepare:sql=>stmt(sql)}
const admin={id:20,role:'admin',displayName:'Админ',login:'admin'},one={id:11,role:'manager',managerId:1,employeeRole:'Менеджер',displayName:'А',login:'one'},two={...one,id:12,managerId:2,login:'two'},warehouse={...one,employeeRole:'Завсклад'}
const req=async(path,method,user,body)=>{const res=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),user);return{status:res.status,data:await res.json()}}
const leadId=crypto.randomUUID(),id=crypto.randomUUID(),today=crmTaskToday(),payload={id,leadId,title:'Перезвонить',dueDate:today}
assert.equal((await req('leads','POST',one,{id:leadId,name:'Клиент'})).status,200)
assert.equal((await req('tasks','GET',warehouse)).status,403)
assert.equal((await req('tasks','GET',null)).status,401)
assert.equal((await req('tasks','POST',two,payload)).status,409)
assert.equal((await req('tasks','POST',one,{...payload,dueDate:'2026-02-30'})).status,400)
assert.equal((await req('tasks','POST',one,payload)).status,200)
assert.equal((await req('tasks','POST',one,payload)).status,200)
assert.equal((await req('tasks','POST',one,{...payload,title:'Конфликт'})).status,409)
assert.equal((await req('tasks?state=today','GET',one)).data.counts.today,1)
assert.equal((await req('tasks','GET',two)).data.tasks.length,0)
assert.equal((await req('tasks/'+id,'GET',two)).status,404)
assert.equal((await req('tasks/'+id,'PATCH',two,{revision:1,state:'done'})).status,404)
let r=await req('tasks/'+id,'PATCH',one,{revision:1,state:'done'});assert.equal(r.status,200);assert.ok(r.data.task.completedAt)
assert.equal((await req('tasks/'+id,'PATCH',one,{revision:1,state:'open'})).status,409)
assert.equal((await req('tasks?state=done','GET',one)).data.tasks.length,1)
assert.equal((await req('tasks/'+id,'PATCH',one,{revision:2,state:'open'})).data.task.completedAt,null)
assert.equal((await req('tasks/'+id,'PATCH',one,{revision:3,title:'Позвонить снова'})).status,200)
r=await req('tasks/'+id,'GET',admin);assert.deepEqual(r.data.events.map(x=>x.kind),['edited','reopened','completed','created'])
assert.equal((await req('leads/'+leadId,'PATCH',admin,{revision:1,ownerId:12})).status,200)
assert.equal((await req('tasks/'+id,'GET',one)).status,404)
assert.equal((await req('tasks/'+id,'GET',two)).data.task.ownerId,12)
assert.equal((await req('leads/'+leadId,'PATCH',two,{revision:2,stage:'won'})).status,200)
assert.equal((await req('tasks','POST',two,{...payload,id:crypto.randomUUID()})).status,409)
assert.equal((await req('tasks/'+id,'PATCH',two,{revision:4,state:'done'})).status,200)
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n,1)
console.log('CRM_TASKS_ACCESS_IDEMPOTENCY_CAS_HISTORY_DUE_TRANSFER_PASS')

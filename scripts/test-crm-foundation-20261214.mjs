import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {canUseCrm} from '../shared/crm.ts'
const sqlite=new DatabaseSync(':memory:')
sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER); INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1),(3,'Завсклад',1); INSERT INTO app_users VALUES(11,'one','Менеджер А','manager',1,1),(12,'two','Менеджер Б','manager',2,1),(13,'wh','Склад','manager',3,1),(20,'admin','Администратор','admin',NULL,1); CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1);")
sqlite.exec(readFileSync('migrations/0155_crm_foundation.sql','utf8'))
sqlite.exec(readFileSync('migrations/0155_crm_foundation.sql','utf8'))
const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async all(){return{results:sqlite.prepare(sql).all(...args)}},async first(){return sqlite.prepare(sql).get(...args)||null},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}})
const db={prepare:sql=>stmt(sql)}
const admin={id:20,role:'admin',displayName:'Администратор',login:'admin'},one={id:11,role:'manager',managerId:1,employeeRole:'Менеджер',displayName:'Менеджер А',login:'one'},two={...one,id:12,managerId:2,login:'two'},warehouse={...one,id:13,managerId:3,employeeRole:'Завсклад'},target={...one,employeeRole:'Таргетолог'},inactive={...one,employeeRole:''}
const request=async(path,method,user,body)=>{const res=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),user);return{status:res.status,data:await res.json()}}
const id=crypto.randomUUID(),id2=crypto.randomUUID(),id3=crypto.randomUUID(),noteId=crypto.randomUUID()
const lead={id,name:'Айгуль',phone:'+77001111111',source:'instagram',subject:'Красный жакет',nextAction:'Уточнить размер',dueDate:'2025-12-01',ownerId:12}
assert.equal(canUseCrm(admin),true);assert.equal(canUseCrm(one),true);assert.equal(canUseCrm(inactive),false)
for(const user of [warehouse,target,inactive])assert.equal((await request('leads','GET',user)).status,403)
assert.equal((await request('leads','GET',null)).status,401)
let r=await request('leads','POST',one,lead);assert.equal(r.status,200);assert.equal(r.data.lead.ownerId,11);assert.equal(r.data.lead.stage,'new')
assert.equal((await request('leads','POST',one,lead)).status,200)
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM crm_leads').get().n,1)
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM crm_events').get().n,1)
assert.equal((await request('leads/'+id,'GET',two)).status,404)
assert.equal((await request('leads/'+id,'PATCH',two,{revision:1,stage:'working'})).status,404)
assert.equal((await request('leads/'+id+'/notes','POST',two,{id:noteId,body:'not mine'})).status,404)
assert.equal((await request('leads','POST',admin,{...lead,id:id2,ownerId:13})).status,400)
assert.equal((await request('leads','POST',admin,{...lead,id:id2,ownerId:null,name:'Ирина'})).status,200)
assert.equal((await request('leads','POST',two,{...lead,id:id3,name:'Виктор',source:'phone'})).status,200)
assert.equal((await request('leads','GET',one)).data.total,1)
assert.equal((await request('leads','GET',admin)).data.total,3)
assert.deepEqual((await request('leads','GET',admin)).data.owners.map(x=>x.id).sort(),[11,12])
assert.equal((await request('leads?q='+encodeURIComponent('АЙГУЛЬ'),'GET',admin)).data.total,1)
assert.equal((await request('leads?source=instagram&owner=unassigned','GET',admin)).data.total,1)
assert.equal((await request('leads?task=overdue','GET',one)).data.total,1)
assert.equal((await request('leads/'+id,'PATCH',one,{revision:1,ownerId:12})).status,403)
r=await request('leads/'+id,'PATCH',one,{revision:1,stage:'contacted'});assert.equal(r.status,200);assert.equal(r.data.lead.revision,2)
assert.equal((await request('leads/'+id,'PATCH',one,{revision:1,stage:'offer'})).status,409)
assert.equal((await request('leads/'+id,'PATCH',one,{revision:2,stage:'lost'})).status,400)
assert.equal((await request('leads/'+id+'/notes','POST',one,{id:noteId,body:'Размер уточнён'})).status,200)
assert.equal((await request('leads/'+id+'/notes','POST',one,{id:noteId,body:'Размер уточнён'})).status,200)
r=await request('leads/'+id,'GET',one);assert.equal(r.data.events.length,3);assert.equal(r.data.events.filter(x=>x.kind==='note').length,1)
assert.equal((await request('leads/'+id,'PATCH',admin,{revision:2,ownerId:12})).status,200)
assert.equal((await request('leads/'+id,'GET',one)).status,404)
r=await request('leads/'+id,'PATCH',two,{revision:3,stage:'won'});assert.equal(r.status,200);assert.equal(r.data.lead.dueDate,'');assert.equal(r.data.lead.nextAction,'')
assert.equal((await request('leads?status=closed','GET',two)).data.total,1)
assert.equal((await request('leads?task=overdue','GET',two)).data.total,1)
assert.equal((await request('leads/'+id3,'PATCH',two,{revision:1,dueDate:'2026-02-30'})).status,400)
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n,1)
console.log('CRM_FOUNDATION_SQLITE_ACCESS_OWNER_STAGE_NOTES_IDEMPOTENCY_FILTERS_PASS')

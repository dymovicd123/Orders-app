import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {ingestCrmMessage,ingestCrmDelivery} from '../worker/domains/crm-inbox-storage.ts'
import {claimCrmOutbox,settleCrmOutbox} from '../worker/domains/crm-outbox.ts'
const sql=new DatabaseSync(':memory:');sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER); INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1); INSERT INTO app_users VALUES(11,'one','Менеджер А','manager',1,1),(12,'two','Менеджер Б','manager',2,1),(20,'admin','Администратор','admin',NULL,1); CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1);")
for(const p of ['0155_crm_foundation.sql','0156_crm_order_links.sql','0157_crm_inbox.sql','0158_crm_media.sql'])sql.exec(readFileSync('migrations/'+p,'utf8'))
sql.exec(readFileSync('migrations/0157_crm_inbox.sql','utf8'))
function stmt(query,args=[]){return{bind(...v){return stmt(query,v)},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}}}
const db={prepare:query=>stmt(query),async batch(statements){sql.exec('SAVEPOINT inbox_test');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('RELEASE inbox_test');return results}catch(e){sql.exec('ROLLBACK TO inbox_test; RELEASE inbox_test');throw e}}}
const admin={id:20,role:'admin',login:'admin',displayName:'Админ'},one={id:11,role:'manager',managerId:1,employeeRole:'Менеджер',login:'one',displayName:'А'},two={...one,id:12,managerId:2,login:'two'},target={...one,employeeRole:'Таргетолог'}
const call=async(path,method='GET',user=admin,body)=>{const r=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),user);return {status:r.status,data:await r.json()}}
const ok=async(path,method='GET',user=admin,body,status=200)=>{const r=await call(path,method,user,body);assert.equal(r.status,status,JSON.stringify(r.data));return r.data}
const count=(table)=>sql.prepare('SELECT COUNT(*) n FROM '+table).get().n
const leadId=crypto.randomUUID(),otherLead=crypto.randomUUID()
assert.equal((await call('inbox','GET',null)).status,401);assert.equal((await call('inbox','GET',target)).status,403)
assert.deepEqual((await ok('inbox')).conversations,[])
await ok('leads','POST',one,{id:leadId,name:'Айгуль',source:'whatsapp'})
await ok('leads','POST',two,{id:otherLead,name:'Мадина',source:'instagram'})
sql.exec("INSERT INTO crm_channel_accounts(id,channel,label,external_account_id,state) VALUES('account-a','whatsapp','Test WhatsApp','external-a','connected'),('account-b','instagram','Test Instagram','external-b','connected'),('offline','telegram','Offline','external-c','disconnected')")
const base={accountId:'account-a',eventId:'e1',threadId:'t1',contactId:'p1',contactName:'Айгуль',messageId:'m1',direction:'in',body:'Есть голубой шапан?',kind:'text',occurredAt:'2026-12-14T09:00:00Z'}
await assert.rejects(()=>ingestCrmMessage(db,{...base,accountId:'offline'}))
const initial=await ingestCrmMessage(db,base),id=initial.conversationId
assert.equal(initial.duplicate,false);assert.equal((await ingestCrmMessage(db,base)).duplicate,true)
await ingestCrmMessage(db,{...base,eventId:'e2'})
assert.equal(count('crm_messages'),1);assert.equal(count('crm_webhook_events'),2)
await assert.rejects(()=>ingestCrmMessage(db,{...base,eventId:'wrong',contactId:'different'}))
const separate=await ingestCrmMessage(db,{...base,accountId:'account-b',contactName:'Другой клиент'})
assert.notEqual(separate.conversationId,id);assert.equal(count('crm_contacts'),2);assert.equal(count('crm_messages'),2)
assert.equal((await ok('inbox','GET',one)).conversations.length,0)
assert.equal((await call('inbox/'+id,'GET',one)).status,404)
await ok('inbox/'+id+'/lead','POST',admin,{leadId})
assert.equal((await call('inbox/'+id+'/lead','POST',admin,{leadId:otherLead})).status,409)
assert.equal((await call('inbox/'+id+'/lead','POST',one,{leadId})).status,403)
assert.equal((await ok('inbox?channel=whatsapp&q='+encodeURIComponent('ГОЛУБОЙ'),'GET',one)).conversations.length,1)
assert.equal((await ok('inbox?leadId='+leadId,'GET',two)).conversations.length,0)
let thread=await ok('inbox/'+id,'GET',one);assert.equal(thread.conversation.unread,1)
const first=thread.messages[0]
await ok('inbox/'+id+'/read','POST',one,{throughSeq:first.seq})
assert.equal((await ok('inbox?unread=1','GET',one)).conversations.length,0)
assert.equal((await ok('inbox/'+id,'GET',admin)).conversation.unread,1)
await ingestCrmMessage(db,{...base,eventId:'late',messageId:'late',occurredAt:'2026-12-13T08:00:00Z'})
thread=await ok('inbox/'+id,'GET',one);assert.equal(thread.conversation.unread,1);assert.equal(thread.conversation.lastAt,'2026-12-14T09:00:00.000Z')
await ok('inbox/'+id+'/read','POST',one,{throughSeq:first.seq})
assert.equal((await ok('inbox/'+id,'GET',one)).conversation.unread,1)
const messageId=crypto.randomUUID(),payload={id:messageId,body:'Да, сейчас уточню.',replyToId:first.id}
assert.equal((await call('inbox/'+id+'/messages','POST',two,payload)).status,404)
assert.equal((await call('inbox/'+id+'/messages','POST',one,{...payload,id:crypto.randomUUID(),replyToId:(await ok('inbox/'+separate.conversationId)).messages[0].id})).status,409)
await ok('inbox/'+id+'/messages','POST',one,payload,202)
await ok('inbox/'+id+'/messages','POST',one,payload,202)
assert.equal(count('crm_outbox'),1)
assert.equal((await call('inbox/'+id+'/messages','POST',one,{...payload,body:'Изменение'})).status,409)
assert.equal((await ok('inbox/'+id,'GET',one)).messages.find(m=>m.id===messageId).status,'queued')
const job=await claimCrmOutbox(db,'account-a');assert.equal(job.id,messageId);assert.equal(job.replyExternalId,'m1');assert.equal(await claimCrmOutbox(db,'account-a'),null)
await ingestCrmDelivery(db,{accountId:'account-a',eventId:'receipt1',messageId:'ext-out',status:'read',occurredAt:'2026-12-14T09:03:00Z'})
await ingestCrmMessage(db,{...base,eventId:'echo',messageId:'ext-out',direction:'out',body:payload.body,occurredAt:'2026-12-14T09:02:00Z'})
assert.equal(await settleCrmOutbox(db,job,{kind:'accepted',externalMessageId:'ext-out'}),true)
await ingestCrmDelivery(db,{accountId:'account-a',eventId:'receipt2',messageId:'ext-out',status:'delivered',occurredAt:'2026-12-14T09:04:00Z'})
thread=await ok('inbox/'+id,'GET',one);const sent=thread.messages.filter(m=>m.body===payload.body);assert.equal(sent.length,1);assert.equal(sent[0].status,'read');assert.equal(sent[0].origin,'crm');assert.equal(sent[0].actorName,'Менеджер А')
await ingestCrmMessage(db,{...base,eventId:'native',messageId:'native',direction:'out',body:'Ответ из телефона'})
thread=await ok('inbox/'+id,'GET',one);assert.equal(thread.messages.find(m=>m.body==='Ответ из телефона').origin,'provider')
const second=crypto.randomUUID();await ok('inbox/'+id+'/messages','POST',one,{id:second,body:'Ещё сообщение'},202)
const secondJob=await claimCrmOutbox(db,'account-a');assert.equal(secondJob.id,second)
assert.equal(await settleCrmOutbox(db,secondJob,{kind:'retry',reason:'Provider rejected before delivery'}),true)
assert.equal(await claimCrmOutbox(db,'account-a'),null)
sql.prepare("UPDATE crm_outbox SET retry_at='2000-01-01T00:00:00Z' WHERE message_id=?").run(second)
const retry=await claimCrmOutbox(db,'account-a');assert.equal(retry.attempts,2)
sql.prepare("UPDATE crm_outbox SET lease_until='2000-01-01T00:00:00Z' WHERE message_id=?").run(second)
assert.equal(await claimCrmOutbox(db,'account-a'),null)
assert.equal((await ok('inbox/'+id,'GET',one)).messages.find(m=>m.id===second).status,'uncertain')
assert.equal(await settleCrmOutbox(db,retry,{kind:'accepted',externalMessageId:'late-ack'}),false)
sql.prepare("UPDATE crm_channel_accounts SET state='disconnected' WHERE id='account-a'").run()
assert.equal((await call('inbox/'+id+'/messages','POST',one,{id:crypto.randomUUID(),body:'Нет канала'})).status,409)
assert.equal((await ok('inbox/'+id,'GET',one)).conversation.accountState,'disconnected')
sql.prepare('UPDATE crm_leads SET owner_user_id=12 WHERE id=?').run(leadId)
assert.equal((await call('inbox/'+id,'GET',one)).status,404);assert.equal((await ok('inbox/'+id,'GET',two)).conversation.leadId,leadId)
assert.equal(count('orders'),1);assert.equal(count('crm_leads'),2)
console.log('CRM_INBOX_SQLITE_SCOPE_UNREAD_IDEMPOTENCY_PROVIDER_ECHO_OUTBOX_RETRY_PASS')

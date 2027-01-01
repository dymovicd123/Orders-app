import {receiveChannelEvents,dispatchNext} from '../worker/domains/crm-adapters.ts'
import {automationFixture} from './crm-automation-fixture.mjs'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {ingestCrmMessage,ingestCrmDelivery} from '../worker/domains/crm-inbox-storage.ts'
import {claimCrmOutbox,settleCrmOutbox} from '../worker/domains/crm-outbox.ts'
const sql=new DatabaseSync(':memory:');sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER); INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1); INSERT INTO app_users VALUES(11,'one','Менеджер А','manager',1,1),(12,'two','Менеджер Б','manager',2,1),(20,'admin','Администратор','admin',NULL,1); CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1);")
for(const p of ['0155_crm_foundation.sql','0156_crm_order_links.sql','0157_crm_inbox.sql','0158_crm_media.sql'])sql.exec(readFileSync('migrations/'+p,'utf8'))
sql.exec(readFileSync('migrations/0157_crm_inbox.sql','utf8'))
sql.exec(readFileSync('migrations/0161_crm_management.sql','utf8'))
sql.exec(readFileSync('migrations/0160_crm_pipeline_settings.sql','utf8'))
sql.exec(readFileSync('migrations/0166_crm_positions.sql','utf8'))
sql.exec(readFileSync('migrations/0167_crm_details.sql','utf8'))
automationFixture(sql)
function stmt(query,args=[]){return{bind(...v){return stmt(query,v)},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){if(/^(SELECT|WITH)\s/i.test(query.trim()))return this.all();return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}}}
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
assert.equal((await call('inbox?unassigned=1','GET',one)).status,403)
assert.ok((await ok('inbox?unassigned=1')).conversations.some(c=>c.id===id))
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

// Disposable R2 fixture; validate checksums and byte ranges independently of D1.
const objects=new Map();let puts=0
const r2={
 async put(key,stream,options){const bytes=new Uint8Array(await new Response(stream).arrayBuffer());const hash=await crypto.subtle.digest('SHA-256',bytes);assert.equal(Buffer.from(hash).toString('hex'),options.sha256);if(objects.has(key))return null;const o={size:bytes.length,checksums:{sha256:hash},bytes};objects.set(key,o);puts++;return o},
 async head(key){return objects.get(key)||null},
 async get(key,options){const o=objects.get(key);if(!o)return null;const r=options?.range;return {...o,body:new Blob([r?o.bytes.slice(r.offset,r.offset+r.length):o.bytes]).stream()}},
 async delete(key){objects.delete(key)}
}
async function media(path,method='GET',user=admin,body,headers={}){return handleCrmRoute(db,new Request('https://local.invalid/api/crm/media/'+path,{method,headers,...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}),user,r2)}
const mediaJson=async(path,method='GET',user=admin,body,headers={},status=200)=>{const res=await media(path,method,user,body,headers);const d=await res.json();assert.equal(res.status,status,JSON.stringify(d));return d}
const fileBody='synthetic media bytes',sha=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fileBody))).toString('hex'),size=Buffer.byteLength(fileBody)
const hdr={'Content-Type':'text/plain','Content-Length':String(size),'X-File-SHA256':sha}
const upload=(thread,uploadId=crypto.randomUUID(),user=one,status=200,headers=hdr)=>mediaJson('upload?'+new URLSearchParams({conversationId:thread,id:uploadId,name:'fixture.txt'}),'PUT',user,fileBody,headers,status)
assert.equal((await media('stats','GET',one)).status,403)
assert.equal((await media('capability','GET',null)).status,401)
const beforeFiles=await mediaJson('stats');assert.equal(beforeFiles.usedBytes,0);assert.equal(beforeFiles.enabled,true)
const absent=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/media/capability'),one);assert.equal((await absent.json()).enabled,false)
await upload(id,crypto.randomUUID(),two,404)
await upload(id,crypto.randomUUID(),one,400,{...hdr,'Content-Type':'text/html'})
const file=(await upload(id)).file;assert.equal(file.kind,'document');assert.equal(file.bytes,size);assert.equal(puts,1)
const reuse=await upload(id);assert.equal(reuse.file.id,file.id);assert.equal(reuse.reused,true);assert.equal(puts,1)
const wrong=(await upload(separate.conversationId,crypto.randomUUID(),admin)).file;assert.notEqual(wrong.id,file.id);assert.equal(puts,2)
assert.equal((await media('files/'+file.id,'GET',two)).status,404)
let stream=await media('files/'+file.id,'GET',one);assert.equal(stream.status,200);assert.equal(await stream.text(),fileBody);assert.match(stream.headers.get('content-disposition'),/^attachment/)
stream=await media('files/'+file.id,'GET',one,undefined,{Range:'bytes=2-5'});assert.equal(stream.status,206);assert.equal(await stream.text(),fileBody.slice(2,6));assert.equal(stream.headers.get('content-range'),'bytes 2-5/'+size)
assert.equal((await media('files/'+file.id,'GET',one,undefined,{Range:'bytes=500-'})).status,416)
const mediaMessageId=crypto.randomUUID(),attachmentPayload={id:mediaMessageId,body:'',attachmentId:file.id}
assert.equal((await call('inbox/'+id+'/messages','POST',one,{...attachmentPayload,attachmentId:wrong.id})).status,409)
await ok('inbox/'+id+'/messages','POST',one,attachmentPayload,202)
await ok('inbox/'+id+'/messages','POST',one,attachmentPayload,202)
assert.equal((await call('inbox/'+id+'/messages','POST',one,{...attachmentPayload,attachmentId:null,body:'changed'})).status,409)
let mediaThread=await ok('inbox/'+id,'GET',one);assert.equal(mediaThread.messages.find(m=>m.id===mediaMessageId).attachment.id,file.id)
assert.equal((await media('files/'+file.id,'DELETE',admin)).status,409)
const attachmentJob=await claimCrmOutbox(db,'account-a');assert.equal(attachmentJob.id,mediaMessageId);assert.equal(attachmentJob.attachmentBytes,size);assert.equal(attachmentJob.attachmentMime,'text/plain')
await settleCrmOutbox(db,attachmentJob,{kind:'accepted',externalMessageId:'media-sent'})
const secondMedia=crypto.randomUUID();await ok('inbox/'+id+'/messages','POST',one,{id:secondMedia,body:'Ещё файл',attachmentId:file.id},202)
const secondMediaJob=await claimCrmOutbox(db,'account-a');assert.equal(secondMediaJob.id,secondMedia);await settleCrmOutbox(db,secondMediaJob,{kind:'accepted',externalMessageId:'media-sent-2'})
let fileList=await mediaJson('files?kind=document&q='+encodeURIComponent('айгуль'));assert.equal(fileList.files.length,1);assert.equal(fileList.files[0].references,2)
assert.equal((await media('files/'+file.id,'DELETE',one)).status,403)
const removal=await mediaJson('files/'+file.id,'DELETE');assert.equal(removal.freedBytes,size);assert.equal(objects.size,1)
assert.equal((await mediaJson('files/'+file.id,'DELETE')).freedBytes,0)
assert.equal((await media('files/'+file.id,'GET',one)).status,410)
mediaThread=await ok('inbox/'+id,'GET',one);assert.equal(mediaThread.messages.filter(m=>m.attachment?.id===file.id&&m.attachment.state==='deleted').length,2)
await mediaJson('policy','PATCH',admin,{budgetBytes:1000000,hardLimit:true,retentionDays:90})
sql.prepare("UPDATE crm_media_files SET bytes=1000000 WHERE id=?").run(wrong.id)
await upload(id,crypto.randomUUID(),one,409)
const stats=await mediaJson('stats');assert.equal(stats.usedBytes,1000000);assert.equal(stats.retentionDays,90);assert.equal(stats.hardLimit,true)
const textWhileFull=crypto.randomUUID();await ok('inbox/'+id+'/messages','POST',one,{id:textWhileFull,body:'Текст при заполненном хранилище'},202)
assert.equal((await ok('inbox/'+id,'GET',one)).messages.find(m=>m.id===textWhileFull).body,'Текст при заполненном хранилище')
console.log('CRM_MEDIA_PRIVATE_UPLOAD_DEDUP_RANGE_SCOPE_QUOTA_SHARED_DELETE_HISTORY_PASS')

// Multiple accounts and trusted adapter boundary. No real HTTP or customer data.
const requestForAdapter=new Request('https://local.invalid/synthetic')
const draftAccount={id:crypto.randomUUID(),revision:0,channel:'instagram',label:'Второй магазин',mode:'enabled'}
assert.equal((await call('channels','GET',one)).status,403)
assert.equal((await call('channels','POST',one,draftAccount)).status,403)
await ok('channels','POST',admin,draftAccount)
await ok('channels','POST',admin,draftAccount)
assert.equal((await ok('channels')).accounts.find(a=>a.id===draftAccount.id).state,'disconnected')
assert.equal((await ok('channels','PATCH',admin,{...draftAccount,revision:1,mode:'archived'})).revision,2)
assert.ok(!(await ok('inbox')).accounts.some(a=>a.id===draftAccount.id))
assert.equal((await call('channels','PATCH',admin,{...draftAccount,revision:1,label:'Старое'})).status,409)
const account={id:'account-b',revision:0,channel:'instagram',label:'Магазин',mode:'paused'}
const event={type:'message',message:{...base,eventId:'insta',messageId:'insta',body:'Новая заявка'}}
const adapter={channel:'instagram',verifyAndDecode:async()=>({externalAccountId:'external-b',events:[event]}),send:async()=>({kind:'failed',reason:'recipient'})}
const receive=a=>receiveChannelEvents(db,account.id,a,requestForAdapter)
await assert.rejects(()=>receive({...adapter,verifyAndDecode:async()=>null}))
await assert.rejects(()=>receive({...adapter,verifyAndDecode:async()=>({externalAccountId:'external-a',events:[event]})}))
await assert.rejects(()=>receive({...adapter,channel:'whatsapp'}))
await assert.rejects(()=>dispatchNext(db,draftAccount.id,adapter))
await ok('channels','PATCH',admin,account)
await assert.rejects(()=>receive(adapter))
assert.equal((await ok('inbox/'+separate.conversationId)).conversation.accountState,'disconnected')
await ok('channels','PATCH',admin,{...account,revision:1,mode:'enabled'})
await receive(adapter);await receive(adapter)
assert.equal((await ok('inbox?account=account-b')).conversations.length,1)
const cid=separate.conversationId
assert.equal((await ok('inbox/'+cid)).messages.filter(x=>x.body==='Новая заявка').length,1)
if(!(await ok('inbox/'+cid)).conversation.leadId)await ok('inbox/'+cid+'/lead','POST',admin,{leadId:otherLead})
const sendTest=async()=>{const uid=crypto.randomUUID();await ok('inbox/'+cid+'/messages','POST',two,{id:uid,body:'Синтетический ответ'},202);return uid}
const retryId=await sendTest()
await dispatchNext(db,account.id,adapter)
const issues=await ok('channels?account=account-b')
assert.equal(issues.issues[0].reason,'Адресат недоступен')
assert.equal(issues.accounts.find(a=>a.id===account.id).failed,1)
assert.equal(JSON.stringify(issues).includes('external-b'),false)
const pathRetry='inbox/'+cid+'/retry',attempt={id:retryId,attempts:1}
assert.equal((await call(pathRetry,'POST',one,attempt)).status,404)
sql.exec("INSERT INTO crm_manager_permissions VALUES(12,15,1,20,'Админ','now')")
assert.equal((await call(pathRetry,'POST',two,attempt)).status,403)
sql.exec('UPDATE crm_manager_permissions SET mask=31 WHERE user_id=12')
await ok('channels','PATCH',admin,{...account,revision:2})
assert.equal((await call(pathRetry,'POST',two,attempt)).status,409)
await ok('channels','PATCH',admin,{...account,revision:3,mode:'enabled'})
await ok(pathRetry,'POST',two,attempt,202)
assert.equal((await call(pathRetry,'POST',two,attempt)).status,409)
assert.equal(sql.prepare('SELECT count(*) AS n FROM crm_retry_events').get().n,1)
let sentId=''
await dispatchNext(db,account.id,{...adapter,send:async job=>{sentId=job.id;return {kind:'accepted',externalMessageId:'verified-1'}}})
assert.equal(sentId,retryId)
const receipt={type:'receipt',receipt:{eventId:'receipt-1',messageId:'verified-1',status:'delivered',occurredAt:new Date().toISOString()}}
await receive({...adapter,verifyAndDecode:async()=>({externalAccountId:'external-b',events:[receipt]})})
assert.equal((await ok('inbox/'+cid)).messages.find(x=>x.id===retryId).status,'delivered')
const unknown=await sendTest()
await dispatchNext(db,account.id,{...adapter,send:async()=>{throw Error('PRIVATE_PAYLOAD')}})
assert.equal((await call(pathRetry,'POST',admin,{id:unknown,attempts:1})).status,409)
assert.equal((await ok('channels?check=1','POST')).issues.some(i=>i.id===unknown&&i.status==='uncertain'),true)
assert.equal(JSON.stringify(await ok('channels')).includes('PRIVATE_PAYLOAD'),false)
const expired=await sendTest()
await claimCrmOutbox(db,account.id)
sql.prepare("UPDATE crm_outbox SET lease_until='2000-01-01T00:00:00Z' WHERE message_id=?").run(expired)
assert.ok((await ok('channels?check=1','POST')).issues.some(i=>i.id===expired&&i.status==='uncertain'))
const waitingMsg=await sendTest(),laterMsg=await sendTest()
await dispatchNext(db,account.id,{...adapter,send:async()=>({kind:'retry',reason:'rate'})})
assert.equal(await claimCrmOutbox(db,account.id),null)
sql.prepare("UPDATE crm_outbox SET retry_at='2000-01-01T00:00:00Z' WHERE message_id=?").run(waitingMsg)
const retriedJob=await claimCrmOutbox(db,account.id)
assert.equal(retriedJob.id,waitingMsg)
assert.equal(await claimCrmOutbox(db,account.id),null)
await settleCrmOutbox(db,retriedJob,{kind:'accepted',externalMessageId:'recovered'})
assert.equal((await claimCrmOutbox(db,account.id)).id,laterMsg)
console.log('CRM_CHANNELS_ADAPTER_PAUSE_ACCESS_RETRY_UNKNOWN_PASS')

sql.prepare("UPDATE crm_channel_accounts SET state='disconnected' WHERE id='account-a'").run()
assert.equal((await call('inbox/'+id+'/messages','POST',one,{id:crypto.randomUUID(),body:'Нет канала'})).status,409)
assert.equal((await ok('inbox/'+id,'GET',one)).conversation.accountState,'disconnected')
sql.prepare('UPDATE crm_leads SET owner_user_id=12 WHERE id=?').run(leadId)
assert.equal((await call('inbox/'+id,'GET',one)).status,404);assert.equal((await ok('inbox/'+id,'GET',two)).conversation.leadId,leadId)
assert.equal(count('orders'),1);assert.equal(count('crm_leads'),2)
console.log('CRM_INBOX_SQLITE_SCOPE_UNREAD_IDEMPOTENCY_PROVIDER_ECHO_OUTBOX_RETRY_PASS')

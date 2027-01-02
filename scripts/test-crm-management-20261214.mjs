import {automationFixture} from './crm-automation-fixture.mjs'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleCrmRoute} from '../worker/domains/crm.ts'
import {ingestCrmMessage} from '../worker/domains/crm-inbox-storage.ts'
import {crmTaskToday} from '../shared/crm-tasks.ts'
const sql=new DatabaseSync(':memory:')
sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE managers(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE app_users(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,role TEXT,manager_id INTEGER,is_active INTEGER); INSERT INTO managers VALUES(1,'Менеджер',1),(2,'Менеджер',1),(3,'Завсклад',1); INSERT INTO app_users VALUES(11,'one','А','manager',1,1),(12,'two','Б','manager',2,1),(13,'stock','Склад','manager',3,1),(20,'admin','Админ','admin',NULL,1); CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1);")
for(const f of ['0155_crm_foundation.sql','0156_crm_order_links.sql','0157_crm_inbox.sql','0158_crm_media.sql','0159_crm_tasks.sql','0160_crm_pipeline_settings.sql','0161_crm_management.sql','0161_crm_management.sql'])sql.exec(readFileSync('migrations/'+f,'utf8'))
sql.exec(readFileSync('migrations/0166_crm_positions.sql','utf8'))
sql.exec(readFileSync('migrations/0167_crm_details.sql','utf8'))
automationFixture(sql)
function stmt(q,args=[]){return {bind(...v){return stmt(q,v)},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}}}}}
const db={prepare:q=>stmt(q),async batch(ss){sql.exec('SAVEPOINT t');try{const r=[];for(const s of ss)r.push(await s.run());sql.exec('RELEASE t');return r}catch(e){sql.exec('ROLLBACK TO t; RELEASE t');throw e}}}
const admin={id:20,role:'admin',login:'admin',displayName:'Админ'},one={id:11,role:'manager',managerId:1,employeeRole:'Менеджер',login:'one',displayName:'А'},two={...one,id:12,managerId:2,login:'two'},stock={...one,id:13,managerId:3,employeeRole:'Завсклад'}
const call=async(path,method='GET',user=admin,body)=>{const r=await handleCrmRoute(db,new Request('https://local.invalid/api/crm/'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),user);return {status:r.status,data:await r.json()}}
const ok=async(path,method='GET',user=admin,body)=>{const r=await call(path,method,user,body);assert.equal(r.status,200,JSON.stringify(r.data));return r.data}
const id=crypto.randomUUID(),other=crypto.randomUUID(),waiting=crypto.randomUUID(),task=crypto.randomUUID(),today=crmTaskToday()
assert.equal((await call('permissions','GET',one)).status,403)
assert.equal((await call('permissions/me','GET',stock)).status,403)
assert.equal((await call('notifications','GET',null)).status,401)
assert.deepEqual((await ok('permissions')).managers.map(x=>x.id).sort(),[11,12])
assert.equal((await ok('permissions/me','GET',one)).mask,31)
await ok('leads','POST',admin,{id,name:'Клиент A',ownerId:11,dueDate:today,nextAction:'Позвонить'})
await ok('leads','POST',admin,{id:other,name:'Клиент B',ownerId:12})
await ok('leads','POST',admin,{id:waiting,name:'Очередь'})
await ok('tasks','POST',one,{id:task,leadId:id,title:'Проверить размер',dueDate:'2020-01-01'})
let alerts=await ok('notifications','GET',one)
assert.deepEqual(new Set(alerts.items.map(n=>n.kind)),new Set(['task','contact','assignment']))
assert.equal(alerts.unread,3)
const taskKey=alerts.items.find(n=>n.kind==='task').key
await ok('notifications/read','POST',two,{keys:[taskKey]})
assert.equal(sql.prepare('SELECT COUNT(*) n FROM crm_notification_reads').get().n,0)
await ok('notifications/read','POST',one,{keys:[taskKey]})
await ok('notifications/read','POST',one,{keys:[taskKey]})
assert.equal((await ok('notifications','GET',one)).unread,2)
assert.equal((await ok('notifications','GET',admin)).items.find(n=>n.key===taskKey).read,false)
assert.ok((await ok('notifications','GET',admin)).items.some(n=>n.kind==='distribution'&&n.leadId===waiting))
await ok('tasks/'+task,'PATCH',one,{revision:1,state:'done'})
assert.ok(!(await ok('notifications','GET',one)).items.some(n=>n.kind==='task'))
await ok('tasks/'+task,'PATCH',one,{revision:2,state:'open'})
assert.equal((await ok('notifications','GET',one)).items.find(n=>n.kind==='task').read,false)
sql.exec("INSERT INTO crm_channel_accounts(id,channel,label,external_account_id,state) VALUES('account','whatsapp','Тест','ext','connected')")
const msg=await ingestCrmMessage(db,{accountId:'account',eventId:'e1',threadId:'t1',contactId:'p1',contactName:'Клиент A',messageId:'m1',direction:'in',body:'Привет',kind:'text',occurredAt:new Date().toISOString()})
await ok('inbox/'+msg.conversationId+'/lead','POST',admin,{leadId:id})
assert.ok((await ok('notifications','GET',one)).items.some(n=>n.kind==='message'))
assert.ok(!(await ok('notifications','GET',two)).items.some(n=>n.conversationId===msg.conversationId))
const thread=await ok('inbox/'+msg.conversationId,'GET',one)
await ok('inbox/'+msg.conversationId+'/read','POST',one,{throughSeq:thread.messages[0].seq})
assert.ok(!(await ok('notifications','GET',one)).items.some(n=>n.kind==='message'))
assert.equal((await call('permissions','PATCH',one,{id:11,mask:0,revision:0})).status,403)
assert.equal((await call('permissions','PATCH',admin,{id:13,mask:0,revision:0})).status,404)
assert.equal((await call('permissions','PATCH',admin,{id:11,mask:32,revision:0})).status,400)
assert.equal((await ok('permissions','PATCH',admin,{id:11,mask:0,revision:0})).manager.revision,1)
assert.equal((await call('permissions','PATCH',admin,{id:11,mask:31,revision:0})).status,409)
assert.equal((await call('bulk','PATCH',one,{items:[{id,revision:1}],action:'tags',tags:['A']})).status,403)
assert.equal((await ok('permissions/me','GET',one)).mask,0)
for(const [path,method,body] of [['leads','POST',{id:crypto.randomUUID(),name:'X'}],['leads/'+id,'PATCH',{revision:1,stage:'working'}],['leads/'+id+'/notes','POST',{id:crypto.randomUUID(),body:'X'}],['tasks','POST',{id:crypto.randomUUID(),leadId:id,title:'X',dueDate:today}],['tasks/'+task,'PATCH',{revision:3,state:'done'}],['inbox/'+msg.conversationId+'/messages','POST',{id:crypto.randomUUID(),body:'X'}],['media/upload','PUT',{}]])assert.equal((await call(path,method,one,body)).status,403,path)
assert.equal((await ok('leads/'+id,'GET',one)).lead.id,id)
await ok('notifications/read','POST',one,{keys:[(await ok('notifications','GET',one)).items[0].key]})
await ok('permissions','PATCH',admin,{id:11,mask:31,revision:1})
assert.equal(sql.prepare('SELECT COUNT(*) n FROM crm_permission_events').get().n,2)
assert.equal((await ok('permissions/me','GET',one)).mask,31)
await ok('distribution','PATCH',admin,{id,revision:1,ownerId:12})
assert.ok(!(await ok('notifications','GET',one)).items.some(n=>n.leadId===id))
assert.ok((await ok('notifications','GET',two)).items.some(n=>n.kind==='assignment'&&n.leadId===id))
assert.equal((await call('leads/'+id,'GET',one)).status,404)
sql.exec(readFileSync('migrations/0161_crm_management.sql','utf8'))
assert.equal(sql.prepare('SELECT COUNT(*) n FROM crm_permission_events').get().n,2)
assert.equal(sql.prepare('SELECT COUNT(*) n FROM orders').get().n,1)
console.log('CRM_MANAGEMENT_PERMISSIONS_AUDIT_SCOPE_NOTIFICATIONS_READ_TRANSFER_PASS')
assert.equal((await call('automation','GET',one)).status,403)
const settings=await ok('automation')
assert.equal(settings.rules.mode,'manual')
const config={...settings.rules,mode:'round',members:[11,12],accounts:['account'],managerMinutes:15,adminMinutes:30,tasks:[{stage:'working',title:'Позвонить',days:1}]}
const saveRules=(rules,revision)=>ok('automation','PATCH',admin,{revision,rules})
assert.equal((await call('automation','PATCH',one,{revision:0,rules:config})).status,403)
assert.equal((await call('automation','PATCH',admin,{revision:0,rules:{...config,members:[13]}})).status,400)
assert.equal((await saveRules(config,0)).revision,1)
assert.equal((await saveRules(config,0)).revision,1)
assert.equal((await call('automation','PATCH',admin,{revision:0,rules:settings.rules})).status,409)
const createAuto=async(extra={})=>(await ok('leads','POST',admin,{id:crypto.randomUUID(),name:'Доставка',autoRoute:true,...extra})).lead
const first=await createAuto()
assert.equal(first.ownerId,11)
assert.equal((await createAuto({id:first.id})).ownerId,11)
assert.equal((await createAuto({ownerId:11})).ownerId,11)
assert.equal((await createAuto({autoRoute:false})).ownerId,null)
assert.equal((await createAuto()).ownerId,12)
assert.equal((await createAuto()).ownerId,11)
const moved=(await ok('leads/'+first.id,'PATCH',one,{revision:first.revision,stage:'working'})).lead
await ok('leads/'+first.id,'PATCH',one,{revision:moved.revision,subject:'Срочно'})
assert.equal(sql.prepare('SELECT count(*) n FROM crm_tasks WHERE lead_id=?').get(first.id).n,1)
await saveRules({...config,schedule:true},1)
assert.equal((await createAuto()).ownerId,null)
sql.exec("INSERT INTO team_timesheet VALUES(1,date('now','+5 hours'),NULL),(2,date('now','+5 hours'),NULL); INSERT INTO team_attendance_marks VALUES(2,date('now','+5 hours'),'absent',NULL)")
assert.equal((await createAuto()).ownerId,11)
sql.exec("UPDATE team_timesheet SET work_until='00:00'")
assert.equal((await createAuto()).ownerId,null)
await saveRules({...config,mode:'load'},2)
for(let n=0;n<4;n++)await createAuto({ownerId:11})
assert.equal((await createAuto()).ownerId,12)
const event={accountId:'account',eventId:'in-1',threadId:'conversation',contactId:'contact',contactName:'Имя',messageId:'in-1',direction:'in',body:'Здравствуйте',kind:'text',occurredAt:new Date(Date.now()-20*60000).toISOString()}
const conv=(await ingestCrmMessage(db,event)).conversationId
const linked=cid=>sql.prepare('SELECT lead_id FROM crm_conversations WHERE id=?').get(cid).lead_id
const routed=linked(conv)
assert.ok(routed)
assert.equal((await ok('leads/'+routed)).lead.ownerId,12)
const logCount=()=>sql.prepare('SELECT count(*) n FROM crm_routing_log').get().n
const beforeAuto=logCount()
await ingestCrmMessage(db,event)
const again=await ingestCrmMessage(db,{...event,eventId:'in-2',threadId:'next',messageId:'in-2'})
assert.equal(linked(again.conversationId),routed)
assert.equal(logCount(),beforeAuto)
const waitingFor=async user=>(await ok('notifications','GET',user)).items.find(n=>n.kind==='waiting'&&n.conversationId===conv)
assert.ok(await waitingFor(two))
assert.ok(!await waitingFor(one))
assert.ok(!await waitingFor(admin))
sql.prepare("UPDATE crm_messages SET occurred_at=? WHERE conversation_id=?").run(new Date(Date.now()-40*60000).toISOString(),conv)
assert.ok(await waitingFor(admin))
assert.equal((await call('inbox/'+conv+'/messages','POST',two,{id:crypto.randomUUID(),body:'Ответ'})).status,202)
assert.ok(await waitingFor(two))
await ingestCrmMessage(db,{...event,eventId:'out',messageId:'out',direction:'out',occurredAt:new Date().toISOString()})
assert.ok(!await waitingFor(two))
assert.ok(!await waitingFor(admin))
console.log('CRM_RULES_ROTATION_WORKLOAD_SHIFTS_STAGE_TASKS_INBOUND_TIMERS_PASS')
const secondId='p_'+'2'.repeat(32)
const cfg=(await ok('pipeline')).config
const otherPipeline={...cfg.pipelines[0],id:secondId,name:'Вторая'}
await ok('pipeline','PATCH',admin,{revision:cfg.revision,pipelines:[...cfg.pipelines,otherPipeline]})
const otherRules='automation?pipeline='+secondId
assert.equal((await call(otherRules,'PATCH',admin,{revision:0,rules:config})).status,400)
await ok(otherRules,'PATCH',admin,{revision:0,rules:{...config,members:[12],accounts:[]}})
assert.equal((await createAuto({pipelineId:secondId})).ownerId,12)
await ok('permissions','PATCH',admin,{id:12,mask:15,revision:0})
assert.equal((await createAuto({pipelineId:secondId})).ownerId,null)
assert.equal((await createAuto()).ownerId,11)
assert.equal((await createAuto({ownerId:12})).ownerId,12)
assert.equal(sql.prepare('SELECT count(*) n FROM crm_rule_history').get().n,4)
console.log('CRM_RULES_CHANNEL_EXCLUSIVITY_SEPARATE_PIPELINES_PERMISSIONS_PASS')

sql.exec("CREATE TABLE customers(id INTEGER PRIMARY KEY,phone_normalized TEXT,is_active INTEGER); INSERT INTO customers VALUES(31,'77000000001',1),(32,'77000000002',1)")
const bulkA=crypto.randomUUID(),bulkB=crypto.randomUUID()
for(const key of [bulkA,bulkB])await ok('leads','POST',admin,{id:key,name:'Тест',phone:'+7 (700) 000-00-01',ownerId:key===bulkA?11:12,details:{tags:['старый'],fields:[['Поле','Текст']]}})
const items=[bulkA,bulkB].map(id=>({id,revision:1}))
const batch={items,action:'tags',tags:['#VIP','vip']}
assert.equal((await call('bulk','PATCH',one,batch)).status,409)
assert.equal((await call('bulk','PATCH',one,{...batch,action:'owner',ownerId:11})).status,403)
assert.equal((await call('bulk','PATCH',admin,{...batch,action:'archive'})).status,400)
assert.equal((await call('bulk','PATCH',admin,{...batch,items:[items[0],items[0]]})).status,400)
assert.equal((await ok('bulk','PATCH',admin,batch)).changed,2)
assert.deepEqual((await ok('leads/'+bulkA)).lead.details,{tags:['старый','VIP'],fields:[['Поле','Текст']]})
assert.equal((await ok('leads?tag=vip')).leads.filter(x=>items.some(i=>i.id===x.id)).length,2)
items[0].revision=2
assert.equal((await call('bulk','PATCH',admin,{items,action:'stage',stage:'offer'})).status,409)
assert.equal((await ok('leads/'+bulkA)).lead.stage,'new')
items[1].revision=2
assert.equal((await ok('bulk','PATCH',admin,{items,action:'owner',ownerId:11})).changed,1)
items[1].revision++
assert.equal((await call('bulk','PATCH',one,{items,action:'stage',stage:'lost'})).status,400)
assert.equal((await ok('bulk','PATCH',one,{items,action:'stage',stage:'won'})).changed,2)
items.forEach(i=>i.revision++)
await ok('bulk','PATCH',admin,{items,action:'archive'})
assert.equal((await ok('leads?status=archived')).total,2)
assert(!(await ok('leads?status=all')).leads.some(x=>x.id===bulkA))
items.forEach(i=>i.revision++)
await ok('bulk','PATCH',admin,{items,action:'restore'})
assert.equal((await ok('leads?status=archived')).total,0)
assert.equal((await ok('leads/'+bulkA)).lead.stage,'won')
const profile='customers/31'
assert.equal((await ok(profile,'GET',one)).items.length,2)
assert.equal((await ok(profile,'GET',two)).items.length,0)
assert.equal((await call(profile+'?q=','GET',one)).status,403)
sql.exec("INSERT INTO crm_channel_accounts VALUES('ig','instagram','Direct','profile-ig','connected')")
for(const account of ['account','ig']){
 const thread=await ingestCrmMessage(db,{accountId:account,eventId:'client',threadId:'client',contactId:'client',contactName:'Покупатель',messageId:'client',direction:'in',body:'Тест',kind:'text',occurredAt:new Date().toISOString()})
 sql.prepare('UPDATE crm_conversations SET lead_id=? WHERE id=?').run(bulkA,thread.conversationId)
}
const choices=(await ok(profile+'?q=ПОКУПАТЕЛЬ')).items
assert.equal(choices.length,2)
for(const {contactId} of choices){
 const link={action:'link',contactId}
 assert.equal((await call(profile,'PATCH',one,link)).status,403)
 assert.equal((await call('customers/32','PATCH',admin,link)).status,409)
 await ok(profile,'PATCH',admin,link)
 assert.equal((await call(profile,'PATCH',admin,link)).status,409)
}
assert.equal((await ok(profile,'GET',one)).items.filter(x=>x.threadId).length,2)
assert.equal((await ok(profile,'GET',two)).items.length,0)
const linkedContacts=(await ok(profile)).items.filter(x=>x.linkId)
assert.equal(linkedContacts.length,2)
for(const {linkId,contactId} of linkedContacts){
 await ok(profile,'PATCH',admin,{action:'unlink',linkId,contactId})
 assert.equal((await call(profile,'PATCH',admin,{action:'unlink',linkId,contactId})).status,409)
}
assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM crm_customer_log').get().n,4)
assert.equal((await ok(profile)).items.filter(x=>x.threadId).length,2)
console.log('CRM_BULK_ARCHIVE_RESTORE_SCOPE_HISTORY_CONTACTS_PASS')

// Opt-in flows. Repeated delivery receipts and edits must not run the move twice.
const advanced={...config,members:[11],replyStage:'contacted',orderStage:'won',
 limits:[{stage:'contacted',hours:2}],tasks:[{stage:'new',title:'Первичный контакт',days:0},{stage:'contacted',title:'Замеры',days:1}]}
const revision=(await ok('automation')).revision
for(const patch of [{limits:[{stage:'won',hours:1}]},{limits:[{stage:'working',hours:0}]},{replyStage:'won'},{orderStage:'lost'},{limits:[...advanced.limits,...advanced.limits]}]){
 assert.equal((await call('automation','PATCH',admin,{rules:{...advanced,...patch},revision})).status,400)
}
const advancedSaved=await saveRules(advanced,revision)
assert.equal(advancedSaved.rules.replyStage,'contacted')
assert.equal((await saveRules(advanced,revision)).revision,advancedSaved.revision)
const leadEvent={...event,eventId:'initial',threadId:'initial',messageId:'initial',contactId:'initial'}
const conversation=(await ingestCrmMessage(db,leadEvent)).conversationId
const deal=linked(conversation)
const getDeal=async()=> (await ok('leads/'+deal)).lead
const listTasks=()=>sql.prepare("SELECT title FROM crm_tasks WHERE lead_id=? ORDER BY rowid").all(deal).map(t=>t.title)
assert.deepEqual(listTasks(),['Первичный контакт'])
assert.equal((await getDeal()).ownerId,11)
const messageId=crypto.randomUUID()
assert.equal((await call('inbox/'+conversation+'/messages','POST',one,{id:messageId,body:'Добрый день'})).status,202)
const confirmReply=sql.prepare('UPDATE crm_messages SET status=? WHERE id=?')
confirmReply.run('failed',messageId)
assert.equal((await getDeal()).stage,'new')
confirmReply.run('sent',messageId)
const contacted=await getDeal()
assert.equal(contacted.stage,'contacted')
confirmReply.run('delivered',messageId)
confirmReply.run('read',messageId)
assert.equal((await getDeal()).revision,contacted.revision)
assert.deepEqual(listTasks(),['Первичный контакт','Замеры'])
const stalled=async user=>(await ok('notifications','GET',user)).items.find(n=>n.kind==='stalled'&&n.leadId===deal)
assert.ok(!await stalled(one))
sql.prepare("UPDATE crm_events SET created_at=? WHERE lead_id=? AND to_stage='contacted'").run(new Date(Date.now()-3*3600000).toISOString(),deal)
const alert=await stalled(one)
assert.ok(alert&&await stalled(admin))
assert.ok(!await stalled(two))
await ok('notifications/read','POST',one,{keys:[alert.key]})
await ok('leads/'+deal,'PATCH',one,{revision:contacted.revision,subject:'Замеры'})
assert.equal((await stalled(one)).read,true)
const linkOrder=sql.prepare("INSERT INTO crm_order_links VALUES(?,?,?,31,11,?)")
linkOrder.run(400,'R400',deal,new Date().toISOString())
assert.equal((await getDeal()).stage,'won')
assert.ok(!await stalled(one))
assert.equal(sql.prepare('SELECT count(*) n FROM crm_progress_log WHERE lead_id=?').get(deal).n,2)
const reopen=await ok('leads/'+deal,'PATCH',one,{revision:(await getDeal()).revision,stage:'new'})
linkOrder.run(401,'R401',deal,new Date().toISOString())
assert.equal((await getDeal()).revision,reopen.lead.revision)
await ingestCrmMessage(db,{...leadEvent,eventId:'repeat',messageId:'repeat',direction:'out',occurredAt:new Date().toISOString()})
assert.equal((await getDeal()).stage,'new')
const another=(await ingestCrmMessage(db,{...leadEvent,eventId:'fresh',messageId:'fresh',threadId:'fresh',contactId:'fresh'})).conversationId
await ingestCrmMessage(db,{...leadEvent,eventId:'outside',messageId:'outside',threadId:'fresh',contactId:'fresh',direction:'out',occurredAt:new Date().toISOString()})
assert.equal((await ok('leads/'+linked(another))).lead.stage,'contacted')
console.log('CRM_PROGRESS_TASK_REPLY_ORDER_STALLED_REPEAT_PASS')

const customStep='s_'+'7'.repeat(32)
const beforeConfig=(await ok('pipeline')).config
const mainFlow=beforeConfig.pipelines[0]
const steps=[...mainFlow.stages]
steps.splice(2,0,[customStep,'Подбор'])
const setSteps=(revision,hidden)=>ok('pipeline','PATCH',admin,{revision,pipelines:[{...mainFlow,stages:steps,hidden},...beforeConfig.pipelines.slice(1)]})
const customFlow=(await setSteps(beforeConfig.revision,[])).config
const configured=await saveRules({...advanced,orderStage:customStep},advancedSaved.revision)
const place=async(i,stage='new')=>{
 const lead=await createAuto({ownerId:11})
 if(stage!=='new')await ok('leads/'+lead.id,'PATCH',one,{revision:lead.revision,stage})
 linkOrder.run(i,'R'+i,lead.id,new Date().toISOString())
 return (await ok('leads/'+lead.id)).lead.stage
}
assert.equal(await place(406,'working'),customStep)
assert.equal(await place(407,'offer'),'offer')
assert.equal(await place(408,'won'),'won')
const hiddenFlow=(await setSteps(customFlow.revision,[customStep])).config
assert.equal(await place(409),'new')
await setSteps(hiddenFlow.revision,[])
const oldClient={...config,members:[11]}
delete oldClient.orderStage;delete oldClient.replyStage;delete oldClient.limits
assert.equal((await saveRules(oldClient,configured.revision)).rules.orderStage,customStep)
console.log('CRM_PROGRESS_HIDDEN_FORWARD_CUSTOM_OLD_CLIENT_PASS')

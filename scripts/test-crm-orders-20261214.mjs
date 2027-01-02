// Real Worker + exact Branch2 migrations; disposable SQLite. No Cloudflare access.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import path from 'node:path'
import worker from '../worker/index.ts'

const sqlite=new DatabaseSync(':memory:')
sqlite.exec('PRAGMA foreign_keys=ON')
const migrations=readdirSync('migrations').filter(x=>/^\d+.*\.sql$/.test(x)).sort()
assert(migrations.length>=110)
for(const file of migrations)sqlite.exec(readFileSync(path.join('migrations',file),'utf8'))
// Existing known Main schema gap; test-only compatibility, never applied to Main D1.
if(!sqlite.prepare("SELECT 1 FROM pragma_table_info('orders') WHERE name='manager_snapshot_name'").get())
 sqlite.exec('ALTER TABLE orders ADD COLUMN manager_snapshot_name TEXT')
if(!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='order_manager_audit'").get())
 sqlite.exec(`CREATE TABLE order_manager_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, external_id TEXT,
  previous_manager_id INTEGER, previous_manager_name TEXT, new_manager_id INTEGER,
  new_manager_name TEXT, action TEXT, source TEXT, actor_role TEXT, actor_label TEXT,
  details TEXT, created_at TEXT
 )`) // #648 fresh-schema gap: TEST ONLY, never applied to active D1

let failCrmLinkOnce=false
let stolenLeaseBeforeOrderBatch = ''
let stolenLeaseBeforeItemBatch = ''
let failEditCompletionOnce = ''
let failEditActivityBatchOnce = ''
function prepared(sql,params=[]){
 const st=sqlite.prepare(sql)
 return {
  sqlText:sql,
  bind(...args){return prepared(sql,args)},
  async first(key){const row=st.get(...params)??null;return typeof key==='string'?row?.[key]??null:row},
  async all(){return {success:true,results:st.all(...params)}},
  async run(){
    if(failCrmLinkOnce&&sql.includes('INSERT INTO crm_order_links')){failCrmLinkOnce=false;throw new Error('injected CRM link write failure')}
    if(failEditCompletionOnce && sql.includes("SET status = 'completed'") && params[3]===failEditCompletionOnce){
     failEditCompletionOnce=''
     throw new Error('injected lost-response before edit finalization')
    }
    const out=st.columns().length?{changes:0,lastInsertRowid:0}:st.run(...params);return{success:true,meta:{changes:out.changes||0,last_row_id:Number(out.lastInsertRowid||0)}}},
 }
}
const DB={
 prepare:sql=>prepared(sql),
 async batch(statements){
  // Inject a stolen lease immediately before the real order-header D1 batch.
  if(stolenLeaseBeforeOrderBatch && statements.some(stmt=>stmt.sqlText?.includes('INSERT INTO orders ('))
    && statements.some(stmt=>stmt.sqlText?.includes('UPDATE critical_operations'))){
   const requestId=stolenLeaseBeforeOrderBatch
   stolenLeaseBeforeOrderBatch=''
   const stolen=sqlite.prepare("UPDATE critical_operations SET lease_token=?, lease_until_ms=? WHERE request_id=? AND status='started' AND step='validated'")
     .run('another-request-owns-the-lease',Date.now()+90000,requestId)
   assert.equal(stolen.changes,1,'Fault injection must steal precisely the validated request lease')
  }
  if(stolenLeaseBeforeItemBatch && statements.some(stmt=>stmt.sqlText?.includes('INSERT INTO order_items ('))
    && statements.some(stmt=>stmt.sqlText?.includes('INSERT INTO critical_operation_entities'))){
   const requestId=stolenLeaseBeforeItemBatch
   stolenLeaseBeforeItemBatch=''
   const stolen=sqlite.prepare("UPDATE critical_operations SET lease_token=?, lease_until_ms=? WHERE request_id=? AND status='started' AND step='order_created'")
     .run('another-request-owns-item-lease',Date.now()+90000,requestId)
   assert.equal(stolen.changes,1,'Fault injection must steal the current item-stage lease')
  }
  if(failEditActivityBatchOnce && statements.some(stmt=>stmt.sqlText?.includes('INSERT INTO activity_log ('))){
   const requestId=failEditActivityBatchOnce
   failEditActivityBatchOnce=''
   const state=sqlite.prepare("SELECT step,status FROM critical_operations WHERE request_id=?").get(requestId)
   assert.equal(state?.step,'shipping_committed','Audit injection must run after business edit')
   assert.equal(state?.status,'started','Audit injection must run before completion')
   throw new Error('injected temporary failure between manager and activity evidence')
  }
  sqlite.exec('SAVEPOINT resolver_http')
  try {const r=[];for(const stmt of statements)r.push(await stmt.run());sqlite.exec('RELEASE resolver_http');return r}
  catch(e){sqlite.exec('ROLLBACK TO SAVEPOINT resolver_http');sqlite.exec('RELEASE resolver_http');throw e}
 },
 async exec(sql){sqlite.exec(sql);return{count:1,duration:0}},
}
const env={DB,ADMIN_MODE_LOGIN:'admin',ADMIN_MODE_PASSWORD:'synthetic-resolver-password-2026'}
let cookie=''
async function api(route,method='GET',body,expected=200){
 const res=await worker.fetch(new Request('https://local-only.invalid'+route,{
  method,headers:{...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 }),env)
 const data=await res.json()
 assert.equal(res.status,expected,method+' '+route+': '+JSON.stringify(data))
 return {res,data}
}

try{
 await api('/api/crm/leads','GET',undefined,401)
 const setup=await api('/api/auth/setup','POST',{login:'crm-test-admin',password:'synthetic-actor-password-2026',bootstrapLogin:'admin',bootstrapPassword:env.ADMIN_MODE_PASSWORD,displayName:'CRM fixture'},201)
 cookie=(setup.res.headers.get('set-cookie')||'').split(';')[0];assert(cookie.startsWith('orders_session='))
 const leadId=crypto.randomUUID(),unknownId=crypto.randomUUID()
 const leadInput={id:leadId,name:'CRM test buyer',phone:'+7 (701) 999-00-00',source:'instagram',subject:'Уточнить товар'}
 await api('/api/crm/leads','POST',leadInput,200)
 await api('/api/crm/leads','POST',{...leadInput,id:unknownId,phone:'@buyer1234567890'},200)
 const name='CRM LINK HTTP FIXTURE'
 const product=await api('/api/catalog/products','POST',{name,category:'adult',genderScope:'female'},201)
 const variant=await api('/api/catalog/variants','POST',{productId:Number(product.data.id),category:'adult',gender:'ЖЕН',color:'ЧЕРНЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',sizeLabel:'46'},201)
 const manager=sqlite.prepare('SELECT id FROM managers WHERE is_active=1 ORDER BY id LIMIT 1').get();assert(manager?.id>0)
 const payload=(suffix)=>({requestId:'crm-orders-'+suffix,orderDate:'2026-12-14',managerId:manager.id,customerPhone:'77019990000',customerName:'CRM test buyer',city:'АЛМАТЫ',pricingMode:'itemized_v1',workshopStatus:'ready',orderStatus:'active',items:[{productName:name,audienceType:'ВЗРОСЛЫЙ',gender:'ЖЕН',color:'ЧЕРНЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',size:'46',sourceType:'warehouse',quantity:1,unitPrice:10000,catalogPriceSnapshot:null}],payments:[]})
 const counts=()=>sqlite.prepare('SELECT (SELECT COUNT(*) FROM orders) AS orders,(SELECT COUNT(*) FROM order_items) AS items,(SELECT COUNT(*) FROM inventory_reservations) AS reserves,(SELECT COUNT(*) FROM crm_order_links) AS links,(SELECT COUNT(*) FROM customers) AS customers').get()
 const baseline=counts()
 const empty=(await api('/api/crm/leads/'+leadId+'/customer')).data;assert.equal(empty.customer,null);assert.deepEqual(empty.linkedOrders,[])
 await api('/api/orders','POST',{...payload('mismatch'),crmLeadId:leadId,customerPhone:'77019990001'},400)
 await api('/api/orders','POST',{...payload('notfound'),crmLeadId:crypto.randomUUID()},400)
 await api('/api/orders','POST',{...payload('wholesale'),salesChannel:'wholesale',crmLeadId:leadId},400)
 assert.deepEqual({...counts()},{...baseline},'invalid CRM identity must not write an order, reservation, customer or link')
 const firstPayload={...payload('first'),crmLeadId:leadId}
 failCrmLinkOnce=true
 await api('/api/orders','POST',firstPayload,409)
 assert.equal(failCrmLinkOnce,false,'CRM link fault did not run')
 const interrupted=counts();assert.equal(interrupted.orders,baseline.orders+1);assert.equal(interrupted.items,baseline.items+1);assert.equal(interrupted.reserves,baseline.reserves+1);assert.equal(interrupted.links,baseline.links)
 const created=(await api('/api/orders','POST',firstPayload,201)).data;assert(created.orderId>0)
 const saved=counts();assert.equal(saved.links,baseline.links+1);assert.equal(saved.orders,interrupted.orders);assert.equal(saved.reserves,interrupted.reserves)
 const replay=(await api('/api/orders','POST',firstPayload,201)).data;assert.equal(replay.orderId,created.orderId);assert.deepEqual({...counts()},{...saved})
 const detail=(await api('/api/crm/leads/'+leadId+'/customer')).data
 assert.equal(detail.linkedOrders.length,1);assert.equal(detail.linkedOrders[0].id,created.orderId);assert.equal(detail.linkedOrders[0].totalAmount,10000);assert.equal(detail.customer.client.phone,'77019990000');assert.equal(detail.customer.client.orderCount,1)
 assert.equal((await api('/api/crm/leads/'+leadId)).data.lead.stage,'new','creating order must not auto-close CRM deal')
 const plain=(await api('/api/orders','POST',payload('plain'),201)).data;assert(plain.orderId!==created.orderId);assert.equal(counts().links,saved.links,'ordinary ERP order must not inherit CRM association')
 const all=(await api('/api/crm/leads/'+leadId+'/customer')).data;assert.equal(all.customer.client.orderCount,2);assert.equal(all.linkedOrders.length,1)
 const second=(await api('/api/orders','POST',{...payload('second'),crmLeadId:leadId},201)).data;assert(second.orderId!==created.orderId);assert.equal((await api('/api/crm/leads/'+leadId+'/customer')).data.linkedOrders.length,2)
 const social=(await api('/api/crm/leads/'+unknownId+'/customer')).data;assert.equal(social.customer,null,'digits in a social handle must not identify a buyer')
 const profile='/api/crm/customers/'+detail.customer.client.id
 sqlite.exec("INSERT INTO crm_channel_accounts VALUES('ig','instagram','Direct','instagram-id','connected'); INSERT INTO crm_contacts VALUES('contact','Buyer','buyer','2027-01-02')")
 sqlite.prepare("INSERT INTO crm_conversations VALUES('thread','ig','direct','contact',?,'2027-01-02')").run(unknownId)
 await api(profile,'PATCH',{action:'link',contactId:'contact'})
 const activity=(await api(profile)).data.items
 assert.equal(activity.filter(x=>!x.threadId).length,2)
 assert.equal((await api('/api/crm/leads/'+unknownId+'/customer')).data.customer.client.id,detail.customer.client.id)
 const automation=(await api('/api/crm/automation')).data
 await api('/api/crm/automation','PATCH',{revision:automation.revision,rules:{...automation.rules,orderStage:'offer'}})
 const beforeMismatch=counts()
 await api('/api/orders','POST',{...payload('linked-mismatch'),crmLeadId:unknownId,customerPhone:'77019990002'},400)
 assert.deepEqual({...counts()},{...beforeMismatch})
 assert.equal((await api('/api/crm/leads/'+unknownId)).data.lead.stage,'new')
 await api(profile,'PATCH',{action:'unlink',contactId:'contact',linkId:activity.find(x=>x.threadId==='thread').linkId})
 assert.equal((await api('/api/crm/leads/'+unknownId+'/customer')).data.customer,null)
 await api('/api/orders','POST',{...payload('unknown-contact'),crmLeadId:unknownId,customerPhone:'77019990002',customerName:'New contact'},201)
 assert.equal((await api('/api/crm/leads/'+unknownId)).data.lead.stage,'offer')
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM crm_progress_log WHERE lead_id=?').get(unknownId).n,1)
 const linked=(await api('/api/crm/leads/'+unknownId+'/customer')).data;assert.equal(linked.customer.client.phone,'77019990002');assert.equal(linked.linkedOrders.length,1)
 const beforeWrong=counts();await api('/api/orders','POST',{...payload('wrong-buyer'),crmLeadId:unknownId,customerPhone:'77019990003'},400);assert.deepEqual({...counts()},{...beforeWrong})
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM crm_order_links WHERE order_id=?').get(created.orderId).n,1)
 console.log('CRM_ERP_REAL_HTTP_ORDER_LINK_CUSTOMER_HISTORY_RETRY_PASS')
}finally{sqlite.close()}

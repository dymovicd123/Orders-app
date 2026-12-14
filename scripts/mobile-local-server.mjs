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


import {createServer} from 'node:http'
import {existsSync} from 'node:fs'
function prepared(sql,params=[]){
 const st=sqlite.prepare(sql)
 return {
  bind(...args){return prepared(sql,args)},
  async first(key){const row=st.get(...params)??null;return typeof key==='string'?row?.[key]??null:row},
  async all(){return {success:true,results:st.all(...params)}},
  async run(){
   const result=st.run(...params)
   return {success:true,meta:{changes:result.changes,last_row_id:Number(result.lastInsertRowid)}}
  }
 }
}
const DB={
 prepare:sql=>prepared(sql),
 async batch(statements){
  sqlite.exec('SAVEPOINT batch')
  try {const r=[];for(const stmt of statements)r.push(await stmt.run());sqlite.exec('RELEASE batch');return r}
  catch(e){sqlite.exec('ROLLBACK TO batch');sqlite.exec('RELEASE batch');throw e}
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

 const setup=await api('/api/auth/setup','POST',{login:'crm-test-admin',password:'synthetic-actor-password-2026',bootstrapLogin:'admin',bootstrapPassword:env.ADMIN_MODE_PASSWORD,displayName:'CRM fixture'},201)
 cookie=(setup.res.headers.get('set-cookie')||'').split(';')[0];assert(cookie.startsWith('orders_session='))
 const leadId=crypto.randomUUID(),unknownId=crypto.randomUUID()
 const leadInput={id:leadId,name:'Айдана',phone:'+7 (701) 999-00-00',source:'instagram',subject:'Уточнить товар'}
 await api('/api/crm/leads','POST',leadInput,200)
 await api('/api/crm/leads','POST',{...leadInput,id:unknownId,phone:'@buyer1234567890'},200)
 const name='Жилет Асыл'
 const product=await api('/api/catalog/products','POST',{name,category:'adult',genderScope:'female'},201)
 const variant=await api('/api/catalog/variants','POST',{productId:Number(product.data.id),category:'adult',gender:'ЖЕН',color:'ЧЕРНЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',sizeLabel:'46'},201)
 const manager=sqlite.prepare('SELECT id FROM managers WHERE is_active=1 ORDER BY id LIMIT 1').get();assert(manager?.id>0)
 const payload=(suffix)=>({requestId:'crm-orders-'+suffix,orderDate:new Date(Date.now()+18000000).toISOString().slice(0,10),managerId:manager.id,customerPhone:'77019990000',customerName:'CRM test buyer',city:'АЛМАТЫ',pricingMode:'itemized_v1',workshopStatus:'ready',orderStatus:'active',items:[{productName:name,audienceType:'ВЗРОСЛЫЙ',gender:'ЖЕН',color:'ЧЕРНЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',size:'46',sourceType:'warehouse',quantity:1,unitPrice:10000,catalogPriceSnapshot:null}],payments:[]})

const password='synthetic-actor-password-2026'
for(const [login,role,label] of [['seller','manager','Менеджер'],['storekeeper','manager','Завсклад'],['analyst','manager','Аналитик'],['targeter','manager','Таргетолог']]){
 const managerId=login==='seller'?manager.id:Number(sqlite.prepare("INSERT INTO managers(name,role,is_active) VALUES(?,?,1)").run('Тест '+label,label).lastInsertRowid)
 await api('/api/auth/users','POST',{login,role,password,managerId,displayName:label},201)
}
sqlite.exec('UPDATE app_users SET must_change_password=0')
for (const [i,buyer] of ['Айдана','Аружан','Динара','Ерлан','Салтанат','Александра Николаевна','Мадина'].entries()){
 const p=payload(crypto.randomUUID())
 p.customerName=buyer
 p.customerPhone=String(77019990000+i)
 p.items[0].unitPrice=[18500,32500,12000,125000,15000,1735000,29000][i]
 await api('/api/orders','POST',p,201)
}
const directory=path.resolve(process.env.MOBILE_STATIC||'dist/client')
assert(existsSync(path.join(directory,'index.html')),directory)
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1')
  if(url.pathname.startsWith('/api/')){
   const parts=[]
   for await (const part of req)parts.push(part)
   const r=await worker.fetch(new Request('https://local-only.invalid'+url.pathname+url.search,{method:req.method,headers:req.headers,body:parts.length?Buffer.concat(parts):undefined}),env)
   for(const [key,value] of r.headers)res.setHeader(key,value)
   res.statusCode=r.status
   res.end(Buffer.from(await r.arrayBuffer()))
   return
  }
  const file=path.resolve(directory,'.'+(url.pathname==='/'?'/index.html':url.pathname))
  if(!file.startsWith(directory+path.sep)||!existsSync(file)){res.writeHead(404).end();return}
  res.setHeader('content-type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream')
  res.end(readFileSync(file))
 }catch(error){console.error(error);res.writeHead(500).end()}
})
server.listen(8798,'127.0.0.1',()=>console.log('Ready on loopback, ephemeral SQLite'))

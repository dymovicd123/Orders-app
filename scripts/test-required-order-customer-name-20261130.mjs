import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {upsertCustomerIdentityForOrderCreate} from '../worker/domains/references.ts'

const worker=readFileSync('worker/domains/orders-write.ts','utf8')
const create=worker.slice(worker.indexOf('export async function createOrder('),worker.indexOf('export async function updateOrderCritical('))
const guard=create.indexOf("if (!customerName) throw new OrderInputValidationError('Укажите имя клиента")
assert(guard>create.indexOf('if (legacyInFlight)'))
assert(guard<create.indexOf('await upsertCustomerIdentityForOrderCreate'))
assert.match(create,/Укажите номер телефона клиента перед созданием заказа/)
assert.match(create,/typeof input\.customerName === 'string'/)
assert.match(create,/if \(!plan\)/)
const section=readFileSync('src/features/sections/CreateOrderSection.tsx','utf8')
assert.match(section,/Телефон клиента <b className="required-mark">\*<\/b>/)
assert.match(section,/Имя клиента <b className="required-mark">\*<\/b>/)
assert.match(section,/!String\(createDraft\.customerName \|\| ''\)\.trim\(\)/)
assert.match(readFileSync('src/features/orders/orderCreationActions.ts','utf8'),/Укажите имя клиента перед сохранением заказа/)
const sql=new DatabaseSync(':memory:')
sql.exec(`CREATE TABLE customers(id INTEGER PRIMARY KEY,phone_normalized TEXT UNIQUE,display_name TEXT,city TEXT,first_order_at TEXT,last_order_at TEXT,orders_count INTEGER,created_at TEXT,updated_at TEXT);
CREATE TABLE critical_operations(request_id TEXT,status TEXT,step TEXT,lease_token TEXT);
INSERT INTO critical_operations VALUES('request','started','validated','lease');
CREATE TABLE orders(id INTEGER PRIMARY KEY,external_id TEXT,order_date TEXT,manager_id INTEGER,manager_snapshot_name TEXT,customer_id INTEGER,customer_name_override TEXT,city TEXT,delivery_type TEXT,order_payment_method TEXT,source_type TEXT,workshop_status TEXT,order_status TEXT,pricing_mode TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER,comment TEXT,shipping_status TEXT,created_at TEXT,updated_at TEXT,sales_channel TEXT DEFAULT 'retail',wholesale_created_by_user_id INTEGER);
INSERT INTO customers(id,phone_normalized,display_name,orders_count) VALUES(1,'77001234567',NULL,4);`)
const db={prepare(query){return {bind(...args){return {async run(){return {meta:sql.prepare(query).run(...args)}},async first(){return sql.prepare(query).get(...args)??null}}}}}}
const stamp='2026-11-30T06:00:00Z'
const id=await upsertCustomerIdentityForOrderCreate(db,'+7 700 123 45 67',' Айгуль ','Алматы',stamp)
assert.equal(id,1)
assert.equal(sql.prepare('SELECT display_name FROM customers WHERE id=1').get().display_name,'Айгуль')
assert.equal(sql.prepare('SELECT orders_count FROM customers WHERE id=1').get().orders_count,4)
assert.equal(await upsertCustomerIdentityForOrderCreate(db,'77001234567','Айгерим','Алматы',stamp),1)
assert.equal(sql.prepare('SELECT display_name FROM customers WHERE id=1').get().display_name,'Айгерим')
assert.equal(await upsertCustomerIdentityForOrderCreate(db,'','Без телефона','Алматы',stamp),null)
const inserts=[...create.matchAll(/\x60(INSERT INTO orders \([\s\S]*?lease_token = \?)\x60/g)].map(m=>m[1])
assert.equal(inserts.length,3)
for(const [i,query] of inserts.entries()){
 for(const [customer,name] of [[null,'Без телефона'],[id,null]]){
  const wholesale=query.includes('wholesale_created_by_user_id')
  const args=['order-'+i+'-'+customer,'2026-11-30',wholesale?null:1,wholesale?'':'Менеджер',customer,name,'Алматы',null,null,'warehouse','ready','active',5000,1000,4000,null,stamp,stamp,...(wholesale?[1]:[]),'request','lease']
  assert.equal(sql.prepare(query).run(...args).changes,1)
 }
}
const names=sql.prepare('SELECT COALESCE(o.customer_name_override,c.display_name) AS name FROM orders o LEFT JOIN customers c ON c.id=o.customer_id ORDER BY o.id').all().map(r=>r.name)
assert.deepEqual(names,['Без телефона','Айгерим','Без телефона','Айгерим','Без телефона','Айгерим'])
assert.equal(sql.prepare("SELECT COUNT(*) n FROM orders WHERE sales_channel='wholesale' AND manager_id IS NULL AND wholesale_created_by_user_id=1").get().n,2)
assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM customers').get().n,1)
console.log('REQUIRED_ORDER_CUSTOMER_NAME_PASS: form, server guard, normalized identity update, phone-less name, both insert modes')

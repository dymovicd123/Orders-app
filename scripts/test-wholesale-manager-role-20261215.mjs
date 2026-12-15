import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {isWholesaleManager,canAccessWholesale,canManageWholesaleCosts} from '../shared/wholesaleAccess.ts'
import {restrictWholesaleManager} from '../worker/domains/wholesale-manager-guard.ts'
import {normalizeEmployeeRole} from '../worker/core/text.ts'
const role='Менеджер оптовых заказов',operator={id:3,role:'manager',employeeRole:role},ordinary={id:4,role:'manager',employeeRole:'Менеджер'},admin={id:1,role:'admin'}
assert.equal(normalizeEmployeeRole(role),role)
assert.equal(isWholesaleManager(operator),true);assert.equal(canAccessWholesale(operator),true);assert.equal(canAccessWholesale(ordinary),false);assert.equal(canAccessWholesale(admin),true);assert.equal(canManageWholesaleCosts(operator),false);assert.equal(canManageWholesaleCosts(admin),true)
const s=new DatabaseSync(':memory:');s.exec("CREATE TABLE orders(id INTEGER PRIMARY KEY,sales_channel TEXT); INSERT INTO orders VALUES(1,'retail'),(2,'wholesale'); CREATE TABLE returns(id INTEGER PRIMARY KEY,order_id INTEGER); INSERT INTO returns VALUES(1,1),(2,2); CREATE TABLE exchanges(id INTEGER PRIMARY KEY,order_id INTEGER); INSERT INTO exchanges VALUES(1,1),(2,2); CREATE TABLE workshop_tasks(id INTEGER PRIMARY KEY,order_id INTEGER); INSERT INTO workshop_tasks VALUES(1,1),(2,2),(3,2);")
const stmt=(q,args=[])=>({bind(...a){return stmt(q,a)},async first(){return s.prepare(q).get(...args)||null}})
const db={prepare:q=>stmt(q)}
async function check(path,method='GET',body,user=operator,allowed=true){const url=new URL('https://local.test'+path),r=new Request(url,{method,...(body?{body:JSON.stringify(body)}:{})});const result=await restrictWholesaleManager(db,r,url,user);assert.equal(result?.status??200,allowed?200:403,method+' '+path);return url}
for(const p of ['/api/orders','/api/orders/open-debts','/api/returns','/api/exchanges','/api/workshop','/api/workshop/counts','/api/orders/source-picker'])assert.equal((await check(p+'?salesChannel=retail')).searchParams.get('salesChannel'),'wholesale')
for(const p of ['/api/clients','/api/dashboard','/api/finance/money-history','/api/wholesale/summary','/api/wholesale/report','/api/crm/leads','/api/target/month','/api/catalog/review','/api/inventory/history','/api/orders/1','/api/orders/1/shipping/plan','/api/orders/1/returns/v2/preview','/api/orders/999','/api/wholesale/orders/1'])await check(p,'GET',undefined,operator,false)
await check('/api/wholesale/orders?view=operational');await check('/api/orders/2');await check('/api/orders/2/shipping/plan');await check('/api/orders/2/returns/v2/preview')
assert.equal((await check('/api/inventory?includeMovements=1&q=client')).searchParams.get('includeMovements'),'0')
await check('/api/orders','POST',{salesChannel:'wholesale'});await check('/api/orders','POST',{salesChannel:'retail'},operator,false);await check('/api/orders','POST',{},operator,false)
for(const p of ['/api/payments','/api/exchanges/set']){await check(p,'POST',{orderId:2});await check(p,'POST',{orderId:1},operator,false);await check(p,'POST',{},operator,false)}
await check('/api/orders/2','PATCH',{metadataCorrection:{}});await check('/api/orders/1','PATCH',{metadataCorrection:{}},operator,false);await check('/api/orders/2/delete','POST',{},operator,false)
await check('/api/orders/2/shipping/dispatches','POST',{});await check('/api/orders/1/shipping/dispatches','POST',{},operator,false)
await check('/api/orders/2/returns/v2','POST',{});await check('/api/orders/1/returns/v2','POST',{},operator,false)
await check('/api/workshop/bulk','PATCH',{ids:[2,3]});await check('/api/workshop/bulk','PATCH',{ids:[1,2]},operator,false)
await check('/api/returns/2/cancel','POST',{});await check('/api/returns/1/cancel','POST',{},operator,false)
await check('/api/returned-items/receive','POST',{operationType:'exchange',operationId:2});await check('/api/returned-items/receive','POST',{operationType:'exchange',operationId:1},operator,false)
await check('/api/inventory/movements','POST',{},operator,false);await check('/api/wholesale/orders/2/items/3/cost','PUT',{},operator,false)
await check('/api/orders/1','GET',undefined,ordinary);await check('/api/orders/1','GET',undefined,admin)
console.log('WHOLESALE_MANAGER_ROLE_CHANNEL_ISOLATION_PASS')

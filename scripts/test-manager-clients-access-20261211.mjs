import assert from 'node:assert/strict'
import {canOpenWorkspaceSector,canSeeWorkspaceMenuItem} from '../src/app/managerWorkspaceAccess.ts'
import {restrictWholesaleAccess} from '../worker/domains/wholesale-access-guard.ts'
assert.equal(canOpenWorkspaceSector('manager','clients'),true)
assert.equal(canSeeWorkspaceMenuItem('manager','clients'),true)
assert.equal(canOpenWorkspaceSector('admin','clients'),true)
assert.equal(canSeeWorkspaceMenuItem('admin','clients'),true)
assert.equal(canSeeWorkspaceMenuItem('manager','references'),false)
const manager={role:'manager',employeeRole:'Менеджер'}
const db={prepare(){return {all:async()=>({results:[{name:'sales_channel'}]}),bind(){return this}}}}
for(const path of ['/api/clients','/api/clients/1']){
 const url=new URL('https://example.test'+path+'?salesChannel=all')
 assert.equal(await restrictWholesaleAccess(db,new Request(url),url,manager),null)
 assert.equal(url.searchParams.get('salesChannel'),'retail')
 const blocked=new URL('https://example.test'+path+'?salesChannel=wholesale')
 assert.equal((await restrictWholesaleAccess(db,new Request(blocked),blocked,manager)).status,403)
}
console.log('MANAGER_CLIENTS_MENU_ROUTE_RETAIL_SCOPE_PASS')

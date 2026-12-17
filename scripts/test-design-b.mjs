import assert from 'node:assert/strict'
import fs from 'node:fs'
import {build} from 'esbuild'
import postcss from 'postcss'
import {createRequire} from 'node:module'
// Exercise the production guards on in-memory request objects. Nothing is sent.
const warehouseGuard=fs.readFileSync('worker/index.ts','utf8').match(/function warehouseSupervisorEndpoint\([\s\S]*?\n}/)?.[0]
assert.ok(warehouseGuard)
const {outputFiles}=await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import React from 'react'
    export {ordersDarkPalette} from './build/ordersDarkPalette'
    export {requireAdminUser,requireAdminAccess,withAuthenticatedHeaders} from './worker/domains/auth'
    export {targetAccessDenied} from './worker/domains/target'
    export {canAccessWholesale,canManageWholesaleCosts} from './shared/wholesaleAccess'
    export {canOpenWorkspaceSector} from './src/app/managerWorkspaceAccess'
    export ${warehouseGuard}
    import {renderToStaticMarkup as render} from 'react-dom/server'
    import {Design,WorkspaceBar} from './src/design/Workspace'
    import {mobileWorkspaceItems} from './src/components/MobileWorkspaceNav'
    import {StockBrowseDetail} from './src/features/inventory/views/StockBrowseDetail'
    export function nav(employeeRole,crm){
      const user={id:1,employeeRole,role:employeeRole==='Админ'?'admin':'manager'}
      const items=mobileWorkspaceItems(user,crm?{id:'crm',label:'CRM',href:'#crm'}:undefined)
      return render(<Design.Provider value={{shell:true}}><WorkspaceBar profile="Pilot" items={items} crm={crm} active="orders"/></Design.Provider>)
    }
    export function detail(stockB){
      const rows=Array.from({length:43},(_,k)=>({variantId:k+1,material:k%2?'Велюр':'Бархат',gender:k%2?'Мужской':'Женский',category:'adult',color:'Цвет '+k,size:34+k,p:k-2,r:k%2}))
      return render(<StockBrowseDetail stockB={stockB} group={{productName:'Проверка',key:'model',allRows:rows}} sourceLabel="Склад"
        physical={row=>row.p} reserved={row=>row.r} free={row=>row.p-row.r}/>)
    }
  `},jsx:'automatic',platform:'node',format:'cjs',bundle:true,packages:'external',write:false})
const api={}
new Function('require','module',outputFiles[0].text)(createRequire(import.meta.url),api)
const {nav,detail,ordersDarkPalette}=api.exports
// Exercise the same PostCSS plugin as Vite. Explicit tokens stay intact, legacy conversion still works.
const file='src/design/foundation.css'
const palette=await postcss([ordersDarkPalette()]).process(fs.readFileSync(file,'utf8')+'\n.legacy-control {color:#06291f}',{from:file})
const pairs=[]
palette.root.walkRules(rule=>{
  const props=Object.fromEntries(rule.nodes.filter(n=>n.type==='decl').map(n=>[n.prop,n.value]))
  if (props['--b-fg']) pairs.push([props['--b-fg'],props['--b-ac']])
  if (rule.selector==='.legacy-control') assert.match(props.color,/var\(--orders-tone-text-/)
})
assert.deepEqual(pairs,[['#fff','#006857'],['#06291f','#70dfbc']])
const luminance=hex=>{
  const value=hex.length===4?hex.slice(1).replace(/./g,x=>x+x):hex.slice(1)
  const rgb=value.match(/../g).map(n=>parseInt(n,16)/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4)
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722
}
for(const pair of pairs){
  const [a,b]=pair.map(luminance).sort((x,y)=>x-y)
  const ratio=(b+.05)/(a+.05)
  assert.ok(ratio>=4.5)
  console.log('PASS: PostCSS button contrast',pair.join(' / '),ratio.toFixed(2))
}
for(const role of ['Админ','Менеджер','Завсклад','Упаковщик','Логист','Аналитик']){
  for(const crm of [false,true]){
    const html=nav(role,crm)
    assert.equal((html.match(/href="#crm"/g)||[]).length,Number(crm))
    assert.equal(html.includes('#dashboard'),role==='Админ')
    assert.equal(html.includes('href="#wholesale"'),false)
    if(role==='Завсклад')assert.match(html,/Приёмка/)
    if(role==='Аналитик')assert.match(html,/#reports/)
  }
}
const old=detail(false),modern=detail(true)
const names=s=>Array.from(s.matchAll(/aria-label="([^"]+)"/g),m=>m[1]).filter(x=>!x.startsWith('Цвета'))
assert.deepEqual(names(modern),names(old))
assert.match(modern,/свободно -2/)
assert.match(modern,/Нулевые варианты/)
assert.match(modern,/Цвет 42/)
assert.match(modern,/Бархат/)
assert.match(modern,/Велюр/)
assert.equal((modern.match(/Открыть подробности/g)||[]).length,42)
for(const file of fs.readdirSync('src/design')){
  const data=fs.readFileSync('src/design/'+file,'utf8')
  if(file!=='bridge.css')assert.doesNotMatch(data,/!important/)
  assert.doesNotMatch(data,/\b(apiFetch|fetch|XMLHttpRequest|eval)\s*\(/)
}
console.log('PASS: design B · 12 navigation combinations, 43 SKU, matching variant facts and actions, isolated CSS')

const {requireAdminUser,requireAdminAccess,withAuthenticatedHeaders,targetAccessDenied,canAccessWholesale,
  canManageWholesaleCosts,canOpenWorkspaceSector,warehouseSupervisorEndpoint}=api.exports
for (const employeeRole of ['Админ','Менеджер','Менеджер оптовых заказов','Завсклад','Упаковщик','Логист','Аналитик','Таргетолог']){
  const admin=employeeRole==='Админ'
  const employee={id:17,login:'pilot',role:admin?'admin':'manager',employeeRole}
  const request=withAuthenticatedHeaders(new Request('https://example.invalid/'),employee)
  assert.equal(requireAdminUser(employee)?.status,admin?undefined:403)
  assert.equal(requireAdminAccess(request)?.status,admin?undefined:403)
  assert.equal(canOpenWorkspaceSector(employee.role,'dashboard'),admin)
  assert.equal(canManageWholesaleCosts(employee),admin||employeeRole==='Завсклад')
  assert.equal(canAccessWholesale(employee),admin||['Завсклад','Менеджер оптовых заказов'].includes(employeeRole))
  assert.equal(targetAccessDenied(employee,'/api/orders','GET')?.status,employeeRole==='Таргетолог'?403:undefined)
  assert.equal(targetAccessDenied(employee,'/api/target/day','PUT')?.status,admin||employeeRole==='Таргетолог'?undefined:403)
}
assert.equal(requireAdminUser(null)?.status,403)
assert.equal(warehouseSupervisorEndpoint('/api/catalog/products','POST'),true)
assert.equal(warehouseSupervisorEndpoint('/api/inventory/settings','PATCH'),true)
assert.equal(warehouseSupervisorEndpoint('/api/inventory/settings','DELETE'),false)
assert.equal(warehouseSupervisorEndpoint('/api/orders','POST'),false)
console.log('PASS: 8 roles, Worker guards, administrator and target 403, wholesale permissions, warehouse route checks (offline)')

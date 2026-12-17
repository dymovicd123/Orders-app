import assert from 'node:assert/strict'
import fs from 'node:fs'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const {outputFiles}=await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import React from 'react'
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
const {nav,detail}=api.exports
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

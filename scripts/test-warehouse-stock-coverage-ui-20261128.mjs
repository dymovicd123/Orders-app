import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { build } from 'esbuild'
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome'
assert(fs.existsSync(chrome),'Chrome is required')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stock-coverage-ui-'))
const base={productId:1,product:'ШАПАН',gender:'ЖЕН',color:'КРАСНЫЙ',material:'ЗАМША',length:'СТАНДАРТ',size:'44',active:1,stockRows:1,physical:2,reserved:1,activeReserved:1,issued:4,free:1,rate:4/30,daysLeft:7.5,risk:'low'}
const rows=[{...base,variantId:12345},{...base,variantId:12346,size:'46',physical:0,reserved:0,activeReserved:0,free:0,daysLeft:0,risk:'empty'},{...base,variantId:12347,size:'48',physical:30,reserved:0,free:30,daysLeft:225,risk:'ok'},{...base,variantId:12348,productId:2,product:'ЖИЛЕТ',issued:0,rate:null,daysLeft:null,risk:'no-evidence'}]
const fixture={ok:true,source:'warehouse',days:30,start:'2026-10-29',end:'2026-11-27',reserveModel:true,gaps:{unjournaledLines:6,unidentifiedDispatches:0,unidentifiedStock:0},rows}
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {InventoryStockCoverage} from './src/features/inventory/views/InventoryStockCoverage.tsx'
window.fetch=async()=>Response.json(${JSON.stringify(fixture)})
createRoot(document.getElementById('mount')).render(React.createElement(InventoryStockCoverage,{active:true}))
`
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd(),sourcefile:'coverage-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',target:'chrome120',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(f=>f.path.endsWith('.js')).text)
const css=fs.readFileSync('src/features/inventory/views/inventory-demand-statistics.css','utf8')+fs.readFileSync('src/features/inventory/views/inventory-stock-coverage.css','utf8')
const test=`
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const check=(x,m)=>{if(!x)throw Error(m)}
const click=async el=>{check(el,'Missing click target');el.click();await sleep(100)}
;(async()=>{try{
 await sleep(400)
 const model=()=>document.querySelectorAll('.coverage-model')
 const cards=()=>document.querySelectorAll('.coverage-variant')
 check(model().length===2&&model()[0].textContent.includes('ШАПАН'),'Default shows all models with shortages first')
 check(model()[0].textContent.includes('Запас модели'),'Model summary exposes stock coverage')
 check(cards().length===0,'Variant details are initially collapsed')
 check(document.querySelector('.coverage-overview-risk strong').textContent==='2','Attention count')
 check(!document.querySelector('.stock-coverage table'),'No dense table')
 await click(document.querySelector('.coverage-model-head'))
 check(cards().length===3,'All variants expanded by default, including healthy stock')
 check(document.getElementById('mount').textContent.includes('Размер 46'),'Variant size visible')
 check(!document.getElementById('mount').textContent.includes('12345')&&!document.getElementById('mount').textContent.includes('SKU'),'No internal IDs in user text')
 await click(document.querySelector('.coverage-variant-detail summary'))
 check(document.querySelector('.coverage-variant-detail').open,'Optional reserve details work')
 const filter=document.querySelector('.coverage-filter select')
 const choose=async value=>{filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));await sleep(100)}
 await choose('ok')
 check(model().length===1&&cards().length===0,'Changing filter closes detail')
 await click(document.querySelector('.coverage-model-head'))
 check(cards().length===1&&document.getElementById('mount').textContent.includes('Размер 48'),'Healthy filter')
 await choose('unknown')
 check(model().length===1&&model()[0].textContent.includes('ЖИЛЕТ'),'Unknown evidence separate')
 await choose('all')
 check(model().length===2,'All models visible')
 const input=document.querySelector('.coverage-search input')
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'шапан красный 44')
 input.dispatchEvent(new Event('input',{bubbles:true}));await sleep(100)
 check(model().length===1&&model()[0].textContent.includes('1 из 3'),'Search preserves grouping and variant count')
 await click(document.querySelector('.coverage-model-head'))
 check(cards().length===1,'Search shows matching variant')
 check(!document.querySelector('.coverage-method details').open,'Method collapsed')
 await click(document.querySelector('.coverage-method summary'))
 check(document.querySelector('.coverage-method details').open,'Method accessible')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'No horizontal page overflow')
 document.body.dataset.coveragePass='yes'
}catch(e){document.body.dataset.coverageError=e.message;document.body.dataset.coveragePass='no'}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Arial;margin:8px}'+css+'</style><body><div id="mount"></div><script src="bundle.js"></script><script>'+test+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38923','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{
 for(const size of ['1280,900','390,844']){
   const run=spawnSync(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+size,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:38923/'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024})
   assert.equal(run.status,0,String(run.stderr).slice(-1200))
   assert.match(run.stdout,/data-coverage-pass="yes"/,size+': '+(run.stdout.match(/data-coverage-error="([^"]*)"/)?.[1]||'Unknown UI failure'))
 }
}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('STOCK_COVERAGE_BROWSER_GROUP_FILTER_EXPAND_SEARCH_DESKTOP_MOBILE_PASS')

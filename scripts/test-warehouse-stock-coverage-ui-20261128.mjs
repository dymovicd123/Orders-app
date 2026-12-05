import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { build } from 'esbuild'
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome'
assert(fs.existsSync(chrome),'Chrome is required')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stock-coverage-ui-'))
const base={retailIssued:3,wholesaleIssued:1,regularRetailIssued:3,regularRetailDays:2,regularRetailOrders:2,replacementIssued:0,unknownChannelIssued:0,productId:1,product:'ШАПАН',category:'adult',gender:'ЖЕН',color:'КРАСНЫЙ',material:'ЗАМША',length:'СТАНДАРТ',size:'44',active:1,stockRows:1,physical:2,reserved:1,activeReserved:1,issued:4,issueDays:2,forecastState:'insufficient',free:1,rate:4/30,daysLeft:null,risk:'low'}
const rows=[{...base,variantId:12345},{...base,variantId:12346,size:'46',physical:0,reserved:0,activeReserved:0,free:0,daysLeft:0,forecastState:'empty',risk:'empty'},{...base,variantId:12347,size:'48',physical:30,reserved:0,free:30,issued:6,issueDays:3,forecastState:'estimated',rate:6/30,daysLeft:150,risk:'ok'},{...base,variantId:12348,productId:2,product:'ЖИЛЕТ',issued:0,issueDays:0,forecastState:'no-evidence',rate:null,daysLeft:null,risk:'no-evidence'},{...base,variantId:12349,category:'child',size:'44',risk:'not-stocked',stockRows:0,physical:null,reserved:null,free:null,activeReserved:0,issued:0,issueDays:0,forecastState:'unavailable',rate:null,daysLeft:null},{...base,variantId:12350,size:'44',length:'ДЛИННЫЙ',risk:'ok',free:30,issued:6,issueDays:3,forecastState:'estimated',rate:6/30,daysLeft:150},{...base,variantId:12351,size:'44',risk:'no-stock',physical:0,reserved:0,activeReserved:0,free:0,issued:0,issueDays:0,forecastState:'no-evidence',rate:null,daysLeft:null}]
const fixture={ok:true,source:'warehouse',days:30,start:'2026-10-29',end:'2026-11-27',reserveModel:true,gaps:{unjournaledLines:6,unidentifiedDispatches:0,unidentifiedStock:0},rows}
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {InventoryStockCoverage} from './src/features/inventory/views/InventoryStockCoverage.tsx'
window.fetch=async url=>{const params=new URL(String(url),location.origin).searchParams;window.lastCoverageDays=params.get('days');const data=${JSON.stringify(fixture)};const days=Number(window.lastCoverageDays);if(days>=60){data.agingCostsVisible=true;data.rows=data.rows.map(row=>({...row,agingState:row.variantId===12347?'idle':row.variantId===12348?'unknown':'not-applicable',idleQuantity:row.variantId===12347?30:0,idleCost:row.variantId===12347?30000:null,currentUnitCost:row.variantId===12347?1000:null,lastMovement:'2026-08-01'}))}return Response.json({...data,days})}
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
 const period=document.querySelector('.coverage-period-control');check(period.textContent.includes('Период выдач')&&period.textContent.includes('3 месяца'),'Clear history period labels')
 await click(period.querySelector('button:nth-child(2)'))
 check(window.lastCoverageDays==='60'&&document.querySelector('.coverage-date').textContent.includes('60 дней'),'Month label preserves exact 60-day API window')
 check(document.querySelector('.coverage-aging-summary').textContent.includes('30 шт.'),'Aging quantity appears for 60 days')
 await click(document.querySelector('.coverage-aging-choice'))
 check(document.querySelector('.coverage-filter select').value==='idle'&&document.querySelectorAll('.coverage-model').length===1,'Idle filter selects only proven variants')
 await click(document.querySelectorAll('.coverage-aging-choice')[1])
 check(document.querySelector('.coverage-filter select').value==='aging-unknown'&&document.querySelector('.coverage-model').textContent.includes('ЖИЛЕТ'),'Unknown aging is separate')
 await click(period.querySelector('button:first-child'))
 check(document.querySelector('.coverage-filter select').value==='all'&&!document.querySelector('.coverage-aging-summary'),'30-day period resets aging filter')
 check(window.lastCoverageDays==='30','Default period restored')
 const downloads=[];const makeUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{downloads.push({blob});return makeUrl(blob)};HTMLAnchorElement.prototype.click=function(){downloads[downloads.length-1].name=this.download}
 for(const [label,ext] of [['Отчёт Excel','.xlsx'],['Отчёт Word','.docx']]){
 const btn=[...document.querySelectorAll('.demand-top-actions button')].find(b=>b.textContent===label);check(btn&&!btn.disabled,'Export enabled: '+label);await click(btn);
 for(let i=0;i<30&&(!downloads.at(-1)?.name||!downloads.at(-1).name.endsWith(ext));i++)await sleep(100)
 check(downloads.at(-1)?.name?.endsWith(ext)&&downloads.at(-1).blob.size>1000,'Native export download '+ext)
 }
 const model=()=>document.querySelectorAll('.coverage-model')
 const cards=()=>document.querySelectorAll('.coverage-variant')
 check(model().length===2&&model()[0].textContent.includes('ШАПАН'),'Default shows all models with shortages first')
 check(model()[0].querySelector('.coverage-availability')&&model()[0].textContent.includes('доступны'),'Model summary exposes availability')
 check(cards().length===0,'Variant details are initially collapsed')
 check(document.querySelector('.coverage-overview-risk strong').textContent==='2','Attention count')
 check(!document.querySelector('.stock-coverage table'),'Variant groups open only on demand')
 await click(document.querySelector('.coverage-model-head'))
 check(cards().length===4,'First execution only by default')
 await click([...document.querySelectorAll('button')].find(b=>b.textContent==='Все исполнения'))
 check(cards().length===6,'All real variants accessible, including duplicate coordinates')
 check([...cards()].some(row=>row.getAttribute('aria-label').includes('мало данных для прогноза')),'Insufficient forecast available in accessible detail')
 check(document.querySelectorAll('.coverage-assortment-group').length===3,'Category and length not mixed')
 check(document.querySelectorAll('.coverage-color-row').length===3,'Color groups present')
 check(!document.querySelector('.stock-coverage table'),'No dense table or empty cells')
 check(document.querySelectorAll('.tile-no-stock').length===1,'Known zero without demand retained')
 check(document.querySelectorAll('.tile-not-stocked').length===1,'Unknown stock retained')
 check([...cards()].some(row=>row.querySelector('.coverage-size-title strong').textContent==='46'),'Exact size visible')
 check([...cards()].every(row=>row.querySelector('.coverage-size-main b')&&!row.querySelector('.coverage-size-secondary')),'One compact metric per size')
 check(document.querySelectorAll('.coverage-group-metrics').length===3,'Group-level summary visible')
 check(!document.getElementById('mount').textContent.includes('12345')&&!document.getElementById('mount').textContent.includes('SKU'),'No internal IDs in user text')
 await click(document.querySelector('.coverage-assortment-actions .coverage-switch button:nth-child(2)'))
 check([...cards()].every(row=>row.getAttribute('aria-label').includes('Выдано за 30 дн.')),'Metric switch changes size value')
 await click(document.querySelector('.coverage-assortment-actions .coverage-extra-toggle'))
 check([...cards()].some(row=>row.classList.contains('is-dimmed')),'Risk highlight dims other sizes')
 await click(cards()[0])
 check(document.querySelector('.coverage-size-detail').textContent.includes('Розница/день')&&document.querySelector('.coverage-size-detail').textContent.includes('Опт'),'Exact variant details and channels available')
 await click(document.querySelector('.coverage-size-detail-head button'))
 check(!document.querySelector('.coverage-size-detail'),'Detail closes')
 const filter=document.querySelector('.coverage-filter select')
 const choose=async value=>{filter.value=value;filter.dispatchEvent(new Event('change',{bubbles:true}));await sleep(100)}
 await choose('ok')
 check(model().length===1&&cards().length===0,'Changing filter closes detail')
 await click(document.querySelector('.coverage-model-head'))
 check(cards().length===4,'Healthy filter retains full model context')
 await click([...document.querySelectorAll('button')].find(b=>b.textContent==='Только найденные'))
 await click([...document.querySelectorAll('button')].find(b=>b.textContent==='Все исполнения'))
 check(cards().length===2&&[...cards()].some(row=>row.querySelector('.coverage-size-title strong').textContent==='48'),'Healthy matching variants only')
 await choose('unknown')
 check(model().length===2&&[...model()].some(m=>m.textContent.includes('ЖИЛЕТ')),'Unknown evidence separate')
 await choose('all')
 check(model().length===2,'All models visible')
 const input=document.querySelector('.coverage-search input')
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'шапан красный 44')
 input.dispatchEvent(new Event('input',{bubbles:true}));await sleep(100)
 check(model().length===1&&model()[0].textContent.includes('4 из 6'),'Search preserves grouping and variant count')
 await click(document.querySelector('.coverage-model-head'))
 await click([...document.querySelectorAll('button')].find(b=>b.textContent==='Только найденные'))
 await click([...document.querySelectorAll('button')].find(b=>b.textContent==='Все исполнения'))
 check(cards().length===4,'Search shows all matching variants')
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
   const run=spawnSync(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+size,'--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:38923/'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024})
   assert.equal(run.status,0,String(run.stderr).slice(-1200))
   assert.match(run.stdout,/data-coverage-pass="yes"/,size+': '+(run.stdout.match(/data-coverage-error="([^"]*)"/)?.[1]||'Unknown UI failure'))
 }
}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('STOCK_COVERAGE_BROWSER_GROUP_FILTER_EXPAND_SEARCH_DESKTOP_MOBILE_PASS')

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import {totalsFor,coverageReportData} from '../src/features/inventory/views/stockCoverageReportData.ts'
const row=(id,material,color,size,free,issued,risk)=>({variantId:id,productId:1,product:'БАЯН СҰЛУ ШАПАН',category:'adult',gender:'ЖЕН',color,material,length:'СТАНДАРТ',size:String(size),active:1,stockRows:free===null?0:1,physical:free===null?null:Math.max(0,free),reserved:free===null?null:Math.max(0,-free),activeReserved:Math.max(0,-(free??0)),issued,issueDays:issued?1:0,forecastState:issued&&free===0?'empty':'insufficient',free,rate:issued?issued/30:null,daysLeft:issued&&free===0?0:null,risk})
const rows=[row(1,'Замша','Красный',44,0,4,'empty'),row(2,'Замша','Красный',46,5,0,'no-evidence'),row(3,'Замша','Красный',48,-2,0,'check'),row(4,'Замша','Синий',44,null,0,'not-stocked'),{...row(5,'Шерсть','Синий',46,1,1,'low'),daysLeft:6.5,forecastState:'estimated'}]
const coverage={ok:true,source:'warehouse',days:30,start:'2026-11-05',end:'2026-12-04',reserveModel:true,gaps:{unjournaledLines:0,unidentifiedDispatches:0,unidentifiedStock:0},rows}
assert.equal(totalsFor(rows).free,6)
assert.equal(totalsFor(rows.map(r=>({...r,regularRetailIssued:r.issued}))).observedCoverage,36)
assert.equal(totalsFor(rows).shortage,2)
assert.equal(totalsFor(rows).partial,true)
assert.equal(coverageReportData({coverage,filter:'attention',query:''}).rows.length,2)
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coverage-workspace-'))
const app=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {InventoryStockCoverage} from './src/features/inventory/views/InventoryStockCoverage'
window.fetch=async()=>({ok:true,json:async()=>(${JSON.stringify(coverage)})})
createRoot(document.getElementById('root')).render(<InventoryStockCoverage active={true}/>)
`
const bundle=await build({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd(),sourcefile:'coverage-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,path.basename(f.path)),f.contents)
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')),css=bundle.outputFiles.find(f=>f.path.endsWith('.css'))
const script=`
const wait=n=>new Promise(r=>setTimeout(r,n))
const check=(v,m)=>{if(!v)throw Error(m)}
const count=()=>document.querySelectorAll('.coverage-size-tile').length
const click=async(el)=>{check(el,'missing control');el.click();await wait(80)}
const button=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
;(async()=>{try{
 await wait(350)
 check(document.querySelector('.coverage-model-head .coverage-days-summary small').textContent.includes('оценка'),'collapsed model shows labelled estimate')
 check(document.querySelector('.coverage-model-head .coverage-days-summary').textContent.includes('2 из 5'),'known forecast count')
 await click(document.querySelector('.coverage-model-head'))
 check(document.querySelector('.tile-empty .coverage-size-days').textContent==='0 дн.','zero days visible without opening')
 check(document.querySelector('.tile-not-stocked .coverage-size-days').textContent==='— дн.','unknown remains unknown')
 check(!document.querySelector('.coverage-size-detail'),'no need to open details')
 check(document.querySelectorAll('.coverage-execution-tab').length===2,'execution tabs')
 check(count()===4,'only one execution')
 const size=document.querySelector('.tile-check')
 check(size&&size.querySelector('.coverage-size-main').textContent.includes('0'),'negative balance not free')
 await click(size)
 check(document.querySelector('.coverage-size-detail').textContent.includes('Нехватка для резерва: 2'),'detail preserves shortage')
 check(!document.querySelector('[aria-label="Показатель размеров"]'),'no metric switch')
 check(document.querySelector('.tile-empty .coverage-size-issued').textContent==='Выд. 4','issued visible')
 await click(document.querySelectorAll('.coverage-execution-tab')[1])
 check(count()===1,'other execution')
 check(document.querySelector('.coverage-size-days').textContent==='6,5 дн.','positive forecast visible without opening')
 check(document.querySelector('.coverage-size-main').textContent==='1 шт.','free and forecast visible together')
 await click(button('Все исполнения'))
 check(count()===5,'all executions')
 await click(document.querySelector('.coverage-overview-risk'))
 await click(document.querySelector('.coverage-model-head'))
 check(count()===4,'filter retains full execution context')
 await click(button('Только найденные'))
 check(count()===1,'matching only')
 check(document.querySelector('.coverage-model-head').textContent.includes('6 шт.'),'model total stable')
 check(document.documentElement.scrollWidth<=window.innerWidth+1,'page fits viewport')
 document.body.dataset.pass='yes'
 }catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:14px Arial;margin:8px}*{box-sizing:border-box}button{font:inherit} .demand-page{min-width:0} .demand-top-actions{display:flex;flex-wrap:wrap;gap:5px}</style>'+(css?'<link rel="stylesheet" href="'+path.basename(css.path)+'">':'')+'<body><div id="root"></div><script src="'+path.basename(js.path)+'"></script><script>'+script+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38948','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,500))
try{for(const viewport of ['1440,900','390,844']){
 const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+viewport,'--virtual-time-budget=7000','--dump-dom','http://127.0.0.1:38948/'],{encoding:'utf8',timeout:45000,maxBuffer:20*1024*1024})
 assert.equal(result.status,0,result.stderr?.slice(-1500))
 assert.match(result.stdout,/data-pass="yes"/,viewport+': '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Workspace failed'))
}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('STOCK_COVERAGE_WORKSPACE_BROWSER_PASS')

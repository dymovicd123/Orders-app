import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'business-performance-'))
const fixture={ok:true,startDate:'2026-12-01',endDate:'2026-12-05',channel:'all',orderCount:3,orderRevenue:4500,unallocatedOrders:0,unallocatedRevenue:0,unknownQuantity:1,unknownRevenue:1000,retainedOrders:0,retainedRevenue:0,historical:{quantity:2,revenue:2000,cost:800,profit:1200,margin:60},estimated:{quantity:1,revenue:1500,cost:600,profit:900,margin:60},models:[{name:'ШАПАН',channel:'wholesale',basis:'snapshot',quantity:2,revenue:2000,cost:800,profit:1200,margin:60},{name:'ШАПАН',channel:'retail',basis:'estimate',quantity:1,revenue:1500,cost:600,profit:900,margin:60},{name:'ЖИЛЕТ',channel:'retail',basis:'unknown',quantity:1,revenue:1000,cost:null,profit:null,margin:null}],expenses:{dds:[{category:'Транспорт',article:'Такси',amount:100}],workshop:{charged:300,paid:150,unpriced:0},target:[{type:'messages',kztMinor:10000,usdMinor:300,days:1}]}}
const profitFixture={"ok":true,"startDate":"2026-12-01","endDate":"2026-12-05","completePeriod":true,"sources":{"shipmentRevenue":4500,"shipmentOrders":3,"historicalCost":800,"estimatedCost":600,"completeCostEstimate":null,"missingRevenue":1000,"unallocatedOrders":0,"retainedOrders":0,"partiallyShippedOrders":0,"returnsCount":0,"exchangeCount":0,"dds":[{"category":"Транспорт","article":"Такси","amount":100}],"delivery":50,"workshopCharged":300,"workshopPaid":150,"advertisingKztMinor":10000,"adDays":1,"warning":null},"closing":null,"history":[],"sourcesChanged":false}
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {BusinessPerformanceWorkspace} from './src/features/finance/BusinessPerformanceWorkspace'
window.calls=0
window.fetch=async (url,opts)=>{window.calls++;if(String(url).includes('/business-profit?')){if(opts?.method==='POST'){const body=JSON.parse(opts.body);window.saved=body;const c={id:1,revision:1,amounts:body.amounts,result:{gross:600000,operating:410000,beforeTax:405000,net:380000,margin:38},sources:body.sources,note:body.note,createdAt:'2026-12-05T00:00:00Z',actorId:1};return Response.json({...${JSON.stringify(profitFixture)},closing:c,history:[c]})}return Response.json(${JSON.stringify(profitFixture)})}return Response.json(${JSON.stringify(fixture)})}
createRoot(document.getElementById('mount')).render(<BusinessPerformanceWorkspace startDate="2026-12-01" endDate="2026-12-05" channel="all"/>)
`
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd(),sourcefile:'performance-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(f=>f.path.endsWith('.js')).text)
const css=bundle.outputFiles.filter(f=>f.path.endsWith('.css')).map(f=>f.text).join('\n')
const test=`
const wait=n=>new Promise(r=>setTimeout(r,n))
const check=(v,m)=>{if(!v)throw Error(m)}
;(async()=>{try{
await wait(350);check(window.calls===1,'immediate overview fetch')
check(document.querySelector('.business-performance-grid').textContent.includes('подтверждённая часть'),'wholesale basis')
const nav=t=>[...document.querySelectorAll('.business-performance-nav button')].find(b=>b.textContent===t);nav('По моделям').click();await wait(100)
check(document.querySelectorAll('.business-performance-table tbody tr').length===3,'three separate bases')

const q=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(q,'ЖИЛЕТ');q.dispatchEvent(new Event('input',{bubbles:true}));await wait(100)
check(document.querySelector('.business-performance-table tbody').textContent.includes('ЖИЛЕТ'),'search')
nav('Расходы').click();await wait(100);check(document.querySelector('.business-performance-grid').textContent.includes('Расходы ДДС'),'expenses subsection')
nav('Чистая прибыль').click();await wait(200)
check(window.calls===2&&document.querySelector('.profit-closing').textContent.includes('Чистая прибыль компании'),'profit section loads on navigation')
const setValue=(e,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))}
const inputs=[...document.querySelectorAll('.profit-closing-inputs input:not([type=checkbox])')]
check(inputs.length===11,'ten amount fields and note')
check(document.querySelector('.profit-closing-inputs button.primary').disabled,'blank not zero')
const vals=['10000','4000','1000','300','200','400','0','100','50','250','Сверка по документам']
for(let i=0;i<inputs.length;i++){setValue(inputs[i],vals[i]);await wait(25)}
check(document.querySelector('.profit-closing-result .business-performance-grid').textContent.replace(/\\s/g,'').includes('3800₸'),'net live formula')
document.querySelector('.profit-confirm input').click();await wait(50)
const submit=document.querySelector('.profit-closing-inputs button.primary');check(!submit.disabled,'ready to confirm');submit.click();await wait(200)
check(window.saved.amounts.revenue===1000000&&window.saved.amounts.tax===25000,'minor units')
check(document.querySelector('.profit-closing-saved').textContent.includes('Версия 1'),'saved version')
check(document.documentElement.scrollWidth<=window.innerWidth+2,'no page overflow')
document.body.dataset.pass='yes'
}catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial;margin:8px}*{box-sizing:border-box}.table-shell{overflow:auto;max-width:100%}.mini-panel{min-width:0}'+css+'</style><body><div id="mount"></div><script src="bundle.js"></script><script>'+test+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38952','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,550))
try{for(const viewport of ['1440,900','390,844']){
const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+viewport,'--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:38952/'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024})
assert.equal(result.status,0,result.stderr?.slice(-1000));assert.match(result.stdout,/data-pass="yes"/,viewport+': '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Browser failed'))
}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('BUSINESS_PERFORMANCE_BROWSER_PASS')

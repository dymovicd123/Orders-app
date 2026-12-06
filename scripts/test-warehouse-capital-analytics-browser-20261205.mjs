import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'capital-analytics-'))
const row={stockId:1,variantId:1,productId:1,product:'ШАПАН',source:'warehouse',gender:'ЖЕН',color:'Красный',size:'44',material:'Замша',length:'Стандарт',category:'adult',quantity:10,reserved:2,free:8,costPrice:1000,costValue:10000,salePrice:2000,retailValue:20000,wholesalePrice:1500,wholesaleValue:15000,grossPotential:10000,archived:false,overReserved:false,history:{state:'idle',opening:10,minimum:10,journalIssued:0,outflowUpper:0,additions:0,lastMovement:null,lastDispatch:null}}
const fixture={turnover:[{variantId:1,productId:1,product:'ШАПАН',category:'adult',currentQuantity:10,averageQuantity:8,issued:4},{variantId:2,productId:2,product:'ЖИЛЕТ',category:'adult',currentQuantity:5,averageQuantity:null,issued:null},{variantId:3,productId:3,product:'РАСПРОДАН',category:'adult',currentQuantity:0,averageQuantity:2,issued:6}],ok:true,capturedAt:'2026-12-05T09:00:00Z',pricesAvailable:true,totals:{negativeRows:0,overReservedRows:0},historyPeriod:{days:90,start:'2026-09-06',end:'2026-12-04',quality:{unlinkedMovements:0,unlinkedDispatch:0,unlinkedOrders:0}},rows:[row,{...row,stockId:2,variantId:2,product:'ЖИЛЕТ',source:'boutique',quantity:5,free:5,reserved:0,costPrice:null,costValue:null,wholesalePrice:null,wholesaleValue:null,history:{...row.history,state:'unknown'}}]}
const variant=(name,id,size,cost,channel='retail')=>({modelKey:'id:'+id,name,variantKey:'v:'+id+':'+size,material:'Замша',length:'Стандарт',gender:'ЖЕН',category:'adult',color:'Красный',size,channel,basis:cost===null?'unknown':'snapshot',quantity:2,revenue:4000,cost,profit:cost===null?null:4000-cost,margin:cost===null?null:(4000-cost)/40,unknownQuantity:cost===null?2:0})
const profitability={ok:true,variants:[variant('ШАПАН',1,'44',1800),variant('ШАПАН',1,'46',2000,'wholesale'),variant('ЖИЛЕТ',2,'44',null)],unallocatedOrders:0,unknownQuantity:2,retainedOrders:0}
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {WarehouseReportsWorkspace} from './src/features/inventory/views/WarehouseReportsWorkspace'
window.fetch=async url=>{if(String(url).includes('business-performance'))return Response.json(${JSON.stringify(profitability)});window.lastDays=new URL(String(url),location.origin).searchParams.get('days');return Response.json(${JSON.stringify(fixture)})}
createRoot(document.getElementById('mount')).render(<WarehouseReportsWorkspace active={true} isAdmin={true}/>)
`
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd(),sourcefile:'capital-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',target:'chrome120',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(f=>f.path.endsWith('.js')).text)
const css=bundle.outputFiles.filter(f=>f.path.endsWith('.css')).map(f=>f.text).join('\n')
const test=`
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const check=(v,m)=>{if(!v)throw Error(m)}
const click=async el=>{check(el,'missing target');el.click();await wait(100)}
const btn=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
;(async()=>{try{
 await wait(400)
 check(document.querySelector('.capital-allocation'),'capital breakdown')
 check(document.querySelector('.capital-analysis-cards').textContent.replace(/\\s/g,'').includes('8000₸'),'free idle capital')
 await click(btn('Замороженные средства'))
 check(document.querySelectorAll('.warehouse-capital-model').length===1,'only selected idle group')
 check(document.querySelector('.warehouse-capital-model').textContent.includes('ШАПАН'),'idle model')
 await click(document.querySelector('.warehouse-capital-model summary'))
 await click(document.querySelector('.warehouse-capital-execution summary'))
 check(document.querySelector('.warehouse-capital-picked').textContent.includes('Оптовая цена'),'variant wholesale scenario')
 await click([...document.querySelectorAll('.capital-risk-grid button')].find(b=>b.textContent.includes('Недостаточно данных')))
 check(document.querySelector('.warehouse-capital-model').textContent.includes('ЖИЛЕТ'),'unknown is separate')
 await click(btn('90 дней'))
 check(window.lastDays==='90','period refresh')
 await click(btn('60 дней'))
 check(document.querySelector('.capital-risk-grid'),'same period does not clear data'); check(document.querySelector('.capital-risk-grid').textContent.includes('без себестоимости') || document.querySelector('.capital-risk-grid').textContent.includes('объёмов расхода'),'plain risk descriptions')
 await click(btn('Оборачиваемость'))
 check(document.querySelector('.capital-turnover-list').textContent.includes('РАСПРОДАН'),'depleted model remains visible')
 check(document.querySelector('.capital-turnover-summary').textContent.includes('2 / 3'),'verified subset coverage')
 await click(btn('Обзор капитала'))
 check(document.querySelectorAll('.warehouse-capital-model').length===2,'overview restores all stocks')
 await click(btn('Прибыльность моделей'))
 check(document.querySelectorAll('.model-profit-model').length===2,'models grouped across sales channels')
 const model=[...document.querySelectorAll('.model-profit-model')].find(m=>m.textContent.includes('ШАПАН'))
 check(model.textContent.replace(/\\s/g,'').includes('4200₸'),'model total profit')
 await click(model.querySelector('summary'))
 await click(model.querySelector('.model-profit-execution summary'))
 check(model.querySelectorAll('.model-profit-size').length===2,'exact sizes')
 await click(model.querySelector('.model-profit-size summary'))
 check(model.querySelector('.model-profit-size').textContent.includes('Себестоимость'),'size detail')
 check(document.querySelector('.profit-data-warning').textContent.includes('без себестоимости'),'unknown cost visible')
 await click(btn('Обзор капитала'));await wait(150)
 check(document.querySelector('.capital-allocation'),'capital restored')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'page width')
 document.body.dataset.pass='yes'
 }catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:14px Arial;margin:8px}*{box-sizing:border-box}button{font:inherit}'+css+'</style><body><div id="mount"></div><script src="bundle.js"></script><script>'+test+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38949','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,600))
try{for(const viewport of ['1440,900','390,844']){
const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+viewport,'--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:38949/'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024})
assert.equal(result.status,0,result.stderr?.slice(-1000));assert.match(result.stdout,/data-pass="yes"/,viewport+': '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Browser failed'))
}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('CAPITAL_ANALYTICS_BROWSER_PASS')

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import {unzipSync} from 'fflate'
import {buildModelTrendsXlsx} from '../src/features/inventory/views/warehouseReportExcel.ts'
import {buildModelTrendsDocx} from '../src/features/inventory/views/warehouseReportDocument.ts'
const row=(product,net,source='warehouse')=>({product,source,category:'adult',sold:net,returned:0,net,pricedQuantity:net,knownRevenue:net*1000})
const fixture={ok:true,days:30,current:{start:'2026-11-05',end:'2026-12-04'},previous:{start:'2026-10-06',end:'2026-11-04'},scope:'orders',channel:'all',currentRows:[row('ШАПАН',15),row('НОВАЯ',3),row('БУТИК',2,'boutique')],previousRows:[row('ШАПАН',10),row('ТОЛЬКО ПРОШЛЫЙ',5)]}
fixture.currentFinance={total:27000,unallocated:1000,unallocatedOrders:1,rows:[{productKey:'name:ШАПАН',product:'ШАПАН',source:'warehouse',category:'adult',quantity:15,revenue:21000},{productKey:'name:НОВАЯ',product:'НОВАЯ',source:'warehouse',category:'adult',quantity:3,revenue:3000},{productKey:'name:БУТИК',product:'БУТИК',source:'boutique',category:'adult',quantity:2,revenue:2000}]}
fixture.previousFinance={total:15000,unallocated:0,unallocatedOrders:0,rows:[{productKey:'name:ШАПАН',product:'ШАПАН',source:'warehouse',category:'adult',quantity:10,revenue:10000},{productKey:'name:ТОЛЬКО ПРОШЛЫЙ',product:'ТОЛЬКО ПРОШЛЫЙ',source:'warehouse',category:'adult',quantity:5,revenue:5000}]}
const args={data:fixture,choice:{source:'warehouse',category:'all'}}
const read=(zip,key)=>new TextDecoder().decode(zip[key])
const excel=unzipSync(buildModelTrendsXlsx(args))
assert(read(excel,'xl/workbook.xml').includes('Модели'))
assert(read(excel,'xl/worksheets/sheet1.xml').includes('<v>24000</v>'))
assert(read(unzipSync(buildModelTrendsXlsx({data:fixture,choice:{source:'all',category:'all'}})),'xl/worksheets/sheet1.xml').includes('<v>27000</v>'))
const sheet=read(excel,'xl/worksheets/sheet2.xml')
assert(sheet.includes('ТОЛЬКО ПРОШЛЫЙ')&&sheet.includes('<v>-100</v>')&&sheet.includes('<v>50</v>')&&!sheet.includes('БУТИК'))
const doc=await buildModelTrendsDocx(args)
const xml=read(unzipSync(new Uint8Array(await doc.arrayBuffer())),'word/document.xml')
assert(xml.includes('Динамика моделей')&&xml.includes('ТОЛЬКО ПРОШЛЫЙ')&&xml.includes('-100%')&&!xml.includes('БУТИК'))
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'model-trends-'))
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {InventoryDemandStatistics} from './src/features/inventory/views/InventoryDemandStatistics'
window.fetch=async url=>{const p=new URL(String(url),location.origin).searchParams;window.lastMode=p.get('mode');window.lastChannel=p.get('channel');window.lastDays=p.get('days');window.lastMonth=p.get('month');return Response.json(window.lastMode==='trends'?{...${JSON.stringify(fixture)},channel:window.lastChannel,days:Number(window.lastDays)}:{ok:true,rows:[]})}
createRoot(document.getElementById('mount')).render(<InventoryDemandStatistics active={true}/>)
`
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd(),sourcefile:'trend-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(f=>f.path.endsWith('.js')).text)
const css=bundle.outputFiles.filter(f=>f.path.endsWith('.css')).map(f=>f.text).join('\n')
const script=`
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const check=(v,m)=>{if(!v)throw Error(m)}
const click=async e=>{check(e,'missing control');e.click();await wait(100)}
const button=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
;(async()=>{try{
 await wait(350);await click(button('Динамика моделей'))
 check(window.lastMode==='trends'&&document.querySelectorAll('.trend-model').length===4,'trend view and union')
 check(document.querySelector('.demand-kpis').textContent.replace(/\\s/g,'').includes('27000'),'dashboard money basis')
 const model=[...document.querySelectorAll('.trend-model-main')].find(b=>b.textContent.includes('ШАПАН'))
 check(model.textContent.includes('+50%'),'relative change')
 await click(model);check(document.querySelector('.trend-detail').textContent.includes('Средняя цена'),'detail')
 await click(button('Опт'));check(window.lastChannel==='wholesale','channel filter')
 check(/^\\d{4}-\\d{2}$/.test(window.lastMonth),'default calendar month');await click(button('По дням'));await click(button('60 дней'));check(window.lastDays==='60'&&window.lastMonth===null,'equal-period request');await click(button('По месяцам'));check(window.lastMonth!==null&&!!document.querySelector('.trend-filters input[type=month]'),'calendar restored')
 check(!document.querySelector('.trend-filters select option[value=shipped]'),'no shipment selector'); const source=[...document.querySelectorAll('.trend-filters select')][0];source.value='warehouse';source.dispatchEvent(new Event('change',{bubbles:true}));await wait(100)
 check(document.querySelectorAll('.trend-model').length===3,'source filter')
 check(document.querySelector('.demand-kpis').textContent.replace(/\\s/g,'').includes('24000'),'filtered money basis')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'no page overflow')
 await click(button('Спрос и продажи'));check(!document.querySelector('.model-trend-page'),'other view clean')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial;margin:8px}*{box-sizing:border-box}'+css+'</style><body><div id="mount"></div><script src="bundle.js"></script><script>'+script+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38951','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,550))
try{for(const viewport of ['1440,900','390,844']){
 const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size='+viewport,'--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:38951/'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024})
 assert.equal(result.status,0,result.stderr?.slice(-1000));assert.match(result.stdout,/data-pass="yes"/,viewport+': '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Browser failed'))
}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('MODEL_TRENDS_BROWSER_AND_NATIVE_EXPORTS_PASS')

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome'
assert(fs.existsSync(chrome),'Chrome required for wholesale UI acceptance')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wholesale-ui-'))
const app=[
 "import React,{useState} from 'react'",
 "import {createRoot} from 'react-dom/client'",
 "import {WholesaleOrdersSection} from './src/features/sections/WholesaleOrdersSection.tsx'",
 "import {WholesaleFinanceReport} from './src/features/sections/WholesaleFinanceReport.tsx'",
 "let cost=null;window.__calls=[];window.__open=[];window.__created=0;let audit=[];",
 "const order=()=>({id:1,sales_channel:'wholesale',external_id:'W-001',order_date:'2026-12-04',customer_name:'Оптовик',customer_phone:'77000000001',city:'Алматы',quantity:2,total_amount:46000,received_amount:8000,debt_amount:38000,cost:cost===null?null:cost*2,grossProfit:cost===null?null:46000-cost*2,marginPercent:cost===null?null:(46000-cost*2)/46000*100,reconciled:true,unknown_lines:cost===null?1:0});",
 "const retail={sales_channel:'retail',order_count:1,sales:50000,debt:0,payments:50000,refunds:0,delivery:0,netCash:50000};const wholesale={sales_channel:'wholesale',order_count:1,sales:46000,debt:38000,payments:8000,refunds:0,delivery:500,netCash:7500};const summary={ok:true,from:'2026-12-01',to:'2026-12-04',rows:[retail,wholesale],all:{order_count:2,sales:96000,debt:38000,payments:58000,refunds:0,delivery:500,netCash:57500}};",
 "async function apiFetch(input,init={}){const url=new URL(input,location.origin);window.__calls.push({path:url.pathname,params:Object.fromEntries(url.searchParams),method:init.method||'GET',body:init.body});let result;if(init.method==='PUT'){const body=JSON.parse(init.body);if(body.expectedCost!==cost)return Response.json({ok:false,message:'Заказ изменился'},{status:409});audit=[{request_id:body.requestId,product_name:'Товар',previous_cost:cost,next_cost:body.unitCost,reason:body.reason,actor_user_id:1,created_at:'2026-12-04T00:00:00Z'}];cost=body.unitCost;result={ok:true}}else if(url.pathname==='/api/wholesale/orders')result={ok:true,orders:[order()],offset:0,limit:50,totalCount:1,hasMore:false,hasPrevious:false};else if(url.pathname==='/api/wholesale/orders/1')result={ok:true,orderId:1,reconciled:true,costHistory:audit,lines:[{itemId:11,productName:'Товар',quantity:2,saleAmount:46000,unitCostSnapshot:cost,cost:cost===null?null:cost*2,grossProfit:order().grossProfit,marginPercent:order().marginPercent}]};else if(url.pathname.endsWith('/report'))result={...summary,methodRows:[{sales_channel:'retail',method:'НАЛИЧКА',payments:50000,refunds:0,delivery:0,netCash:50000},{sales_channel:'wholesale',method:'НАЛИЧКА',payments:8000,refunds:0,delivery:500,netCash:7500}],retainedOrderCount:0,margin:{complete:true,tooMany:false,verifiedCount:1,unverifiedCount:0,cost:28000,grossProfit:18000,marginPercent:39.13}};else result=summary;return Response.json(result)}",
 "function App(){const [admin,setAdmin]=useState(true);const [revision,setRevision]=useState(0);const [page,setPage]=useState(null),[selected,setSelected]=useState(null),[offset,setOffset]=useState(0);window.__role=(value)=>{setAdmin(value);setRevision(v=>v+1)};return <><WholesaleOrdersSection key={revision} apiFetch={apiFetch} costCorrectionEnabled={admin} onCreate={()=>window.__created++} onPage={setPage} offset={offset} onOffsetChange={setOffset} selected={selected} onSelect={setSelected}/><div id='test-order-table'>{page?.orders.map(o=><button key={o.id} onClick={()=>setSelected(o.id)}>{o.external_id}</button>)}</div><div id='report'><WholesaleFinanceReport apiFetch={apiFetch} from='2026-12-01' to='2026-12-04'/></div></>}",
 "createRoot(document.getElementById('root')).render(<App/>);"
].join('\n')
const bundle=await build({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd(),sourcefile:'wholesale-browser.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',target:'chrome120',jsx:'automatic',jsxImportSource:'react',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(x=>x.path.endsWith('.js')).text)
const test=[
 "const wait=n=>new Promise(r=>setTimeout(r,n));const button=(root,text)=>[...root.querySelectorAll('button')].find(el=>el.textContent.trim()===text);const click=async el=>{if(!el)throw Error('Button missing');el.click();await wait(180)};",
 "const change=(node,value)=>{if(!node)throw Error('Input missing');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}))};",
 "(async()=>{try{await wait(350);let root=document.querySelector('#wholesale-list');if(!document.querySelector('#test-order-table')?.textContent.includes('W-001'))throw Error('Wholesale order not loaded');if(window.__calls.some(c=>c.path==='/api/wholesale/summary'))throw Error('Unneeded retail summary request');",
 "const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());await click(button(root,'Год'));const yearly=window.__calls.filter(c=>c.path==='/api/wholesale/orders').at(-1).params;if(yearly.from!==today.slice(0,4)+'-01-01'||yearly.to!==today||yearly.offset!=='0'||yearly.view!=='operational')throw Error('Current year filter');const dates=root.querySelectorAll('input[type=date]');if(dates[0].value!==yearly.from||dates[1].value!==yearly.to)throw Error('Year filter dates not displayed');await click(button(root,'Сбросить'));const monthly=window.__calls.filter(c=>c.path==='/api/wholesale/orders').at(-1).params;if(monthly.from!==today.slice(0,7)+'-01'||monthly.to!==today)throw Error('Reset month');",
 "await click(button(root,'Создать оптовый заказ'));if(window.__created!==1)throw Error('Create navigation');",
 "await click(button(document.querySelector('#test-order-table'),'W-001'));await click(button(root,'Исправить'));const number=root.querySelector('input[type=number]');const reason=[...root.querySelectorAll('label')].find(x=>x.textContent.includes('Причина')).querySelector('input');change(number,'14000');change(reason,'Подтверждённая стоимость');await click(button(root,'Сохранить'));",
 "const writes=window.__calls.filter(x=>x.method==='PUT');if(writes.length!==1)throw Error('Expected one correction request');const body=JSON.parse(writes[0].body);if(body.expectedCost!==null||body.unitCost!==14000||body.expectedQuantity!==2||body.expectedLineTotal!==46000||body.reason!=='Подтверждённая стоимость'||!body.requestId)throw Error('Wrong correction snapshot');",
 "if(!root.textContent.includes('39.13%'))throw Error('Updated margin not displayed');await click(button(root,'История себестоимости'));if(!root.textContent.includes('Подтверждённая стоимость'))throw Error('Missing cost audit');",
 "window.__role(false);await wait(250);root=document.querySelector('#wholesale-list');await click(button(document.querySelector('#test-order-table'),'W-001'));if(button(root,'Исправить')||button(root,'История себестоимости')||root.textContent.includes('Сводка продаж'))throw Error('Manager sees admin-only controls');",
 "const report=document.querySelector('#report');await click(button(report,'Опт'));if(!report.textContent.includes('39.13%')||report.textContent.includes('РозницаНАЛИЧКА'))throw Error('Wholesale report filter');await click(button(report,'Розница'));if(report.textContent.includes('Валовая прибыль опта'))throw Error('Retail report contains wholesale margin');if(!button(report,'Word')||!button(report,'PDF'))throw Error('Export buttons missing');",
 "document.body.dataset.pass='yes'}catch(err){document.body.dataset.pass='no';document.body.dataset.error=String(err.message)}})();"
].join('\n')
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><body><div id="root"></div><script src="bundle.js"></script><script>'+test+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38942','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(resolve=>setTimeout(resolve,700))
let run
try{run=spawnSync(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size=1350,900','--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:38942/'],{encoding:'utf8',timeout:45000,maxBuffer:20*1024*1024})}
finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
assert.equal(run.status,0,String(run.stderr).slice(-1000))
assert.match(run.stdout,/data-pass="yes"/,run.stdout.match(/data-error="([^"]*)"/)?.[1]||'Wholesale browser interaction failed')
console.log('WHOLESALE_BROWSER_PASS: navigation, atomic correction request, refreshed margin, admin controls, report channel filtering')

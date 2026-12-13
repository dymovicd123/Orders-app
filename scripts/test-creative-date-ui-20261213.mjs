import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'creative-dates-'))
const fixture=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {CreativeSection} from './src/features/target/CreativeSection'
window.calls=[]
const options=[{id:1,name:'Видео 1',link:'',archived:0,revision:1},{id:2,name:'Видео 2',link:'',archived:1,revision:2}]
const stats={choice:'creative:1',buyers:2,orders:3,sales:450,anonymousOrders:0}
async function apiFetch(input){const url=new URL(input,location.href),p=url.searchParams,month=p.get('month');window.calls.push(url.pathname+url.search);if(url.pathname.endsWith('creative-buyers'))return Response.json({ok:true,buyers:[{customerId:1,name:'Клиент А',orders:2,sales:200,lastOrder:p.get('date')||month+'-01'}],hasMore:false});return Response.json({ok:true,options,stats:[stats],daily:[{...stats,date:month+'-02',buyers:1,orders:1,sales:250},{...stats,date:month+'-01',buyers:1,orders:2,sales:200},{choice:'creative:2',date:month+'-01',buyers:2,orders:2,sales:300,anonymousOrders:0},{choice:'organic',date:month+'-01',buyers:1,orders:1,sales:100,anonymousOrders:0}]})}
createRoot(document.getElementById('root')).render(<CreativeSection apiFetch={apiFetch} onBack={()=>{}}/>)
`
const bundle=await build({stdin:{contents:fixture,sourcefile:'creative-date-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,f.path.endsWith('.js')?'bundle.js':'bundle.css'),f.contents)
const checks=`
const wait=n=>new Promise(r=>setTimeout(r,n)),q=s=>document.querySelector(s),btn=t=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===t),check=(v,m)=>{if(!v)throw Error(m)};
const until=async(fn,msg)=>{for(let i=0;i<30;i++){if(fn())return;await wait(50)}throw Error(msg)};
const change=async(el,v)=>{Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await wait(100)};
(async()=>{try{
 await until(()=>btn('Общее')&&q('.creative-workspace tbody tr td button'),'general summary missing')
 check(btn('Общее').getAttribute('aria-pressed')==='true'&&!q('.creative-daily-table'),'General must be default')
 check(q('.creative-view-switch button').textContent==='Общее','General must be first')
 check(q('.creative-workspace tbody tr td button').textContent==='2','monthly distinct buyers changed')
 btn('Продажи по датам').click();await until(()=>q('.creative-source-row'),'date report missing')
 const month=q('input[type=month]').value,day=month+'-01',rows=()=>[...document.querySelectorAll('.creative-source-row')],groups=()=>[...document.querySelectorAll('.creative-daily-table tbody')];
 check(window.calls.at(-1).includes('breakdown=by-source'),'grouped API missing');
 check(groups().length===2&&groups()[0].dataset.date===month+'-02','dates not sorted or empty dates visible');
 check(q('.creative-period-fields select').value==='all'&&rows().length===4&&rows().some(r=>r.dataset.choice==='organic'),'default must show every source with orders');
 const dayGroup=groups().find(g=>g.dataset.date===day);
 check(dayGroup.querySelectorAll('.creative-source-row').length===3&&dayGroup.textContent.includes('Видео 1')&&dayGroup.textContent.includes('Видео 2'),'both creatives must be visible at same date');
 check(dayGroup.querySelector('.creative-date-heading').textContent.includes('5 заказов')&&dayGroup.querySelector('.creative-date-heading').textContent.includes('600'),'daily subtotal missing');
 const row=dayGroup.querySelector('[data-choice="creative:2"]');check(row.textContent.includes('Архив'),'historical creative missing');row.querySelector('button').click();
 await until(()=>[...document.querySelectorAll('.mini-panel tbody td')].some(el=>el.textContent==='Клиент А')&&btn('Закрыть')&&!btn('Закрыть').disabled,'buyer panel missing');
 check(window.calls.at(-1).includes('choice=creative%3A2')&&window.calls.at(-1).includes('date='+day),'row-specific buyer filter missing');
 btn('Закрыть').click();await until(()=>!btn('Закрыть'),'buyer panel did not close');
 await change(q('input[type=date]'),day);await until(()=>groups().length===1&&rows().length===3,'single day filter failed');
 await change(q('.creative-period-fields select'),'creatives');await until(()=>rows().length===2&&rows().every(r=>r.dataset.choice.startsWith('creative:')),'creative-only filter failed');
 await change(q('.creative-period-fields select'),'all');await until(()=>rows().length===3&&rows().some(r=>r.dataset.choice==='organic'),'all sources filter failed');
 await change(q('.creative-period-fields select'),'creative:2');await until(()=>rows().length===1&&rows()[0].dataset.choice==='creative:2','individual creative filter failed');
 btn('Все даты').click();await until(()=>q('input[type=date]').value==='','date reset failed');
 await change(q('.creative-period-fields select'),'creatives');await until(()=>rows().length===3,'all creative filter not restored');
 btn('Общее').click();await until(()=>!q('.creative-daily-table')&&btn('Изменить'),'management summary missing');
 check(q('.creative-workspace tbody tr td button').textContent==='2','monthly distinct buyers changed');
 btn('Продажи по датам').click();await until(()=>rows().length===3,'date report not restored');
 document.body.dataset.pass='yes';
}catch(e){document.body.dataset.error=e.message}})();
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script src="bundle.js"></script><script>'+checks+'</script>')
const server=spawn('python3',['-m','http.server','38979','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=390,900','--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:38979/'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1500));assert.match(result.stdout,/data-pass="yes"/,result.stdout.match(/data-error="([^"]*)"/)?.[1]||result.stdout.slice(-3000))}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('CREATIVE_DATE_UI_NAMED_SOURCES_GROUPS_BUYER_FILTER_PASS')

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
async function apiFetch(input){const url=new URL(input,location.href),p=url.searchParams;window.calls.push(url.pathname+url.search);if(url.pathname.endsWith('creative-buyers'))return Response.json({ok:true,buyers:[{customerId:1,name:'Клиент А',orders:2,sales:200,lastOrder:p.get('date')}],hasMore:false});return Response.json({ok:true,options,stats:[p.has('date')?{...stats,buyers:1,orders:2,sales:200}:stats],...(p.has('breakdown')?{daily:[{date:p.get('month')+'-01',buyers:1,orders:2,sales:200,anonymousOrders:0}]}:{})})}
createRoot(document.getElementById('root')).render(<CreativeSection apiFetch={apiFetch} onBack={()=>{}}/>)
`
const bundle=await build({stdin:{contents:fixture,sourcefile:'creative-date-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,f.path.endsWith('.js')?'bundle.js':'bundle.css'),f.contents)
const checks=`
const wait=n=>new Promise(r=>setTimeout(r,n)),q=s=>document.querySelector(s),btn=t=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===t),check=(v,m)=>{if(!v)throw Error(m)};
const until=async(fn,msg)=>{for(let i=0;i<30;i++){if(fn())return;await wait(50)}throw Error(msg)};
const change=async(el,v)=>{Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await wait(100)};
(async()=>{try{
 await until(()=>q('.creative-workspace tbody tr'),'month data missing')
 check(q('.creative-workspace tbody tr td button').textContent==='2','month distinct buyers')
 btn('День').click();await until(()=>q('input[type=date]')&&q('.creative-workspace tbody tr td button')?.textContent==='1','day data missing');
 const month=q('input[type=month]').value,day=month+'-01';await change(q('input[type=date]'),day);
 await until(()=>window.calls.some(s=>s.includes('date='+day))&&q('.creative-workspace tbody tr td button')?.textContent==='1','day filter missing');
 q('.creative-workspace tbody tr td button').click();await until(()=>document.body.textContent.includes('Клиент А'),'day buyers missing');check(window.calls.at(-1).includes('date='+day),'buyer date filter missing');await until(()=>btn('Закрыть')&&!btn('Закрыть').disabled,'buyer load not settled');btn('Закрыть').click();await until(()=>!btn('Закрыть'),'buyer panel did not close');
 btn('По дням').click();await until(()=>q('.creative-daily-table')&&q('.creative-period-fields select'),'daily view missing');check(window.calls.at(-1).includes('breakdown=all'),'all sources missing');await change(q('.creative-period-fields select'),'creative:2');
 await until(()=>q('.creative-daily-table')&&window.calls.at(-1).includes('breakdown=creative%3A2'),'archive source daily missing');
 const row=[...document.querySelectorAll('.creative-daily-table tbody tr')].find(r=>r.querySelector('th').textContent===day.split('-').reverse().join('.'));check(row&&row.querySelector('button').textContent==='1','daily row missing');row.querySelector('button').click();await until(()=>document.body.textContent.includes('Клиент А'),'daily buyers missing');check(window.calls.at(-1).includes('choice=creative%3A2')&&window.calls.at(-1).includes('date='+day),'daily source/date not retained');
 await until(()=>btn('Закрыть')&&!btn('Закрыть').disabled,'buyer load not settled');btn('Закрыть').click();await until(()=>!btn('Закрыть'),'buyer panel did not close');btn('Месяц').click();await until(()=>q('.creative-workspace tbody tr td button')?.textContent==='2'&&!q('.creative-daily-table'),'monthly view not restored');
 document.body.dataset.pass='yes';
}catch(e){document.body.dataset.error=e.message}})();
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script src="bundle.js"></script><script>'+checks+'</script>')
const server=spawn('python3',['-m','http.server','38979','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=390,900','--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:38979/'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1500));assert.match(result.stdout,/data-pass="yes"/,result.stdout.match(/data-error="([^"]*)"/)?.[1]||result.stdout.slice(-3000))}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('CREATIVE_DATE_UI_MONTH_DAY_BREAKDOWN_BUYER_FILTER_PASS')

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-sizes-'))
const app=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {MainWorkshopOrderModal} from './src/features/orders/MainWorkshopOrderModal'
const choices=[44,46].map((size,i)=>({variantId:i+1,productId:1,productName:'Платье',category:'adult',gender:'ЖЕН',color:'БЕЖЕВЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',size:String(size),salePrice:8000,warehouse:{free:0},boutique:{free:0}}))
const root=createRoot(document.getElementById('root'))
window.saved=[]
root.render(<MainWorkshopOrderModal source="workshop" preset={{productName:'Платье',audienceType:'ВЗРОСЛЫЙ',gender:'ЖЕН',color:'БЕЖЕВЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ'}} suggestions={{sizes:['44','46','48']}} catalogVariants={choices} onSave={item=>window.saved=[item]} onSaveMany={items=>window.saved=items} onClose={()=>{}}/>)
`
const bundle=await build({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd(),sourcefile:'workshop-size-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'app.js'),bundle.outputFiles.find(x=>x.path.endsWith('.js')).text)
const script=`
const wait=n=>new Promise(r=>setTimeout(r,n))
const check=(v,msg)=>{if(!v)throw Error(msg)}
const row=size=>document.querySelector('[data-workshop-size="'+size+'"]')
const set=async(el,v)=>{el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));await wait(50)}
const toggle=async(size)=>{[...document.querySelectorAll('[aria-label="Выбор размеров"] label')].find(l=>l.textContent.trim()===size).querySelector('input').click();await wait(50)}
;(async()=>{try{
 await wait(350)
 await toggle('44');await toggle('46');await toggle('48')
 check(row('44')&&row('46')&&row('48'),'three independent sizes')
 check(row('48').querySelectorAll('input')[1].value==='8000','same execution price for new size')
 await set(row('44').querySelectorAll('input')[0],'2')
 await set(row('46').querySelectorAll('input')[0],'3')
 await set(row('46').querySelectorAll('input')[1],'7500')
 await toggle('48')
 check(!row('48'),'removed size disappears')
 await set(document.querySelector('input[placeholder="Введите размер"]'),'50')
 ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Добавить').click();await wait(50)
 check(row('50'),'custom size added')
 await set(row('50').querySelectorAll('input')[0],'4')
 document.querySelector('button[type="submit"]').click();await wait(100)
 check(window.saved.length===3,'one atomic callback')
 check(JSON.stringify(window.saved.map(x=>[x.size,x.quantity,x.unitPrice,x.sourceType]))===JSON.stringify([['44',2,8000,'workshop'],['46',3,7500,'workshop'],['50',4,8000,'workshop']]),'independent size quantities and prices')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><body><div id="root"></div><script src="app.js"></script><script>'+script+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38947','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,500))
let result
try{result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--virtual-time-budget=7000','--dump-dom','http://127.0.0.1:38947/'],{encoding:'utf8',timeout:45000,maxBuffer:20*1024*1024})}
finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
assert.equal(result.status,0,result.stderr?.slice(-1500))
assert.match(result.stdout,/data-pass="yes"/,result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Workshop multi-size failed')
console.log('WORKSHOP_MULTISIZE_BROWSER_PASS')

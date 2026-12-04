import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome'
assert(fs.existsSync(chrome),'Chrome required')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'return-payment-ui-'))
const app=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {OrderReturnV2Flow} from './src/features/sections/OrderReturnV2Flow.tsx'
const preview={ok:true,enabled:true,eligible:true,evidence:{orderVersion:'v1',lines:[{orderItemId:1,productName:'Платье',sourceType:'workshop',gender:'ЖЕН',color:'БЕЖЕВЫЙ',material:'СТАНДАРТ',length:'СТАНДАРТ',size:'40',proposedAction:'cancel_workshop_obligation',status:'Цех',message:'',requiresReview:false,availableQuantity:1,selectedQuantity:1,soldUnitPrice:9000,selectedSaleValue:9000}]},finance:{currentSale:9000,paidIn:3000,paidOut:0,netHeld:3000,maxRefund:3000,customerDebt:6000,customerOverpay:0}}
window.__posts=[];window.__referenceReads=0
window.fetch=async(url,init)=>{if(url==='/api/reference-data'){window.__referenceReads++;await new Promise(r=>setTimeout(r,80));if(window.__referenceReads===1)return Response.json({ok:false},{status:503});return Response.json({ok:true,paymentMethods:['НАЛИЧКА','ТЕРМИНАЛ']})}if(init?.method==='POST'){window.__posts.push(JSON.parse(init.body));return Response.json({ok:true,contractPosted:true,returnId:1,cashRefund:3000,remainingSale:0})}return Response.json(preview)}
const Picker=({value,onChange,disabled})=><select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}><option value="">Выберите</option><option>НАЛИЧКА</option><option>ТЕРМИНАЛ</option></select>
createRoot(document.getElementById('root')).render(<OrderReturnV2Flow order={{id:1,external_id:'ORD-1'}} formatMoney={n=>String(n)} SmartPickerInput={Picker} paymentMethods={[]} onSaved={()=>{}} onCancelled={()=>{}} onBack={()=>{}}/>)
`
const bundle=await build({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd(),sourcefile:'return-payment-browser.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',target:'chrome120',jsx:'automatic',logLevel:'error'})
fs.writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(x=>x.path.endsWith('.js')).text)
const test=`
const wait=n=>new Promise(r=>setTimeout(r,n))
const row=i=>document.querySelector('[data-return-payment-row="'+i+'"]')
const btn=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text)
const check=(v,msg)=>{if(!v)throw Error(msg)}
const edit=async(input,value)=>{input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(value));input.dispatchEvent(new Event('input',{bubbles:true}));input.blur();await wait(80)}
const pick=async(i,value)=>{const sel=row(i).querySelector('select');sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));await wait(80)}
;(async()=>{try{
 await wait(350)
 check(window.__referenceReads===1,'cold start must fetch canonical references')
 check(row(1).querySelector('select').disabled,'unavailable dictionary disables payment selector')
 check(btn('Оформить возврат').disabled,'unavailable dictionary blocks payout')
 btn('Повторить загрузку').click();await wait(220)
 check(window.__referenceReads===2,'retry must read reference API again')
 check(row(1).querySelector('select').options.length===3&&!row(1).querySelector('select').disabled,'real dropdown must contain both active methods')
 check(row(1).querySelector('input').value==='3000','default refund must be 3000')
 await pick(1,'НАЛИЧКА')
 btn('+ Добавить ещё способ оплаты').click();await wait(80)
 for(const i of [1,2]){const labels=row(i).querySelectorAll('label');check(labels[0].querySelector('select')&&labels[1].querySelector('input'),'method must precede amount')}
 await edit(row(1).querySelector('input'),1500)
 await pick(2,'ТЕРМИНАЛ')
 await edit(row(2).querySelector('input'),1500)
 check(document.querySelector('#root').textContent.includes('Всего выплатим клиенту3000 ₸'),'sum must be 3000')
 check(!document.querySelector('#root').textContent.includes('Ещё нужно вернуть клиенту'),'no remaining refund')
 check(!btn('Оформить возврат').disabled,'valid split can submit')
 await edit(row(2).querySelector('input'),2000)
 check(btn('Оформить возврат').disabled,'excess refund blocked')
 await edit(row(2).querySelector('input'),0)
 check(btn('Оформить возврат').disabled,'zero split blocked')
 await edit(row(2).querySelector('input'),1500)
 await pick(2,'НАЛИЧКА')
 check(btn('Оформить возврат').disabled,'duplicate method blocked')
 await pick(2,'ТЕРМИНАЛ')
 btn('Убрать второй способ').click();await wait(80)
 check(row(1).querySelector('input').value==='3000','removal preserves total')
 btn('+ Добавить ещё способ оплаты').click();await wait(80)
 await edit(row(1).querySelector('input'),1500);await pick(2,'ТЕРМИНАЛ');await edit(row(2).querySelector('input'),1500)
 btn('Оформить возврат').click();await wait(100)
 check(window.__posts.length===1,'one submit')
 const body=window.__posts[0]
 check(body.refundAmount===3000&&body.refundParts[0].amount===1500&&body.refundParts[1].amount===1500&&body.refundParts[0].method==='НАЛИЧКА'&&body.refundParts[1].method==='ТЕРМИНАЛ','actual payload must contain two independent amounts')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><body><div id="root"></div><script src="bundle.js"></script><script>'+test+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38943','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
let run
try{run=spawnSync(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:38943/'],{encoding:'utf8',timeout:45000,maxBuffer:20*1024*1024})}
finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
assert.equal(run.status,0,String(run.stderr).slice(-1000))
assert.match(run.stdout,/data-pass="yes"/,run.stdout.match(/data-error="([^"]*)"/)?.[1]||'Return browser interaction failed')
console.log('RETURN_V2_PAYMENT_ROWS_PASS: 1500 + 1500, total, order, validations, payload')

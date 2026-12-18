import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn, execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {build} from 'vite'
import react from '@vitejs/plugin-react'

// Isolated UI smoke: actual React modal and application styles, mock save only.
// No auth, remote Worker, D1, or customer data.
const root=process.cwd()
const dir=fs.mkdtempSync(path.join(root,'payment-modal-smoke-'))
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'payment-modal-chrome-'))
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let server, chrome, socket
try {
  const cssImports=fs.readFileSync('src/App.tsx','utf8').split('\n')
    .filter(line=>/^import '\.\/(styles|design)\/.*\.css'/.test(line))
    .map(line=>line.replace("'./","'../src/")).join('\n')
  fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>')
  fs.writeFileSync(path.join(dir,'harness.tsx'),`
import React from 'react'
import {createRoot} from 'react-dom/client'
import '../src/index.css'
import '../src/features/theme/theme.css'
import {RecordedPaymentMethodModal} from '../src/features/orders/RecordedPaymentMethodModal'
${cssImports}
document.documentElement.dataset.ordersTheme=new URLSearchParams(location.search).get('theme')||'light'
const order={id:1,external_id:'ORD-20261216130057-1C07652E',payments:[
  {id:1,paymentKind:'primary',paymentDate:'2026-12-16',method:'KASPI PAY',amount:1000},
  {id:2,paymentKind:'debt_close',paymentDate:'2026-12-17',method:'НАЛИЧНЫЕ',amount:24000},
  {id:3,paymentKind:'extra',paymentDate:'2026-12-18',method:'KASPI GOLD',amount:5000}
]}
window.saveCalls=[]
window.paymentModalClosed=false
createRoot(document.getElementById('root')).render(<div className="erp-shell" data-legacy-polish=""><main className="erp-main">
  <RecordedPaymentMethodModal order={order} methods={['KASPI PAY','НАЛИЧНЫЕ','KASPI GOLD','KASPI RED','КАРТА','ПЕРЕВОД']}
    busy={false} formatMoney={v=>new Intl.NumberFormat('ru-RU').format(v)}
    onClose={()=>{window.paymentModalClosed=true}}
    onSave={async (order,payment,method,reason)=>{window.saveCalls.push({orderId:order.id,paymentId:payment.id,method,reason});return window.saveCalls.length===1?{ok:false,message:'Проверьте оплату'}:{ok:true,message:'Сохранено'}}}/>
</main></div>)
`)
  await build({root:dir,configFile:false,plugins:[react()],base:'./',logLevel:'error',build:{outDir:'dist'}})
  const dist=path.join(dir,'dist')
  server=createServer((req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname; console.log('SMOKE_HTTP',pathname)
    const f=path.join(dist,pathname==='/'?'index.html':pathname)
    if(!f.startsWith(dist+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return}
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css'}
    res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'})
    fs.createReadStream(f).pipe(res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const chromePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].map(name=>{
    try{return execFileSync('which',[name],{encoding:'utf8'}).trim()}catch{return ''}
  }).find(Boolean)
  assert.ok(chromePath,'Chrome/Chromium browser required for payment modal smoke')
  chrome=spawn(chromePath,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'})
  const portFile=path.join(profile,'DevToolsActivePort')
  for(let i=0;i<100&&!fs.existsSync(portFile);i++)await sleep(100)
  assert.ok(fs.existsSync(portFile),'Chrome DevTools did not start')
  const port=fs.readFileSync(portFile,'utf8').split('\n')[0]
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  const target=targets.find(t=>t.type==='page')
  assert.ok(target)
  socket=new WebSocket(target.webSocketDebuggerUrl)
  const pending=new Map()
  let seq=0
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data)
    const entry=pending.get(data.id)
    if(!entry){if(data.method==='Runtime.exceptionThrown')console.error('BROWSER_JS_ERROR',JSON.stringify(data.params));if(data.method==='Log.entryAdded')console.log('BROWSER_LOG',JSON.stringify(data.params));return}
    pending.delete(data.id)
    clearTimeout(entry.timer)
    if(data.error)entry.reject(Error(JSON.stringify(data.error)));else entry.resolve(data.result)
  })
  function cdp(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++seq
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},10000)
      pending.set(id,{resolve,reject,timer})
      socket.send(JSON.stringify({id,method,params}))
    })
  }
  async function evaluate(expression){
    const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text)
    return r.result.value
  }
  async function until(expression){
    for(let i=0;i<100;i++){try{if(await evaluate(expression))return}catch{}await sleep(100)}
    console.error('SMOKE_PAGE',await evaluate('JSON.stringify({url:location.href,html:document.documentElement.outerHTML.slice(0,2500),ready:document.readyState})').catch(e=>String(e)))
    throw Error('Timed out: '+expression)
  }
  await cdp('Page.enable')
  await cdp('Runtime.enable')
  await cdp('Log.enable')
  const origin='http://127.0.0.1:'+server.address().port
  const response=await fetch(origin+'/');assert.equal(response.status,200);console.log('SMOKE_INDEX',await response.text())
  for(const [width,height,theme] of [[1200,850,'light'],[390,844,'light'],[390,844,'dark']]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500})
    const navigation=await cdp('Page.navigate',{url:origin+'/?theme='+theme+'&width='+width});console.log('SMOKE_NAVIGATION',JSON.stringify(navigation));assert.ok(!navigation.errorText,navigation.errorText)
    await until("location.search.includes('width="+width+"') && document.documentElement.dataset.ordersTheme==='"+theme+"' && !!document.querySelector('.recorded-payment-modal')")
    const layout=await evaluate(`(()=>{
      const q=s=>document.querySelector(s), r=s=>q(s).getBoundingClientRect()
      const modal=r('.recorded-payment-modal'), body=q('.rpm-body'), text=r('textarea'), section=r('.rpm-section:last-of-type'), footer=r('.rpm-footer')
      return {payments:document.querySelectorAll('.rpm-payment').length,methods:document.querySelectorAll('.rpm-method').length,selects:document.querySelectorAll('.recorded-payment-modal select').length,width:innerWidth,modalWidth:modal.width,modalLeft:modal.left,modalBottom:modal.bottom,screenHeight:innerHeight,textWidth:text.width,sectionWidth:section.width,textHeight:text.height,footerBottom:footer.bottom,overflow:body.scrollWidth-body.clientWidth,panel:getComputedStyle(q('.recorded-payment-modal')).backgroundColor}
    })()`)
    assert.equal(layout.payments,3)
    assert.equal(layout.methods,6)
    assert.equal(layout.selects,0)
    assert.ok(layout.modalLeft>=-1 && layout.modalWidth<=layout.width+1 && layout.modalBottom<=layout.screenHeight+1,JSON.stringify(layout))
    assert.ok(Math.abs(layout.textWidth-layout.sectionWidth)<2 && layout.textHeight>=90,JSON.stringify(layout))
    assert.ok(layout.footerBottom<=layout.screenHeight+1 && layout.overflow<=1,JSON.stringify(layout))
    if(theme==='dark')assert.notEqual(layout.panel,'rgb(255, 255, 255)')
    assert.equal(await evaluate("document.querySelector('.rpm-footer button[type=submit]').disabled"),true)
    await evaluate("document.querySelectorAll('.rpm-payment input')[1].click()")
    await until("document.querySelectorAll('.rpm-payment input')[1].checked && document.querySelector('.rpm-method[data-current=true]').textContent.includes('НАЛИЧНЫЕ')")
    await evaluate("document.querySelectorAll('.rpm-method input')[3].click()")
    assert.equal(await evaluate("document.querySelector('.rpm-footer button[type=submit]').disabled"),true)
    await evaluate("(()=>{const el=document.querySelector('textarea');el.scrollIntoView({block:'nearest'});el.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Клиент изменил способ');el.dispatchEvent(new Event('input',{bubbles:true}));})()")
    await until("!document.querySelector('.rpm-footer button[type=submit]').disabled")
    await evaluate("document.querySelector('.rpm-footer button[type=submit]').click()")
    await until("document.querySelector('.rpm-error')?.textContent==='Проверьте оплату'")
    assert.deepEqual(await evaluate('window.saveCalls[0]'),{orderId:1,paymentId:2,method:'KASPI RED',reason:'Клиент изменил способ'})
    await evaluate("document.querySelector('.rpm-footer button[type=submit]').click()")
    await until('window.paymentModalClosed===true && window.saveCalls.length===2')
    console.log('PASS payment modal',width+'x'+height,theme,JSON.stringify(layout))
  }
} finally {
  if(socket)socket.close()
  if(chrome)chrome.kill()
  if(server)await new Promise(resolve=>server.close(resolve))
  fs.rmSync(dir,{recursive:true,force:true})
  // Chromium may need a moment to stop before removing its profile.
  await sleep(300)
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200})
}

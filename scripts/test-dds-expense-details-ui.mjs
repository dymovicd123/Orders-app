import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn, execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {build} from 'vite'
import react from '@vitejs/plugin-react'

// Isolated UI smoke: actual DDS monthly report and application styles, mock reads only.
// No auth, remote Worker, D1, or customer data.
const root=process.cwd()
const dir=fs.mkdtempSync(path.join(root,'dds-detail-smoke-'))
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'dds-detail-chrome-'))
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
import {DdsWorkspace} from '../src/features/finance/DdsWorkspace'
${cssImports}
document.documentElement.dataset.ordersTheme=new URLSearchParams(location.search).get('theme')||'light'
const payroll='Зарплата — менеджеры'
const categories=[{name:payroll,total:1364530,articles:[{name:'Бонус KPI',amount:869530},{name:'Оклад',amount:495000}]},{name:'Упаковка',total:0,articles:[{name:'Пакеты',amount:0}]}]
window.ddsDetailCalls=[]
const apiFetch=async(raw)=>{
  const url=new URL(raw,location.origin),month=url.searchParams.get('month')||'2026-12'
  if(url.pathname==='/api/dds')return Response.json({ok:true,month,permissions:{canEdit:true},currentBalance:5000000,openingBalance:6000000,monthAdded:364530,monthSpent:1364530,closingBalance:5000000,categories,entries:[],directory:[]})
  if(url.pathname==='/api/dds/entries')return Response.json({ok:true,entries:[],hasMore:false,nextCursor:null})
  if(url.pathname==='/api/dds/expense-details'){
    const category=url.searchParams.get('category'),article=url.searchParams.get('article'),cursor=url.searchParams.get('beforeId')
    window.ddsDetailCalls.push({category,article,cursor,month})
    const base={ok:true,month,category,article,hasMore:false,nextCursor:null}
    const row=(id,amount,comment,article,kind='expense',originalComment='',reversedOn=null)=>({id,amount,comment,article,kind,originalComment,reversedOn,reversesEntryId:kind==='reversal_expense'?id-1:null,businessDate:month+'-05'})
    if(category==='Упаковка')return Response.json({...base,total:0,count:2,entries:[row(6,-500,'Отмена','Пакеты','reversal_expense','Пакеты'),row(5,500,'Пакеты','Пакеты','expense','',month+'-06')]})
    const kpi1=row(1,320000,'Менеджер 1 · премия за декабрь с подробным комментарием','Бонус KPI')
    const kpi2=row(2,549530,'Менеджер 2','Бонус KPI')
    const salary=row(3,495000,'Оклад менеджера','Оклад')
    if(article===null)return Response.json({...base,total:1364530,count:3,entries:[kpi1,kpi2,salary]})
    if(article==='Оклад')return Response.json({...base,total:495000,count:1,entries:[salary]})
    return Response.json({...base,total:869530,count:2,entries:cursor?[kpi2]:[kpi1],hasMore:!cursor,nextCursor:cursor?null:{beforeDate:month+'-05',beforeId:1}})
  }
  throw Error('Unexpected mock read '+raw)
}
createRoot(document.getElementById('root')).render(<div className="erp-shell" data-legacy-polish=""><aside className="erp-sidebar"></aside><main className="erp-main"><DdsWorkspace apiFetch={apiFetch} isAdmin={true}/></main></div>)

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
    await until("location.search.includes('width="+width+"') && document.documentElement.dataset.ordersTheme==='"+theme+"' && !!document.querySelector('.dds-switch')")
    await evaluate("Array.from(document.querySelectorAll('.dds-switch button')).find(b=>b.textContent.includes('Отчёт за месяц')).click()")
    await until("document.querySelectorAll('.dds-category').length===2")
    assert.equal(await evaluate('window.ddsDetailCalls.length'),0)
    await evaluate("document.querySelector('.dds-category summary').click()")
    await until("!!document.querySelector('.dds-category[open] .dds-expense-detail-toggle')")
    assert.equal(await evaluate('window.ddsDetailCalls.length'),0)
    await evaluate("document.querySelector('.dds-category[open] .dds-expense-detail-toggle').click()")
    await until("document.querySelector('.dds-expense-detail-row')?.textContent.includes('Менеджер 1')")
    assert.equal(await evaluate("window.ddsDetailCalls[0].article"),'Бонус KPI')
    assert.equal(await evaluate("document.querySelector('.dds-expense-detail-footer').textContent.includes('1 из 2')"),true)
    await evaluate("document.querySelector('.dds-expense-detail-more').click()")
    await until("document.querySelectorAll('.dds-expense-detail-row').length===2")
    assert.equal(await evaluate("window.ddsDetailCalls[1].cursor"),'1')
    assert.equal(await evaluate("document.querySelector('.dds-expense-detail-list').textContent.includes('Менеджер 2')"),true)
    await evaluate("document.querySelector('.dds-category[open] .is-category-detail .dds-expense-detail-toggle').click()")
    await until("document.querySelectorAll('.is-category-detail .dds-expense-detail-row').length===3")
    assert.equal(await evaluate("window.ddsDetailCalls[2].article"),null)
    assert.equal(await evaluate("document.querySelector('.is-category-detail .dds-expense-detail-list').textContent.includes('Оклад')"),true)
    await evaluate("document.querySelectorAll('.dds-category summary')[1].click()")
    await evaluate("document.querySelectorAll('.dds-category')[1].querySelector('.dds-expense-detail-toggle').click()")
    await until("!!document.querySelector('.dds-expense-detail-value.is-reversal')")
    assert.equal(await evaluate("document.querySelector('.dds-expense-detail-reversal').textContent.includes('Отмена')"),true)
    const layout=await evaluate("Array.from(document.querySelectorAll('.dds-expense-detail-body')).map(el=>({width:el.clientWidth,overflow:el.scrollWidth-el.clientWidth,viewport:innerWidth,rect:el.getBoundingClientRect().right}))")
    assert.ok(layout.every(r=>r.width>0&&r.overflow<=1&&r.rect<=r.viewport+1),JSON.stringify(layout))
    console.log('PASS DDS detail UI',width+'x'+height,theme,JSON.stringify(layout))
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

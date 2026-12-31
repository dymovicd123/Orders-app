import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-workspace-'))
const styles=[...fs.readFileSync('src/App.tsx','utf8').matchAll(/^import '(\.\/styles\/[^']+\.css)'/gm)].map(m=>"import './src/"+m[1].slice(2)+"'").join('\n')
const fixture=styles+`
import './src/design/index.css'
import './src/design/appearance.css'
import React from 'react'
import {createRoot} from 'react-dom/client'
import {OrdersTableSection} from './src/features/sections/OrdersTableSection'
import {MobileWorkspaceNav,mobileWorkspaceItems} from './src/components/MobileWorkspaceNav'
import {AuthGate} from './src/features/auth/AuthGate'
const variant=new URLSearchParams(location.search).get('variant')||'retail'
const money=n=>Number(n||0).toLocaleString('ru-RU')+' ₸'
const orders=Array.from({length:5},(_,i)=>({id:i+1,external_id:'O-'+(2841+i),order_date:'2026-12-14',customer_name:'Покупатель '+i,customer_phone:'77001111111',city:'Алматы',delivery_type:'Самовывоз',order_status:'active',shipping_status:i===0?'sent':'not_sent',total_amount:1234567+i,received_amount:50000,debt_amount:1184567,return_amount:0,items:i===1?[{id:10,productName:'Жилет',quantity:3,sourceType:'warehouse',shipmentSentQuantity:1,stockWriteoffStatus:'fulfilled'}]:i===2?[{id:11,productName:'Жилет',quantity:1,sourceType:'warehouse',stockWriteoffStatus:'fulfilled'}]:[],payments:[],returns:[],sales_channel:variant==='wholesale'?'wholesale':'retail',comment:'Комментарий к заказу'}))
const noop=()=>{},ctx={orderPanel:'list',orders,wholesaleMode:variant==='wholesale',kaspiMode:variant==='kaspi',ordinaryOrdersSeparated:true,filters:{},summary:{count:5,total:6172845,debt:5922835,received:250000,returns:0,debtOrders:5},isAdmin:true,canManageOrderEdit:true,formatMoney:money,formatDateShort:s=>s?.slice(5)||'',sectorStyle:()=>({}),orderPanelStyle:()=>({}),ManagerBadge:()=>React.createElement('span',null,'Менеджер'),expandedOrderItemCounts:{},summarizeOrderItemLines:()=>({lines:[],rest:0}),summarizeOrderPaymentLines:()=>({lines:[],rest:0}),suggestionValues:()=>[],waitingDaysLabel:()=>'',normalizeSuggestion:s=>s||'',orderPageInfo:{totalCount:5,offset:0,hasMore:false},handleEditOrder:o=>window.edited=o.id,handleOpenDebt:noop,handleOpenExchange:noop,handleOpenReturn:noop,changeOrderPage:noop,setExpandedOrderItemCounts:noop,apiFetch:async()=>Response.json({ok:true}),setMessage:noop,askActionConfirmation:async()=>false,askStockResolution:async()=>null}
const user=employeeRole=>({role:employeeRole==='Админ'?'admin':'manager',employeeRole,managerId:5,login:'mobile'})
const root=createRoot(document.getElementById('root'))
window.renderRole=role=>{
 const items=mobileWorkspaceItems(user(role))
 window.nav=items
 root.render(<main data-legacy-polish="true" className="erp-shell"><MobileWorkspaceNav items={items} active={items[0]?.id} open={false} onNavigate={noop} onMenu={noop}/></main>)
}
window.renderGate=stage=>root.render(<AuthGate key={stage} stage={stage} authUser={user('Менеджер')} authHasUsers={true} authLogin="" authPassword="" passwordChangeDraft={{currentPassword:'',newPassword:''}} setAuthLogin={noop} setAuthPassword={noop} setPasswordChangeDraft={noop}/>)
if(mobileWorkspaceItems(user('Менеджер')).map(i=>i.id).join(',')!=='orders,workshop,inventory,leads') throw Error('ERP navigation')
const nav=mobileWorkspaceItems(user('Менеджер'))
window.nav=nav;window.edited=0
root.render(<main data-legacy-polish="true" className="erp-shell" data-sector="orders"><aside className="erp-sidebar">Menu</aside><MobileWorkspaceNav items={nav} active="orders" open={false} onNavigate={noop} onMenu={()=>window.menu=true}/><div className="erp-main"><header className="erp-topbar"><h2 className="erp-page-title">Заказы</h2></header><OrdersTableSection ctx={ctx}/><section className="card sector-finance"><div className="profit-metrics"><div className="profit-metric"><strong>12 345 678 ₸</strong></div><div className="profit-metric"><strong>9 123 456 ₸</strong></div></div><div className="table-shell"><table className="data-table strict-report-table"><thead><tr><th>Менеджер</th><th>Продажи</th><th>Получено</th><th>Возвраты</th><th>Долги</th></tr></thead><tbody><tr><td>Менеджер А</td><td>12345678</td><td>12345678</td><td>12345678</td><td>12345678</td></tr></tbody></table></div></section></div></main>)
`
const bundle=await build({stdin:{contents:fixture,sourcefile:'mobile-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,f.path.endsWith('.js')?'bundle.js':'bundle.css'),f.contents)
const checks=`
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden',wait=n=>new Promise(r=>setTimeout(r,n)),check=(v,m)=>{if(!v)throw Error(m)},btn=t=>all('button').find(e=>visible(e)&&(e.getAttribute('aria-label')||e.textContent.trim())===t)
const until=async(fn,msg)=>{for(let i=0;i<60;i++){if(fn())return;await wait(50)}throw Error(msg)}
const click=async(t)=>{await until(()=>btn(t)&&!btn(t).disabled,'button '+t);btn(t).click();await wait(100)}
;(async()=>{try{
 await until(()=>q('.order-list-table tbody tr'),'table missing')
 const table=q('.order-list-table'),shell=q('.orders-table-shell'),row=()=>all('.order-list-table tbody tr').filter(visible),cols=()=>all('.order-list-table thead th').filter(visible)
 check(window.nav.length===4&&window.nav.some(x=>x.id==='leads')&&!window.nav.some(x=>x.id==='target'||x.id==='directory'||x.id==='dashboard'),'role nav')
 if(innerWidth<=820){
  check(visible(q('.mobile-app-nav'))&&!visible(q('.erp-sidebar')),'mobile shell');check(row().length===5&&cols().length===3,'compact table columns')
  check(table.getBoundingClientRect().width<=shell.clientWidth+2,'compact table overflows '+table.getBoundingClientRect().width+'/'+shell.clientWidth);check(q('tr[data-order-id="2"] .order-mobile-status').textContent.includes('Частично отправлено'),'partial ledger status lost');check(q('tr[data-order-id="3"] .order-mobile-status').textContent.includes('Не отправлен'),'stock issue must not imply delivery')
  await click('Настроить столбцы');check(visible(q('.mobile-columns')),'column picker not visible')
  q('.mobile-columns input').click();await wait(90);await click('Показать выбранные')
  check(cols().length===4&&table.getBoundingClientRect().width<=shell.clientWidth+2,'custom mode overflow')
  await click('Финансы');check(cols().length===4&&table.getBoundingClientRect().width<=shell.clientWidth+2,'financial mode overflow')
  await click('Доставка');check(cols().length===4&&table.getBoundingClientRect().width<=shell.clientWidth+2,'delivery mode overflow')
  await click('Все');check(cols().length===12&&shell.scrollWidth>shell.clientWidth,'full mode missing');check(getComputedStyle(q('th[data-col=order]')).position==='sticky','full mode not pinned')
  await click('Открыть заказ O-2841');check(!q('.order-list-table')&&visible(q('.mobile-order-command')),'independent order screen missing');check(q('.mobile-order-money').textContent.includes('Получено'),'money summary missing');check(visible(q('.mobile-order-command button')),'actions missing');q('.mobile-order-command summary').click();await wait(60);await click('Детали');check(q('.mobile-order-info').textContent.includes('O-2841'),'info missing');await click('Оплаты');check(q('.mobile-detail-content'),'payment tab missing')
  check(visible(btn('Редактировать')),'edit action missing');await click('Редактировать');check(window.edited===1,'wrong order action')
  await click('← К заказам');check(row().length===5,'back failed');await click('Основное')
  check(document.documentElement.scrollWidth<=innerWidth+2,'page overflow '+document.documentElement.scrollWidth+'/'+innerWidth)
  check(getComputedStyle(q('.strict-report-table th')).position==='sticky','report column not pinned')
  document.documentElement.dataset.ordersTheme='dark';await wait(100);check(getComputedStyle(q('.erp-shell')).getPropertyValue('--app-mobile-bg').trim()==='#101922'&&getComputedStyle(q('.erp-shell')).getPropertyValue('--app-mobile-text').trim()==='#eef5fa','dark mobile tokens missing')
  await click('Все разделы');check(window.menu,'menu action missing')
  for(const [role,expected] of [
    ['Админ','dashboard,orders,inventory,finance'], ['Менеджер','orders,workshop,inventory,leads'],
    ['Завсклад','inventory,orders,workshop,receiving'], ['Менеджер оптовых заказов','wholesale,workshop'],
    ['Упаковщик','orders,workshop,inventory'], ['Таргетолог','']
  ]){
    window.renderRole(role);await wait(100)
    check(window.nav.map(m=>m.id).join(',')===expected,role+' modules')
    const links=all('.mobile-app-nav a').filter(visible)
    check(links.map(e=>e.hash.substring(1)).join(',')===expected.replace('receiving','inventory'),role+' links')
    check(links.every(e=>e.getBoundingClientRect().right<=innerWidth+1&&e.getBoundingClientRect().height>=36),role+' hit targets')
  }
  for (const stage of ['login','change-password']){
    window.renderGate(stage);await wait(100)
    const key=stage==='login'?'#auth-password':'#auth-current-password'
    check(visible(q(key))&&visible(q('.auth-card [type=submit]')),'auth form '+stage)
    check(document.documentElement.scrollWidth<=innerWidth+1,'auth width '+stage)
    await click('Показать');check(q(key).type==='text','show '+stage)
    await click('Скрыть');check(q(key).type==='password','hide '+stage)
  }
 }else{check(!visible(q('.mobile-app-nav'))&&cols().length===12,'desktop changed')}
 document.body.dataset.pass='yes'
 }catch(e){document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><html data-workspace-view="fresh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script src="bundle.js"></script><script>'+checks+'</script>')
// Iframe gives an exact CSS viewport even if headless Chrome enforces a minimum outer window width.
fs.writeFileSync(path.join(dir,'host.html'),`<!doctype html><meta charset="utf-8"><body><iframe style="border:0" src="index.html"></iframe><script>const frame=document.querySelector('iframe');frame.style.width=new URLSearchParams(location.search).get('width')+'px';frame.style.height='850px';frame.src='index.html?variant='+ (new URLSearchParams(location.search).get('variant')||'retail');setInterval(()=>{const d=frame.contentDocument?.body?.dataset;if(d?.pass)document.body.dataset.pass=d.pass;if(d?.error)document.body.dataset.error=d.error},50)</script>`)
const server=spawn('python3',['-m','http.server','38982','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{for(const [width,variant] of [[320,'retail'],[360,'retail'],[390,'retail'],[430,'retail'],[768,'retail'],[1440,'retail'],[360,'wholesale'],[390,'kaspi']]){const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=1500,900','--virtual-time-budget=15000','--dump-dom','http://127.0.0.1:38982/host.html?width='+width+'&variant='+variant],{encoding:'utf8',timeout:50000,maxBuffer:6*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1000));assert.match(result.stdout,/data-pass="yes"/,width+' '+variant+' '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||result.stdout.slice(-1000)))}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('MOBILE_ORDER_NATIVE_TABLE_MODES_DETAIL_ACTION_NAV_REPORT_DARK_DESKTOP_PASS')

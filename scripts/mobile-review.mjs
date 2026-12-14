// Run the production client against mobile-local-server.mjs only. All mutations are ephemeral.
import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const origin='http://127.0.0.1:8798/'
const dir='mobile-review'
fs.mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true})
const records=[], failures=[], errors=[], widths=[320,360,390,430,768]
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let page, label
const button=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await button(name).click();await delay(130)}
const visible=selector=>page.locator(selector).filter({visible:true}).first()
async function login(user,theme){
 const context=await browser.newContext({locale:'ru-RU',viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 await context.addInitScript(t=>localStorage.setItem('orders-app:theme',t),theme)
 page=await context.newPage()
 page.setDefaultTimeout(3400)
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('response',r=>{if(r.status()>=500)errors.push(r.status()+' '+r.url().split('?')[0])})
 await page.goto(origin+'#orders')
 await page.locator('#auth-username').waitFor()
 if(user==='crm-test-admin')await capture('login')
 await page.locator('#auth-username').fill(user)
 await page.locator('#auth-password').fill('synthetic-actor-password-2026')
 await page.locator('form.auth-card button[type="submit"]').click()
 await visible('main.erp-shell,main.target-only').waitFor({timeout:9000})
 await delay(340)
}
async function go(hash) {
 await page.goto(origin+'#'+hash)
 await delay(260)
 await page.evaluate(()=>window.scrollTo(0,0))
 await delay(90)
}
async function capture(name, sizes=widths) {
 const old=page.viewportSize()
 for(const width of sizes) {
  const height=width===768?1024:width===320?700:width===360?780:844
  await page.setViewportSize({width,height})
  await delay(90)
  const info=await page.evaluate(()=>{
   const list=Array.from(document.querySelectorAll('input,select,textarea,button,a,h1,h2,h3,table,[role=dialog],.card,section,article,svg'))
   const overflow=[]
   for(const el of list){
    const r=el.getBoundingClientRect()
    if(!r.width||!r.height||r.right<=innerWidth+2&&r.left>=-2)continue
    let p=el.parentElement
    while(p&&p!==document.body&&!['scroll','auto'].includes(getComputedStyle(p).overflowX))p=p.parentElement
    if(p&&p!==document.body&&p.getBoundingClientRect().right<=innerWidth+2)continue
    overflow.push([el.className?.baseVal||el.className||el.tagName,Math.ceil(r.right),el.textContent?.trim().slice(0,24)])
   }
   const table=document.querySelector('.order-list-table')
   return {width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:overflow.slice(0,8),
    table:table?.getBoundingClientRect().width,theme:document.documentElement.dataset.ordersTheme,
    buttons:[...document.querySelectorAll('button')].filter(el=>el.getClientRects().length).map(b=>b.getAttribute('aria-label')||b.innerText.trim()).slice(0,34)}
  })
  const file=label+'-'+name+'-'+width
  records.push({...info,file})
  if(info.scroll>width+1||info.overflow.length)console.log('LAYOUT',file,info.scroll,JSON.stringify(info.overflow.slice(0,2)))
  if(width===390)console.log('SCREEN',file,info.buttons.join('|').slice(0,420))
  await page.screenshot({path:dir+'/'+file+'.jpg',quality:88,animations:'disabled',timeout:4000})
 }
 await page.setViewportSize(old)
}
async function scenario(name,fn) {
 try {await fn()} catch(e) {
  const details=String(e).slice(0,420)
  console.error('FAILED',label,name,details,(await page.locator('body').innerText()).slice(0,380))
  failures.push([label,name,details])
  await page.screenshot({path:dir+'/'+label+'-failed-'+name+'.jpg'}).catch(()=>{})
 }
}
async function orders(){
 await visible('.mobile-order-open').waitFor()
 await capture('orders')
 await click('Настроить столбцы')
 await page.getByLabel('Город',{exact:true}).check()
 await capture('columns')
 await click('Показать выбранные')
 await capture('custom')
 await click('Основное')
 await visible('.mobile-order-open').click()
 await capture('actions')
 await click('Отправить товары')
 await capture('dispatch')
 await page.reload()
}
async function openAction(action,name,marker) {
 await go('orders')
 await visible('.mobile-order-open').click()
 await click(action)
 await visible(marker).waitFor()
 await capture(name)
}
async function create(){
 await go('orders')
 await click('Создать заказ')
 await page.getByPlaceholder('Введите имя клиента').fill('Тест формы')
 await page.locator('#create input[type=tel]').fill('77012220000')
 await page.locator('#create input[type=tel]').blur()
 await capture('create')
 await click('Далее')
 await capture('products')
 await click('Далее')
 await capture('payment')
 await click('Далее')
 await capture('review')
 await go('clients')
 await go('orders')
 await click('Создать заказ')
 await button('1 Клиент').click()
 assert.equal(await page.getByPlaceholder('Введите имя клиента').inputValue(),'Тест формы')
}
async function crm(){
 await go('crm')
 await click('Другие разделы CRM')
 await capture('crm-menu')
 await click('Демо-режим')
 await delay(180)
 await capture('crm-demo')
 await click('Сообщения')
 await capture('inbox')
 await visible('.crm-conversation-list button').click()
 await capture('chat')
 await click('Клиент')
 await capture('contact')
 await click('Закрыть сведения')
 await click('← Диалоги')
 for(const [name,id] of [['Задачи','tasks'],['Клиенты','customers'],['Сделки','deals']]){
  await click(name);await capture('crm-'+id)
 }
 await click('Другие разделы CRM')
 await click('Аналитика')
 await capture('crm-analytics')
 await click('Другие разделы CRM')
 await click('Настройки CRM')
 await capture('crm-settings')
}
try {
 label='light'
 await login('crm-test-admin','light')
 await scenario('orders',orders)
 for(const [action,name,selector] of [['Закрыть долг','debt','#order-debt'],['Возврат','return','#order-returns'],['Обмен','exchange','#order-exchange'],['Редактировать','editor','#editor']]){
  await page.goto(origin);await page.reload()
  await scenario(name,()=>openAction(action,name,selector))
 }
 await scenario('create',create)
 for (const id of ['dashboard','wholesale','clients','workshop','inventory','finance','team','leads','plan','reports','references','target','crm']){
  await scenario(id,async()=>{await go(id);await capture(id)})
 }
 await scenario('warehouse',async()=>{
  await go('inventory')
  await click('Бутик')
  await capture('boutique')
  for(const panel of ['movement','stocktake','catalog','barcodes','receiving','statistics','reports','history']){
   const tab=page.locator('[data-warehouse-tab="'+panel+'"]')
   if(!await tab.isVisible())await click('Ещё на складе')
   await tab.click(); await delay(250)
   await capture('warehouse-'+panel)
  }
 })
 for(const [id,modes] of [['team',['timesheet','plan','salary','activity']],['finance',['profitability','dds','payments','debts','returns','cash','methods']]]){
  await scenario(id+'-tabs',async()=>{
   await go(id)
   for(const mode of modes){
    await visible('#'+id+' .mobile-field select').selectOption(mode)
    await delay(290)
    await capture(id+'-'+mode)
   }
  })
 }
 await scenario('target-tabs',async()=>{
  await go('target')
  for(const [name,id] of [['Обычный таргет','ordinary'],['Переход','traffic'],['Оптовка','wholesale'],['Крео','creative']]){
   await click(name);await capture('target-'+id)
  }
 })
 await scenario('crm-demo',crm)
 await page.context().close()
 for(const user of ['crm-test-admin','seller','storekeeper','analyst','targeter']){
  label=user==='crm-test-admin'?'dark':user
  await scenario('role',async()=>{
   await login(user,'dark')
   await capture('home')
   if(user!=='targeter'){
    await click('Все разделы')
    await capture('menu')
    await visible('.erp-sidebar .access-role-card button').click()
    await capture('account',[320,390,768])
   }
   await page.context().close()
  })
 }
} finally {
 fs.writeFileSync(dir+'/results.json',JSON.stringify({records,failures,errors},null,2))
 console.log('REVIEW',records.length,JSON.stringify(failures),JSON.stringify([...new Set(errors)].slice(0,8)))
 await browser.close()
}
assert.equal(failures.length,0)
assert.equal(errors.length,0)
assert(records.every(row=>row.scroll<=row.width+1))

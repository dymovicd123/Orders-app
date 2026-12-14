import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crm-ui-'))
const fixture=String.raw`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {CrmSection} from './src/features/crm/CrmSection'
import {createDemoTasks} from './src/features/crm/crmDemoTasks'
const owners=[{id:11,name:'Менеджер А'},{id:12,name:'Менеджер Б'}],now='2026-12-14T09:00:00Z'
const id='00000000-0000-4000-8000-000000000001'
let leads=[{id,name:'Айгуль',phone:'+77001111111',source:'instagram',stage:'new',ownerId:11,ownerName:'Менеджер А',subject:'Красный жакет',nextAction:'Уточнить размер',dueDate:'2025-12-01',lossReason:'',revision:1,createdAt:now,updatedAt:now}]
let events={[id]:[{id:'1',kind:'created',actorName:'Администратор',body:'',fromStage:null,toStage:'new',fromOwner:null,toOwner:11,createdAt:now}]}
window.calls=[];window.orderSeeds=[];window.openedOrders=[];window.inboxConnected=false;window.inboxMessages=[];window.inboxRead=0;window.mediaFiles=[{id:'media-fixture',name:'large-video.mp4',mime:'video/mp4',kind:'video',bytes:8500000000,state:'ready',createdAt:now,conversationId:'thread-a',contactName:'Айгуль',references:2,protected:false}]
const convo={id:'thread-a',accountId:'account-a',channel:'whatsapp',accountLabel:'Тест WhatsApp',accountState:'connected',name:'Айгуль',leadId:id,leadName:'Айгуль',ownerName:'Менеджер А',lastAt:now,preview:'Есть голубой шапан?',unread:1};window.inboxMessages=[{seq:1,id:'message-a',direction:'in',body:'Есть голубой шапан?',kind:'text',origin:'provider',status:'received',occurredAt:now,actorName:'',replyToId:null}]
const customer={id:12,name:'Айгуль',phone:'77001111111',city:'Алматы',orderCount:1,totalAmount:42000,debtAmount:10000,returnAmount:0};const order={id:42,external_id:'O42',customer_phone:customer.phone,order_date:'2026-12-10',order_status:'active',shipping_status:'not_sent',total_amount:42000,debt_amount:10000,return_amount:0,itemsText:'Жилет',returns:[]};const details={ok:true,client:customer,orders:[order],totalOrderCount:1,hasMore:false}
const closed=l=>['won','lost'].includes(l.stage)
const mockTasks=createDemoTasks(leads)
async function apiFetch(input,init={}){const u=new URL(input,location.href),p=u.searchParams,m=init.method||'GET',body=typeof init.body==='string'?JSON.parse(init.body):{},key=u.pathname.split('/')[4];window.calls.push({path:u.pathname+u.search,method:m,body});if(u.pathname==='/api/crm/tasks'||u.pathname.startsWith('/api/crm/tasks/'))return mockTasks(u,init);if(u.pathname==='/api/crm/media/stats')return Response.json({ok:true,enabled:true,d1Bytes:200000000,d1Limit:10000000000,usedBytes:window.mediaFiles.reduce((n,f)=>n+f.bytes,0),reservedBytes:0,budgetBytes:10000000000,hardLimit:true,retentionDays:0,byKind:[{kind:'video',bytes:window.mediaFiles.reduce((n,f)=>n+f.bytes,0),count:window.mediaFiles.length}]});if(u.pathname==='/api/crm/media/files')return Response.json({ok:true,files:window.mediaFiles,hasMore:false});if(u.pathname==='/api/crm/media/files/media-fixture'&&m==='DELETE'){window.mediaFiles=[];return Response.json({ok:true,freedBytes:8500000000})}if(u.pathname==='/api/crm/media/capability')return Response.json({ok:true,enabled:true});if(u.pathname==='/api/crm/inbox')return Response.json({ok:true,accounts:window.inboxConnected?[{id:'account-a',channel:'whatsapp',label:'Тест WhatsApp',state:'connected'}]:[],conversations:window.inboxConnected?[{...convo,unread:window.inboxRead?0:1}]:[],hasMore:false});if(u.pathname==='/api/crm/inbox/thread-a/read'){window.inboxRead=body.throughSeq;return Response.json({ok:true})}if(u.pathname==='/api/crm/inbox/thread-a/messages'){if(!window.inboxMessages.some(x=>x.id===body.id))window.inboxMessages.push({seq:window.inboxMessages.length+1,id:body.id,direction:'out',body:body.body,kind:'text',origin:'crm',status:'queued',occurredAt:now,actorName:'Менеджер А',replyToId:body.replyToId});return Response.json({ok:true,messageId:body.id},{status:202})}if(u.pathname==='/api/crm/inbox/thread-a')return Response.json({ok:true,conversation:{...convo,unread:window.inboxRead?0:1},messages:window.inboxMessages,hasMore:false});if(u.pathname==='/api/clients')return Response.json({ok:true,clients:[customer],count:1});if(u.pathname==='/api/clients/12')return Response.json(details);if(u.pathname.endsWith('/customer'))return Response.json({ok:true,customer:key===id?details:null,ambiguous:false,linkedOrders:key===id?[{id:42,externalId:'O42',status:'active',shippingStatus:'not_sent',totalAmount:42000,customerChanged:0}]:[],hasMore:false});if(!key&&m==='GET'){const filtered=leads.filter(l=>(p.get('status')==='closed'?closed(l):p.get('status')==='all'?true:!closed(l))&&(!p.get('task')||p.get('task')==='overdue'&&l.dueDate==='2025-12-01')&&(!p.get('source')||p.get('source')===l.source)&&(!p.get('q')||l.name.toLowerCase().includes(p.get('q').toLowerCase())));const counts={};filtered.forEach(l=>counts[l.stage]=(counts[l.stage]||0)+1);return Response.json({ok:true,leads:filtered,owners,counts,total:filtered.length,hasMore:false})}if(!key&&m==='POST'){const lead={...body,ownerName:owners.find(x=>x.id===body.ownerId)?.name||'',revision:1,createdAt:now,updatedAt:now};leads.push(lead);events[lead.id]=[];return Response.json({ok:true,lead})}let lead=leads.find(l=>l.id===key);if(u.pathname.endsWith('/notes')){events[key].unshift({id:body.id,kind:'note',actorName:'Менеджер А',body:body.body,createdAt:now});return Response.json({ok:true})}if(m==='PATCH'){if(body.revision!==lead.revision)return Response.json({ok:false,message:'Конфликт'},{status:409});Object.assign(lead,body,{revision:lead.revision+1,ownerName:owners.find(x=>x.id===(body.ownerId??lead.ownerId))?.name||''});return Response.json({ok:true,lead})}return Response.json({ok:true,lead,events:events[key],hasMore:false})}
createRoot(document.getElementById('root')).render(<CrmSection apiFetch={apiFetch} isAdmin={true} onCreateOrder={seed=>window.orderSeeds.push(seed)} onOpenOrder={o=>window.openedOrders.push(o)}/>)
`
const bundle=await build({stdin:{contents:fixture,sourcefile:'crm-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,f.path.endsWith('.js')?'bundle.js':'bundle.css'),f.contents)
const checks=String.raw`
const q=s=>document.querySelector(s),btn=t=>[...document.querySelectorAll('button')].find(x=>(x.getAttribute('aria-label')||x.textContent.trim())===t),wait=n=>new Promise(r=>setTimeout(r,n)),check=(v,m)=>{if(!v)throw Error(m)}
const until=async(fn,msg)=>{for(let i=0;i<60;i++){if(fn())return;await wait(50)}throw Error(msg)}
const click=async(t)=>{await until(()=>btn(t)&&!btn(t).disabled,'button not ready '+t);btn(t).click();await wait(50)}
const inputFor=(label)=>[...document.querySelectorAll('label')].filter(l=>l.firstChild?.textContent?.trim()===label).find(l=>l.getClientRects().length>0)?.querySelector('input,select,textarea')
const change=async(el,v)=>{check(el,'missing field');const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await wait(50)}
(async()=>{try{
 await until(()=>q('.crm-stage-new .crm-lead'),'board missing')
 check(q('.crm-stage-new .crm-lead').textContent.includes('Айгуль'),'lead missing')
 check(q('.crm-shell[data-workspace=crm] .crm-sidebar a[href="#orders"]'),'separate CRM workspace / return switch missing')
 check(document.querySelectorAll('.crm-column').length===5,'active stages missing')
 await click('Список');await until(()=>q('.crm-list tbody tr'),'list missing')
 await click('Айгуль');await until(()=>inputFor('Этап'),'detail missing')
 await until(()=>q('.crm-task-panel .crm-task-row'),'task panel missing')
 await change(inputFor('Новая задача'),'Тестовая самостоятельная задача');await click('Добавить задачу');await until(()=>[...document.querySelectorAll('.crm-task-row')].some(r=>r.textContent.includes('Тестовая самостоятельная задача')),'task creation missing')
 const rowTask=()=>[...document.querySelectorAll('.crm-task-row')].find(r=>r.textContent.includes('Тестовая самостоятельная задача'))
 rowTask().querySelector('.crm-task-actions button').click();await until(()=>!rowTask(),'completed task still open');await change(q('.crm-task-panel select'),'done');await until(()=>rowTask(),'completed task missing');[...rowTask().querySelectorAll('button')].find(b=>b.textContent==='История').click();await until(()=>rowTask().querySelector('.crm-task-history')?.textContent.includes('Выполнена'),'completion history missing');rowTask().querySelector('.crm-task-actions button').click();await until(()=>!rowTask(),'reopened task still completed');await change(q('.crm-task-panel select'),'open');await until(()=>rowTask(),'reopened task missing');
 await until(()=>btn('Создать заказ')&&!btn('Создать заказ').disabled,'order handoff missing')
 await click('Создать заказ');check(window.orderSeeds[0]?.phone==='77001111111'&&window.orderSeeds[0]?.leadId&&window.orderSeeds[0]?.city==='Алматы','wrong handoff seed');await click('Открыть заказ');check(window.openedOrders[0]?.id===42,'linked order open missing')
 check(q('.crm-workspace.crm-focused')&&getComputedStyle(q('.crm-results-head')).display==='none','deal must have focused workspace')
 await change(inputFor('Этап'),'contacted')
 await click('Сохранить');await until(()=>window.calls.some(c=>c.method==='PATCH'&&c.body.stage==='contacted')&&inputFor('Этап')?.value==='contacted'&&!btn('Сохранить')?.disabled,'stage save missing')
 await change(inputFor('Что интересует'),'Черновик')
 await change(inputFor('Новая заметка'),'Уточнили размер')
 await click('Добавить заметку');await until(()=>[...document.querySelectorAll('.crm-events p')].some(e=>e.textContent==='Уточнили размер'),'note missing')
 check(inputFor('Что интересует').value==='Черновик','note erased unsaved form')
 await click('Закрыть');await until(()=>!q('.crm-detail'),'detail not closed')
 await click('+ Новый лид');await until(()=>inputFor('Имя / обращение'),'new form missing')
 await change(inputFor('Имя / обращение'),'Новый клиент')
 await change(inputFor('Источник'),'whatsapp')
 await change(inputFor('Ответственный'),'12')
 await click('Создать лид');await until(()=>window.calls.some(c=>c.method==='POST'&&c.body.name==='Новый клиент'&&c.body.ownerId===12)&&btn('Сохранить'),'create missing')
 await click('Закрыть');await until(()=>!q('.crm-detail'),'detail not closed')
 await click('Задачи');await until(()=>inputFor('Срок'),'tasks missing')
 await change(inputFor('Срок'),'overdue');await until(()=>q('.crm-list tbody tr')&&q('.crm-list').textContent.includes('Айгуль'),'overdue filter missing')
 check(!q('.crm-list').textContent.includes('Новый клиент'),'task incorrectly included')
 await click('Переписки');await until(()=>q('.crm-inbox'),'inbox missing')
 await until(()=>q('.crm-inbox').textContent.includes('Не подключён')&&q('.crm-inbox').textContent.includes('Нет переписок'),'disconnected inbox missing')
 check(!q('.crm-inbox textarea'),'fake message composer')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'mobile horizontal page overflow')
 window.inboxConnected=true;await click('Обновить');await until(()=>q('.crm-inbox-live .crm-conversation'),'server inbox missing');q('.crm-inbox-live .crm-conversation').click();await until(()=>q('.crm-chat-panel .crm-message')&&window.inboxRead===1,'live message and read cursor missing');
 await click('Ответить');await until(()=>q('.crm-reply-draft'),'reply missing');await change(q('textarea[aria-label="Сообщение клиенту"]'),'Проверка очереди');await click('Отправить');await until(()=>q('.crm-chat-panel').textContent.includes('В очереди'),'queued status missing');check(window.calls.some(c=>c.path==='/api/crm/inbox/thread-a/messages'&&c.body.replyToId==='message-a'),'reply request missing');await click('Открыть сделку');await until(()=>q('.crm-detail .crm-message')&&q('.crm-detail').textContent.includes('Проверка очереди'),'server timeline missing');await click('Закрыть');await until(()=>!q('.crm-detail'),'live deal did not close');window.inboxConnected=false;
 await click('Клиенты');await until(()=>q('.crm-customers .crm-conversation'),'customers missing');q('.crm-customers .crm-conversation').click();await until(()=>q('.crm-customer-detail').textContent.includes('O42'),'client order history missing');check(window.calls.some(c=>c.path.includes('/api/clients?')&&c.path.includes('salesChannel=retail')),'retail client filter missing');
 await click('Хранилище');await until(()=>q('.crm-storage-file')&&q('.crm-storage-alert'),'storage usage warning missing');check(q('.crm-storage').textContent.includes('8.50 ГБ'),'storage bytes missing');check(q('.crm-storage-warning'),'sidebar storage warning missing');await click('Выбрать доступные');await click('Удалить выбранные');await until(()=>q('.crm-storage-confirm'),'delete confirmation missing');check(window.mediaFiles.length===1,'file deleted before confirmation');await click('Подтвердить удаление');await until(()=>!window.mediaFiles.length&&q('.crm-storage').textContent.includes('Освобождено'),'storage cleanup missing');
 const beforeDemo=window.calls.length;
 await click('Демо-режим');await until(()=>q('.crm-shell[data-demo=true]')&&document.querySelectorAll('.crm-lead').length>=10,'demo populated board missing')
 check(q('.crm-demo-banner').textContent.includes('Вымышленные данные'),'demo boundary missing')
 q('.crm-stage-new .crm-lead').click();await until(()=>q('.crm-detail .crm-message'),'demo conversation missing in deal')
 await until(()=>q('.crm-task-panel .crm-task-row'),'demo task missing');await change(inputFor('Новая задача'),'Локальная демо задача');await click('Добавить задачу');await until(()=>q('.crm-task-panel')?.textContent.includes('Локальная демо задача'),'demo task creation missing')
 await change(q('textarea[aria-label="Тестовое сообщение"]'),'Проверка демо')
 await click('Отправить в демо');await until(()=>[...document.querySelectorAll('.crm-message')].some(e=>e.textContent.includes('Проверка демо')),'demo send not rendered')
 const dt=new DataTransfer();dt.items.add(new File(['demo attachment'],'demo-note.txt',{type:'text/plain'}));const picker=q('.crm-detail .crm-media-picker input[type=file]');picker.files=dt.files;picker.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>q('.crm-detail .crm-media-picker .crm-attachment'),'demo media preview missing');await click('Отправить в демо');await until(()=>q('.crm-detail .crm-message .crm-attachment a')?.textContent.includes('demo-note.txt'),'demo attachment missing');check(q('.crm-detail .crm-message .crm-attachment a').href.startsWith('blob:'),'demo attachment used remote storage');
 await click('Закрыть');await until(()=>!q('.crm-detail'),'demo detail not closed')
 await click('Хранилище');await until(()=>q('.crm-storage-file')&&q('.crm-storage-alert'),'demo storage missing');check(q('.crm-storage').textContent.includes('Демонстрационные файлы'),'demo storage boundary missing');check(q('.crm-storage').textContent.includes('demo-note.txt'),'demo upload missing from storage');check(q('.crm-storage-file input[disabled]'),'protected fixture missing');await click('Выбрать доступные');await click('Удалить выбранные');await until(()=>q('.crm-storage-confirm'),'demo delete confirmation missing');await click('Подтвердить удаление');await until(()=>q('.crm-storage').textContent.includes('Освобождено')&&!q('.crm-storage').textContent.includes('demo-note.txt'),'demo cleanup failed');check(document.querySelectorAll('.crm-storage-file').length===1,'protected fixture deleted');await until(()=>!q('.crm-storage-warning'),'demo storage warning not refreshed');await click('Воронка');await until(()=>q('.crm-stage-new .crm-lead'),'demo board missing after cleanup');q('.crm-stage-new .crm-lead').click();await until(()=>q('.crm-detail')?.textContent.includes('Вложение удалено'),'demo history lost deleted file');await click('Закрыть');await until(()=>!q('.crm-detail'),'demo detail did not close');
 await click('Переписки');await until(()=>q('.crm-conversation'),'demo inbox empty')
 q('.crm-conversation').click();await until(()=>q('.crm-chat-panel .crm-message'),'demo inbox conversation missing')
 await click('Открыть сделку');await until(()=>q('.crm-detail .crm-message'),'inbox-to-deal missing')
 await until(()=>btn('Создать заказ')?.disabled,'demo may not create a real order');await click('Клиенты');await until(()=>q('.crm-customers .crm-conversation'),'demo customers missing');q('.crm-customers .crm-conversation').click();await until(()=>q('.crm-customer-detail').textContent.includes('DEMO-'),'demo customer history missing');check(window.calls.length===beforeDemo,'demo leaked requests to actual API')
 document.documentElement.dataset.ordersTheme='dark';await wait(30)
 check(getComputedStyle(q('.crm-shell')).getPropertyValue('--crm-bg').trim()==='#151b23','dark theme not applied')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'demo mobile overflow')
 await click('Выйти из демо');await until(()=>q('.crm-shell[data-demo=false]')&&q('.crm-stage-contacted .crm-lead'),'real workspace not restored')
 check(!q('.crm-demo-banner')&&document.querySelectorAll('.crm-lead').length===2,'demo data leaked into real view')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script src="bundle.js"></script><script>'+checks+'</script>')
const server=spawn('python3',['-m','http.server','38981','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{for(const width of [390,1440]){const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size='+width+',900','--virtual-time-budget=20000','--dump-dom','http://127.0.0.1:38981/'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1500));assert.match(result.stdout,/data-pass="yes"/,result.stdout.match(/data-error="([^"]*)"/)?.[1]||result.stdout.slice(-3000))}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('CRM_BOARD_LIST_CREATE_EDIT_NOTES_TASKS_LIVE_INBOX_CUSTOMERS_MEDIA_STORAGE_MOBILE_DESKTOP_PASS')

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crm-ui-'))
// Load the same base styles as the host. ERP .card defaults affect the CRM toolbars.
const appCss=[...fs.readFileSync('src/App.tsx','utf8').matchAll(/^import '(\.\/[^']+\.css)'/gm)]
 .map(([,file])=>"import './src/"+file.slice(2)+"'").join('\n')
const fixture=String.raw`
import './src/index.css'
${appCss}
import React from 'react'
import {createRoot} from 'react-dom/client'
import {CrmSection} from './src/features/crm/CrmSection'
import {createDemoTasks} from './src/features/crm/crmDemoTasks'
import {createDemoDistribution} from './src/features/crm/crmDemoDistribution'
import {createDemoPipeline} from './src/features/crm/crmDemoPipeline'
import {createDemoManagement} from './src/features/crm/crmDemoManagement'
import {createDemoAnalytics} from './src/features/crm/crmDemoAnalytics'
const owners=[{id:11,name:'Менеджер А'},{id:12,name:'Менеджер Б'}],now=new Date().toISOString()
const id='00000000-0000-4000-8000-000000000001'
let leads=[{id,name:'Айгуль',phone:'+77001111111',source:'instagram',stage:'new',ownerId:11,ownerName:'Менеджер А',subject:'Красный жакет',nextAction:'Уточнить размер',dueDate:'2025-12-01',lossReason:'',revision:1,createdAt:now,updatedAt:now}]
let events={[id]:[{id:'1',kind:'created',actorName:'Администратор',body:'',fromStage:null,toStage:'new',fromOwner:null,toOwner:11,createdAt:now}]}
window.calls=[];window.orderSeeds=[];window.openedOrders=[];window.inboxConnected=false;window.inboxMessages=[];window.inboxRead=0;window.mediaFiles=[{id:'media-fixture',name:'large-video.mp4',mime:'video/mp4',kind:'video',bytes:8500000000,state:'ready',createdAt:now,conversationId:'thread-a',contactName:'Айгуль',references:2,protected:false}]
const convo={id:'thread-a',accountId:'account-a',channel:'whatsapp',accountLabel:'Тест WhatsApp',accountState:'connected',name:'Айгуль',leadId:id,leadName:'Айгуль',ownerName:'Менеджер А',lastAt:now,preview:'Есть голубой шапан?',unread:1};window.inboxMessages=[{seq:1,id:'message-a',direction:'in',body:'Есть голубой шапан?',kind:'text',origin:'provider',status:'received',occurredAt:now,actorName:'',replyToId:null}]
const customer={id:12,name:'Айгуль',phone:'77001111111',city:'Алматы',orderCount:1,totalAmount:42000,debtAmount:10000,returnAmount:0};const order={id:42,external_id:'O42',customer_phone:customer.phone,order_date:'2026-12-10',order_status:'active',shipping_status:'not_sent',total_amount:42000,debt_amount:10000,return_amount:0,itemsText:'Жилет',returns:[]};const details={ok:true,client:customer,orders:[order],totalOrderCount:1,hasMore:false}
const closed=l=>['won','lost'].includes(l.stage)
const mockTasks=createDemoTasks(leads)
const mockPipeline=createDemoPipeline()
const profiles=[]
let mockRules={revision:0,rules:{mode:'manual',members:[],accounts:[],schedule:false,tasks:[],managerMinutes:0,adminMinutes:0}}
const mockManagement=createDemoManagement(leads,owners,[],mockTasks)
const mockAnalytics=createDemoAnalytics(leads,owners,events,[],mockTasks)
const mockDistribution=createDemoDistribution(leads,owners,()=>{})
async function apiFetch(input,init={}){const u=new URL(input,location.href),p=u.searchParams,m=init.method||'GET',body=typeof init.body==='string'?JSON.parse(init.body):{},key=u.pathname.split('/')[4];window.calls.push({path:u.pathname+u.search,method:m,body});
 if(u.pathname==='/api/crm/bulk')return Response.json({ok:true,changed:body.items.length})
 if(u.pathname==='/api/crm/customers/12'){
  const row={threadId:convo.id,contactId:'person',contactName:customer.name,account:convo.accountLabel,channel:convo.channel,at:now}
  return Response.json({ok:true,items:p.has('q')?[row]:[row,{leadId:id,name:customer.name,stage:'new',at:now}],more:false})
 }
 if(u.pathname==='/api/crm/channels'){
 if(m==='POST'&&!p.has('check'))profiles.push({...body,revision:1,draft:true,state:'disconnected',pending:0,failed:0,sending:0,uncertain:0})
 return Response.json({ok:true,accounts:profiles,issues:[],hasMore:false})
}if(u.pathname==='/api/crm/automation'){
 if(m==='PATCH')mockRules={revision:body.revision+1,rules:body.rules}
 return Response.json({ok:true,pipelineId:p.get('pipeline'),managers:owners,accounts:[],...mockRules})
}if(u.pathname==='/api/crm/analytics'){
 const data=await (await mockAnalytics(u)).json()
 const account={id:'a',label:'Розница',channel:'whatsapp'}
 data.progress={stages:[{pipelineId:'default',stage:'contacted',count:3,averageSeconds:7200,maxSeconds:12600,hours:3,overdue:1}],
 delayed:[{id,name:'Айгуль',ownerName:'Менеджер А',stage:'contacted',pipelineId:'default',hours:3,seconds:12600}],
 automation:{assigned:3,waiting:1,tasks:5,completed:2,replies:2,orders:1,wonSeconds:86400},
 accounts:[{...account,threads:5,answered:3,replySeconds:285}],
 authors:[{...account,accountId:'a',actorId:12,actor:'Менеджер Б',messages:8,dialogs:3}]}
 return Response.json(data)
}if(u.pathname.startsWith('/api/crm/permissions')||u.pathname.startsWith('/api/crm/notifications'))return mockManagement(u,init);if(u.pathname==='/api/crm/pipeline')return mockPipeline(u,init);if(u.pathname==='/api/crm/distribution')return mockDistribution(u,init);if(u.pathname==='/api/crm/tasks'||u.pathname.startsWith('/api/crm/tasks/'))return mockTasks(u,init);if(u.pathname==='/api/crm/media/stats')return Response.json({ok:true,enabled:true,d1Bytes:200000000,d1Limit:10000000000,usedBytes:window.mediaFiles.reduce((n,f)=>n+f.bytes,0),reservedBytes:0,budgetBytes:10000000000,hardLimit:true,retentionDays:0,byKind:[{kind:'video',bytes:window.mediaFiles.reduce((n,f)=>n+f.bytes,0),count:window.mediaFiles.length}]});if(u.pathname==='/api/crm/media/files')return Response.json({ok:true,files:window.mediaFiles,hasMore:false});if(u.pathname==='/api/crm/media/files/media-fixture'&&m==='DELETE'){window.mediaFiles=[];return Response.json({ok:true,freedBytes:8500000000})}if(u.pathname==='/api/crm/media/capability')return Response.json({ok:true,enabled:true});if(u.pathname==='/api/crm/inbox')return Response.json({ok:true,accounts:window.inboxConnected?[{id:'account-a',channel:'whatsapp',label:'Тест WhatsApp',state:'connected'}]:[],conversations:window.inboxConnected?[...(p.get('leadId')?[{...convo,id:'thread-b',accountLabel:'Другой аккаунт'}]:[]),{...convo,unread:window.inboxRead?0:1}]:[],hasMore:false});if(u.pathname==='/api/crm/inbox/thread-a/read'){window.inboxRead=body.throughSeq;return Response.json({ok:true})}if(u.pathname==='/api/crm/inbox/thread-a/messages'){if(!window.inboxMessages.some(x=>x.id===body.id))window.inboxMessages.push({seq:window.inboxMessages.length+1,id:body.id,direction:'out',body:body.body,kind:'text',origin:'crm',status:'queued',occurredAt:now,actorName:'Менеджер А',replyToId:body.replyToId});return Response.json({ok:true,messageId:body.id},{status:202})}if(u.pathname==='/api/crm/inbox/thread-a')return Response.json({ok:true,conversation:{...convo,unread:window.inboxRead?0:1},messages:window.inboxMessages,hasMore:false});if(u.pathname==='/api/clients')return Response.json({ok:true,clients:[customer],count:1});if(u.pathname==='/api/clients/12')return Response.json(details);if(u.pathname.endsWith('/customer'))return Response.json({ok:true,customer:key===id?details:null,ambiguous:false,linkedOrders:key===id?[{id:42,externalId:'O42',status:'active',shippingStatus:'not_sent',totalAmount:42000,customerChanged:0}]:[],hasMore:false});if(!key&&m==='GET'){const filtered=leads.filter(l=>(p.get('status')==='closed'?closed(l):p.get('status')==='all'?true:!closed(l))&&(!p.get('task')||p.get('task')==='overdue'&&l.dueDate==='2025-12-01')&&(!p.get('source')||p.get('source')===l.source)&&(!p.get('q')||l.name.toLowerCase().includes(p.get('q').toLowerCase())));const counts={};filtered.forEach(l=>counts[l.stage]=(counts[l.stage]||0)+1);return Response.json({ok:true,leads:filtered,owners,counts,total:filtered.length,hasMore:false})}if(!key&&m==='POST'){const lead={...body,ownerName:owners.find(x=>x.id===body.ownerId)?.name||'',revision:1,createdAt:now,updatedAt:now};leads.push(lead);events[lead.id]=[];return Response.json({ok:true,lead})}let lead=leads.find(l=>l.id===key);if(u.pathname.endsWith('/notes')){events[key].unshift({id:body.id,kind:'note',actorName:'Менеджер А',body:body.body,createdAt:now});return Response.json({ok:true})}if(m==='PATCH'){if(body.revision!==lead.revision)return Response.json({ok:false,message:'Конфликт'},{status:409});Object.assign(lead,body,{revision:lead.revision+1,ownerName:owners.find(x=>x.id===(body.ownerId??lead.ownerId))?.name||''});return Response.json({ok:true,lead})}return Response.json({ok:true,lead,events:events[key],hasMore:false})}
createRoot(document.getElementById('root')).render(<CrmSection apiFetch={apiFetch} isAdmin={true} onCreateOrder={seed=>window.orderSeeds.push(seed)} onOpenOrder={o=>window.openedOrders.push(o)}/>)
`
const bundle=await build({stdin:{contents:fixture,sourcefile:'crm-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const f of bundle.outputFiles)fs.writeFileSync(path.join(dir,f.path.endsWith('.js')?'bundle.js':'bundle.css'),f.contents)
const checks=String.raw`
const q=s=>document.querySelector(s),btn=t=>[...document.querySelectorAll('button')].find(x=>x.getClientRects().length>0&&getComputedStyle(x).visibility!=='hidden'&&(x.getAttribute('aria-label')||x.textContent.trim())===t),wait=n=>new Promise(r=>setTimeout(r,n)),check=(v,m)=>{if(!v)throw Error(m)}
const until=async(fn,msg)=>{for(let i=0;i<60;i++){if(fn())return;await wait(50)}throw Error(msg)}
const click=async(t)=>{await until(()=>btn(t)&&!btn(t).disabled,'button not ready '+t);btn(t).click();await wait(50)}
const inputFor=(label)=>[...document.querySelectorAll('label')].filter(l=>l.firstChild?.textContent?.trim()===label).find(l=>l.getClientRects().length>0)?.querySelector('input,select,textarea')
const change=async(el,v)=>{check(el,'missing field');const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await wait(50)}
(async()=>{try{
 await until(()=>q('.crm-results-head button'),'workspace missing');if(window.innerWidth<=820){await until(()=>q('.crm-list'),'mobile CRM should default to table');await click('Доска')}await until(()=>q('.crm-stage-new .crm-lead'),'board missing')
 check(q('.crm-stage-new .crm-lead').textContent.includes('Айгуль'),'lead missing')
 await click('Выбрать сделки');await click('Выбрать все');await change(q('[aria-label="Новые теги"]'),'VIP')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'wide bulk toolbar')
 await click('Применить');check(q('[role=alertdialog]')&&!window.calls.some(c=>c.path==='/api/crm/bulk'),'bulk before confirmation')
 await click('Подтвердить действие');await until(()=>window.calls.some(c=>c.path==='/api/crm/bulk'&&c.body.tags[0]==='VIP'&&c.body.items[0].revision===1)&&q('.crm-stage-new .crm-lead'),'bulk missing')
 check(q('.crm-shell[data-workspace=crm] .crm-sidebar a[href="#orders"]'),'separate CRM workspace / return switch missing')
 check(document.querySelectorAll('.crm-column').length===5,'active stages missing');check(!q('.crm-nav button[aria-label="Права CRM"]')&&!q('.crm-nav button[aria-label="Распределение"]')&&q('.crm-bell'),'navigation not simplified')
 if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM')
 const beforePreview=window.calls.length
 await click('Импорт из amoCRM');await click('Проверить на примере')
 await until(()=>q('.crm-amo-flow')&&q('select[aria-label="Тестовый менеджер"]'),'amo preview missing')
 await change(q('select[aria-label="Тестовый менеджер"]'),'11')
 await click('Показать дозагрузку')
 await until(()=>q('.crm-amo-stats button[data-result=updated] strong')?.textContent==='2','delta preview missing')
 check(q('.crm-amo-stats button[data-result=review] strong').textContent==='0','unexpected mapping error')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'import preview overflow')
 await change(q('select[aria-label="Результат проверки"]'),'updated')
 check(document.querySelectorAll('.crm-amo-record').length===2,'import preview filter failed')
 check(!window.calls.slice(beforePreview).some(c=>c.method!=='GET'||c.path.includes('amo')),'preview attempted write or upload')
 await click('Очистить');check(!q('.crm-amo-record'),'import data retained after reset')
 await click('← Настройки');await click('Каналы связи')
 await click('+ Добавить канал');await change(inputFor('Название аккаунта'),'Розница')
 await click('Добавить');await until(()=>q('.crm-channel-state')?.textContent==='Ожидает подключения','draft account is not offline')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'wide channels page')
 await click('Выбрать воронку')
 await until(()=>inputFor('Способ назначения'),'rules not loaded')
 await change(inputFor('Способ назначения'),'round')
 await until(()=>q('.crm-rule-members input'),'managers missing');q('.crm-rule-members input').click()
 await change(inputFor('После ответа клиенту'),'contacted')
 await change(inputFor('После оформления заказа'),'won')
 check(q('.crm-progress-warn'),'close warning missing')
 await click('+ Добавить срок');await change(inputFor('Срок, часов'),'4')
 await click('+ Добавить задачу');await change(inputFor('Задача'),'Позвонить');await click('Обновить')
 await until(()=>q('.crm-automation [role=alertdialog]'),'confirmation missing')
 await click('Отмена');check(inputFor('Задача').value==='Позвонить','task draft lost');await click('Сохранить правила')
 await until(()=>q('.crm-automation [role=status]'),'automation was not saved')
 const toolbar=q('.crm-rule-head')
 check(getComputedStyle(toolbar).flexDirection==='row'&&Math.abs(toolbar.getBoundingClientRect().left-toolbar.firstChild.getBoundingClientRect().left)<25,'misaligned automation toolbar')
 check(q('.crm-automation').scrollWidth<=q('.crm-automation').clientWidth+1,'automation overflow')
 await click('← Каналы связи');await click('← Настройки');await click('Автоматизация');await until(()=>inputFor('Задача')?.value==='Позвонить','task missing after reload')
 check(inputFor('После ответа клиенту').value==='contacted'&&inputFor('Срок, часов').value==='4'&&inputFor('После оформления заказа').value==='won','automation options lost')
 await click('← Настройки');await click('Воронки и этапы');await until(()=>q('input[aria-label="Название этапа working"]'),'pipeline settings missing');await change(q('input[aria-label="Название этапа working"]'),'Обработка');await click('Ниже working');await click('Сохранить изменения');await click('Сделки');await until(()=>q('.crm-stage-working .crm-column-head').textContent.includes('Обработка'),'stage rename missing');check(document.querySelectorAll('.crm-column')[1].classList.contains('crm-stage-contacted'),'stage order not changed');
 await click('Список');await until(()=>q('.crm-list tbody tr'),'list missing')
 await click('Айгуль');await until(()=>q('.crm-deal-summary'),'detail missing');check(!inputFor('Этап'),'edit form exposed by default')
 check(q('.crm-deal-summary [data-source=instagram]')?.textContent.includes('Instagram'),'source label missing')
 await until(()=>q('[aria-label="Сменить ответственного"] option[value="12"]'),'manager list missing')
 await change(q('[aria-label="Сменить ответственного"]'),'12')
 await click('Передать сделку')
 await until(()=>window.calls.some(c=>c.method==='PATCH'&&c.body.ownerId===12&&c.body.revision===1)&&q('.crm-direct')&&!q('.crm-direct-save'),'owner not changed from deal')
 await until(()=>q('[aria-label="Сменить ответственного"] option[value="11"]')&&!q('[aria-label="Сменить ответственного"]').disabled,'manager missing after handover')
 await change(q('[aria-label="Сменить ответственного"]'),'11');await click('Передать сделку')
 await until(()=>!q('.crm-direct-save'),'owner not restored')
 await change(q('[aria-label="Сменить этап"]'),'working');await click('Сохранить изменения')
 await until(()=>!q('.crm-direct-save')&&q('[aria-label="Сменить этап"]').value==='working','direct stage not applied')
 await click('Редактировать сделку');await until(()=>inputFor('Этап'),'edit missing')
 const fields=q('.crm-edit-fields .crm-fields'),footer=q('.crm-edit-footer')
 fields.scrollTop=fields.scrollHeight
 check(footer.getBoundingClientRect().top>=fields.getBoundingClientRect().bottom-1&&q('.crm-order-action').getBoundingClientRect().bottom<=fields.getBoundingClientRect().top+1,'order or save covered by editor')
 await click('Задачи по сделке')
 await until(()=>q('.crm-task-panel .crm-task-row'),'task panel missing')
 await click('+ Задача');await change(inputFor('Новая задача'),'Тестовая самостоятельная задача');await click('Добавить задачу');await until(()=>[...document.querySelectorAll('.crm-task-row')].some(r=>r.textContent.includes('Тестовая самостоятельная задача')),'task creation missing')
 const rowTask=()=>[...document.querySelectorAll('.crm-task-row')].find(r=>r.textContent.includes('Тестовая самостоятельная задача'))
 rowTask().querySelector('.crm-task-actions button').click();await until(()=>!rowTask(),'completed task still open');await change(q('.crm-task-panel select'),'done');await until(()=>rowTask(),'completed task missing');[...rowTask().querySelectorAll('button')].find(b=>b.textContent==='История').click();await until(()=>rowTask().querySelector('.crm-task-history')?.textContent.includes('Выполнена'),'completion history missing');rowTask().querySelector('.crm-task-actions button').click();await until(()=>!rowTask(),'reopened task still completed');await change(q('.crm-task-panel select'),'open');await until(()=>rowTask(),'reopened task missing');
 await until(()=>btn('Создать заказ')&&!btn('Создать заказ').disabled,'order handoff missing')
 await click('Создать заказ');check(window.orderSeeds[0]?.phone==='77001111111'&&window.orderSeeds[0]?.leadId&&window.orderSeeds[0]?.city==='Алматы','wrong handoff seed');await click('Открыть заказ');check(window.openedOrders[0]?.id===42,'linked order open missing')
 check(q('.crm-workspace.crm-focused')&&getComputedStyle(q('.crm-results-head')).display==='none','deal must have focused workspace')
 await change(inputFor('Этап'),'contacted')
 await click('Сохранить');await until(()=>window.calls.some(c=>c.method==='PATCH'&&c.body.stage==='contacted')&&q('.crm-deal-summary .crm-stage-pill')?.value==='contacted','stage save missing');await click('Редактировать сделку');await click('Заметки')
 await change(inputFor('Что интересует'),'Черновик')
 await change(inputFor('Новая заметка'),'Уточнили размер')
 await click('Добавить заметку');await until(()=>[...document.querySelectorAll('.crm-events p')].some(e=>e.textContent==='Уточнили размер'),'note missing')
 check(inputFor('Что интересует').value==='Черновик','note erased unsaved form')
 await click('← К сделкам');check(q('[role=alertdialog]'),'dirty deal closed without confirmation')
 await click('Отмена');check(inputFor('Что интересует').value==='Черновик','cancel discarded draft')
 await click('← К сделкам');await click('Подтвердить действие');await until(()=>!q('.crm-detail'),'detail not closed')
 await click('+ Новая сделка');await until(()=>inputFor('Имя / обращение'),'new form missing')
 await change(inputFor('Имя / обращение'),'Новый клиент')
 await change(inputFor('Источник'),'whatsapp')
 await change(inputFor('Ответственный'),'12')
 await click('Создать сделку');await until(()=>window.calls.some(c=>c.method==='POST'&&c.body.name==='Новый клиент'&&c.body.ownerId===12)&&q('.crm-deal-summary'),'create missing')
 await click('← К сделкам');await until(()=>!q('.crm-detail'),'detail not closed')
 await click('Сделки');await click('Распределение сделок');await until(()=>q('.crm-distribution')?.textContent.includes('Нагрузка менеджеров'),'distribution missing');check(q('.crm-distribution .crm-segment button[aria-pressed=true]')?.textContent.includes('Все открытые'),'default filter hides assigned deals');await until(()=>q('.crm-distribution-row'),'assigned rows missing');check(document.querySelectorAll('.crm-distribution-row').length===2,'assigned deals missing')
 q('.crm-route-selection input').click();await wait(50)
 await change(q('[aria-label="Новый ответственный"]'),'11')
 await click('Передать · 1');check(q('[role=alertdialog]'),'batch handoff missing confirmation')
 await click('Отмена');await click('Снять выбор')
 await click('Айгуль');await until(()=>q('.crm-direct'),'distribution detail missing')
 await click('← К распределению');await until(()=>q('.crm-distribution-row'),'distribution lost after return')
 await click('Нераспределённые диалоги');await until(()=>window.calls.some(c=>c.path.includes('/api/crm/inbox?unassigned=1')),'unassigned inbox filter missing');
 await click('Задачи');await until(()=>q('.crm-task-panel'),'tasks missing');await click('+ Задача');await change(q('[aria-label="Поиск сделки для задачи"]'),'Айгуль')
 await until(()=>q('.crm-task-picker div>button strong')?.textContent==='Айгуль','task deal picker missing')
 q('.crm-task-picker div>button strong').click()
 await until(()=>inputFor('Новая задача'),'direct task form missing')
 await change(inputFor('Новая задача'),'Проба из списка');await click('Добавить задачу')
 await until(()=>q('.crm-task-panel').textContent.includes('Проба из списка')&&window.calls.some(c=>c.path==='/api/crm/tasks'&&c.body?.title==='Проба из списка'&&c.body.leadId===window.orderSeeds[0].leadId),'new task linked to wrong deal')
 await until(()=>q('.crm-work-owner select')&&q('.crm-work [data-kind=contact]'),'work owner or contacts missing')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'work list overflow')
 q('.crm-work-filters [data-bucket=overdue]').click()
 await until(()=>q('.crm-work [data-kind=contact]')?.textContent.includes('Айгуль')&&!q('.crm-work').textContent.includes('Проба из списка'),'overdue filter missing')
 await click('Перенести');await until(()=>inputFor('Новая дата'),'date picker missing');await click('Отмена')
 q('.crm-work [data-kind=contact] .crm-work-link').click()
 await until(()=>btn('← К задачам'),'work deal missing')
 await click('← К задачам');await until(()=>q('.crm-work-filters [data-bucket=overdue][aria-pressed=true]'),'work filter lost')
 await click('Сообщения');await until(()=>q('.crm-inbox'),'inbox missing')
 await until(()=>q('.crm-inbox').textContent.includes('Не подключён')&&q('.crm-inbox').textContent.includes('Нет переписок'),'disconnected inbox missing')
 check(!q('.crm-inbox textarea'),'fake message composer')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'mobile horizontal page overflow')
 window.inboxConnected=true;await click('Обновить');await until(()=>q('.crm-inbox-live .crm-conversation'),'server inbox missing');q('.crm-inbox-live .crm-conversation').click();await until(()=>q('.crm-chat-panel .crm-message')&&window.inboxRead===1,'live message and read cursor missing');
 await click('Быстрые действия');await until(()=>q('.crm-quick-deal .crm-create-order'),'quick deal missing');await until(()=>!q('.crm-quick-deal .crm-create-order').disabled,'quick order unavailable');await change(q('select[aria-label="Этап в переписке"]'),'offer');await click('Сохранить этап');await until(()=>window.calls.some(c=>c.method==='PATCH'&&c.body.stage==='offer')&&!q('.crm-quick-deal .crm-create-order')?.disabled,'quick stage not saved');await change(q('select[aria-label="Этап в переписке"]'),'contacted');await click('Сохранить этап');await until(()=>window.calls.filter(c=>c.method==='PATCH'&&c.body.stage==='contacted').length>=2&&!q('.crm-quick-deal .crm-create-order')?.disabled,'quick stage not restored');await click('Закрыть сведения');await click('Ответить');await until(()=>q('.crm-reply-draft'),'reply missing');await change(q('textarea[aria-label="Сообщение клиенту"]'),'Проверка очереди');await click('Отправить');await until(()=>q('.crm-chat-panel').textContent.includes('В очереди'),'queued status missing');check(window.calls.some(c=>c.path==='/api/crm/inbox/thread-a/messages'&&c.body.replyToId==='message-a'),'reply request missing');window.inboxMessages.push(...Array.from({length:18},(_,n)=>({...window.inboxMessages[0],seq:n+3,id:'history-'+n,body:'История '+n})))
 await click('Обновить переписку');await until(()=>q('.crm-chat-stream').textContent.includes('История 17'),'long thread missing')
 q('.crm-chat-stream').scrollTop=80
 await change(q('.crm-chat-panel textarea[aria-label="Сообщение клиенту"]'),'Сохранить ответ')
 check(q('.crm-full-deal-link.primary')?.getBoundingClientRect().width>90,'deal action is not prominent')
 await click('Открыть сделку');await until(()=>q('.crm-detail .crm-message')&&q('.crm-detail').textContent.includes('Проверка очереди'),'server timeline missing');
 const events=q('.crm-detail .crm-events')
 check(events.scrollHeight>events.clientHeight&&events.scrollHeight-events.scrollTop-events.clientHeight<3,'deal opened at old messages')
 check(q('.crm-deal-thread-select select').value==='thread-a'&&!window.calls.some(c=>c.path.includes('thread-b')),'wrong account opened')
 check(q('.crm-detail textarea[aria-label="Сообщение клиенту"]').value==='Сохранить ответ','chat draft missing in deal')
 await change(q('.crm-detail textarea[aria-label="Сообщение клиенту"]'),'Ответ после проверки')
 await click('← К переписке');await until(()=>!q('.crm-detail')&&q('.crm-chat-panel textarea')?.value==='Ответ после проверки','chat state lost');await wait(100)
 check(Math.abs(q('.crm-chat-stream').scrollTop-80)<3,'reading position lost')
 window.inboxConnected=false;
 await click('Клиенты');await until(()=>q('.crm-customers .crm-conversation'),'customers missing');q('.crm-customers .crm-conversation').click();await until(()=>q('.crm-customer-detail').textContent.includes('O42'),'client order history missing');check(window.calls.some(c=>c.path.includes('/api/clients?')&&c.path.includes('salesChannel=retail')),'retail client filter missing');
 await until(()=>q('.crm-average')&&document.querySelectorAll('.crm-activity-row').length===2,'customer conversations and deals missing')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'wide customer profile')
 await click('Привязать контакт');await click('Привязать');check(q('[role=alertdialog]'),'contact confirmation missing')
 await click('Подтвердить действие');await until(()=>window.calls.some(c=>c.path==='/api/crm/customers/12'&&c.body.contactId==='person'&&c.body.action==='link'),'contact link missing')

 if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM');await click('Хранилище');await until(()=>q('.crm-storage-file')&&q('.crm-storage-alert'),'storage usage warning missing');check(q('.crm-storage').textContent.includes('8.50 ГБ'),'storage bytes missing');check(q('.crm-storage-warning'),'sidebar storage warning missing');check(!q('.crm-storage-options').open,'storage policy should be collapsed')
 await click('Выбрать доступные');await click('Удалить выбранные');await click('Снять выбор')
 check(!q('.crm-storage-confirm')&&!q('.crm-storage-file input').checked,'stale deletion confirmation')
 await click('Выбрать доступные');await click('Удалить выбранные');await until(()=>q('.crm-storage-confirm'),'delete confirmation missing');check(window.mediaFiles.length===1,'file deleted before confirmation');await click('Подтвердить удаление');await until(()=>!window.mediaFiles.length&&q('.crm-storage').textContent.includes('Освобождено'),'storage cleanup missing');
 if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM');await click('Права CRM');await until(()=>q('.crm-permission-row input'),'permissions missing');const perm=q('.crm-permission-row input');perm.click();await click('Сохранить права');await until(()=>window.calls.some(c=>c.path==='/api/crm/permissions'&&c.method==='PATCH'&&c.body.mask===30),'permission not saved');
 await click('Уведомления');await until(()=>q('.crm-notification-row'),'notifications missing');await click('Отметить видимые прочитанными');await until(()=>q('.crm-management h3')?.textContent.includes('непрочитано 0'),'notifications not read');
 if(window.innerWidth<=820&&!btn('Аналитика'))await click('Другие разделы CRM');await click('Аналитика');await until(()=>q('.crm-analytics-stage'),'analytics missing');await click('Сроки и автоматизация')
 await until(()=>q('.crm-progress-row')&&btn('Открыть сделку'),'stage delays missing')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'wide delay report')
 await click('Аккаунты');await until(()=>q('.crm-analytics').textContent.includes('Менеджер Б')&&q('.crm-analytics').textContent.includes('WhatsApp · Розница'),'account performance missing')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'wide channels report')
 await click('Менеджеры');await until(()=>q('.crm-analytics-table tbody tr'),'manager analytics missing');check(document.documentElement.scrollWidth<=window.innerWidth+2,'analytics page overflow');await click('Источники');await until(()=>q('.crm-analytics-table tbody tr'),'source analytics missing');await click('Заказы CRM');await until(()=>q('.crm-analytics').textContent.includes('Заказы, оформленные в выбранный период'),'order analytics missing');await click('По дате обращения');check(q('.crm-analytics').textContent.includes('Все заказы по сделкам')&&!q('.crm-analytics').textContent.includes('Не складывать'),'sales switch missing');await click('Задачи и ответы');await until(()=>q('.crm-analytics').textContent.includes('Нет данных'),'missing response sample rendered as zero');q('.crm-analytics .crm-bulk summary').click();await change(q('select[aria-label="Источник аналитики CRM"]'),'telegram');await until(()=>window.calls.some(c=>c.path.includes('/api/crm/analytics?')&&c.path.includes('source=telegram'))&&q('.crm-analytics-tabs'),'analytics filter missing');
 const beforeDemo=window.calls.length;
 if(window.innerWidth<=820&&!btn('Демо-режим'))await click('Другие разделы CRM');await click('Демо-режим');await until(()=>q('.crm-shell[data-demo=true]')&&q('.crm-results-head button'),'demo workspace missing');if(window.innerWidth<=820)await click('Доска');await until(()=>document.querySelectorAll('.crm-lead').length>=10,'demo populated board missing')
 check(q('.crm-demo-banner').textContent.includes('Вымышленные данные'),'demo boundary missing')
 if(window.innerWidth<=820&&!btn('Аналитика'))await click('Другие разделы CRM');await click('Аналитика');await until(()=>q('.crm-analytics-stage'),'demo analytics missing');check(q('.crm-analytics').textContent.includes('Демонстрационные данные'),'demo analytics boundary missing');await click('Заказы CRM');await click('По дате обращения');await until(()=>q('.crm-analytics').textContent.includes('Все заказы по сделкам'),'demo sales missing');await click('Сделки');
 await click('Уведомления');await until(()=>q('.crm-notification-row'),'demo notifications missing');if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM');await click('Права CRM');await until(()=>q('.crm-permission-row input'),'demo permissions missing');check(q('.crm-permission-row input').checked,'live permission leaked into demo');await click('Сделки');
 if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM');await click('Воронки и этапы');await until(()=>q('input[aria-label="Название этапа working"]'),'demo pipeline settings missing');check(q('input[aria-label="Название этапа working"]').value==='В работе','live settings leaked into demo');await change(q('input[aria-label="Название этапа working"]'),'Демо обработка');await click('Сохранить изменения');await click('Сделки');await until(()=>q('.crm-stage-working .crm-column-head')?.textContent.includes('Демо обработка'),'demo pipeline not saved');
 await click('+ Создать воронку')
 await change(inputFor('Название воронки'),'Примерки');await click('+ Добавить этап')
 await change(q('input[placeholder="Название этапа"][aria-label^="Название этапа s_"]'),'В бутике')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'pipeline editor overflow')
 await click('Создать воронку')
 await until(()=>q('select[aria-label="Воронка продаж"]')?.selectedOptions[0].text==='Примерки','new board not selected')
 await change(q('select[aria-label="Воронка продаж"]'),'default')
 await until(()=>q('.crm-stage-new .crm-lead'),'demo board missing')
 q('.crm-stage-new .crm-lead').click();await click('Редактировать сделку')
 await change(inputFor('Теги'),'VIP, Примерка, vip')
 await click('+ Добавить поле');await change(q('[aria-label="Название поля 1"]'),'Город');await change(q('[aria-label="Значение поля 1"]'),'Кызылорда')
 const flow=inputFor('Воронка');check(flow.options[1].text==='Примерки','pipeline label missing')
 await change(flow,flow.options[1].value)
 const stage=inputFor('Этап'),custom=[...stage.options].find(o=>o.text==='В бутике')
 check(custom,'custom stage missing');await change(stage,custom.value);await click('Сохранить')
 await until(()=>q('.crm-stage-pill')?.value===custom.value&&q('.crm-position')?.textContent.includes('Примерки'),'deal move failed')
 await click('← К сделкам')
 await until(()=>q('.crm-stage-'+custom.value+' .crm-lead'),'custom column empty')
 check(document.querySelectorAll('.crm-lead').length===1,'pipeline filter leaked')
 check(document.querySelectorAll('.crm-lead .crm-tags>span').length===2,'tag normalization')
 await click('Фильтры');await change(inputFor('Тег'),'другой');await until(()=>!q('.crm-lead')&&q('.crm-board'),'tag filter failed')
 await change(inputFor('Тег'),'vip');await until(()=>q('.crm-lead'),'case insensitive tag missing')
 await click('Сбросить');await wait(300)
 q('.crm-stage-'+custom.value+' .crm-lead').click();await click('История')
 await until(()=>q('.crm-extra-values')?.textContent.includes('Кызылорда')&&q('.crm-events .crm-message'),'deal fields or conversation missing from history')
 await until(()=>q('.crm-event')?.parentElement.textContent.includes('Примерки · В бутике'),'pipeline history missing')
 await click('Задачи по сделке');await until(()=>q('.crm-task-panel .crm-task-row'),'lost task after move')
 await click('Редактировать сделку');await change(inputFor('Воронка'),'default');await click('Сохранить')
 await until(()=>q('.crm-stage-pill')?.value==='new'&&q('.crm-position')?.textContent.includes('Продажи'),'transfer back missing')
 await click('← К сделкам')
 await until(()=>q('.crm-stage-new .crm-lead'),'missing default pipeline')
 await click('Сделки');await click('Распределение сделок');await until(()=>q('.crm-distribution-row'),'demo distribution missing');const distributed=[...document.querySelectorAll('.crm-distribution-row')].find(r=>r.querySelector('button').textContent==='Айгуль');const distributionName=distributed.querySelector('button').textContent;await change(distributed.querySelector('select'),'9001');distributed.querySelector('.primary').click();await until(()=>q('.crm-distribution [role=status]')&&[...document.querySelectorAll('.crm-distribution-row')].some(r=>r.querySelector('button').textContent===distributionName&&r.querySelector('select').value==='9001'),'demo assignment not applied')
 const assigned=[...document.querySelectorAll('.crm-distribution-row')].find(r=>r.querySelector('button').textContent===distributionName)
 await change(assigned.querySelector('select'),'9002');assigned.querySelector('.primary').click()
 await until(()=>!q('.crm-distribution .crm-route-search button:last-child').disabled&&assigned.querySelector('select').value==='9002','demo reassignment failed');await click('Сделки');await until(()=>q('.crm-stage-new .crm-lead'),'board missing after distribution');
 q('.crm-stage-new .crm-lead').click();await until(()=>q('.crm-detail .crm-message'),'demo conversation missing in deal')
 await click('Задачи по сделке');await until(()=>q('.crm-task-panel .crm-task-row'),'demo task missing');await click('+ Задача');await change(inputFor('Новая задача'),'Локальная демо задача');await click('Добавить задачу');await until(()=>q('.crm-task-panel')?.textContent.includes('Локальная демо задача'),'demo task creation missing')
 const reply=q('textarea[aria-label="Тестовое сообщение"]')
 const beforeCount=document.querySelectorAll('.crm-message').length
 await change(reply,'Начало');await click('Шаблоны ответов');await click('Қазақша');await click('Қай қалаға жеткізу керек?')
 check(reply.value.includes('Начало')&&reply.value.includes('Қай қалаға жеткізу керек?')&&document.querySelectorAll('.crm-message').length===beforeCount,'template sent or discarded draft')
 await change(reply,'Проверка демо')
 await click('Отправить в демо');await until(()=>[...document.querySelectorAll('.crm-message')].some(e=>e.textContent.includes('Проверка демо')),'demo send not rendered')
 const dt=new DataTransfer();dt.items.add(new File(['demo attachment'],'demo-note.txt',{type:'text/plain'}));const picker=q('.crm-detail .crm-media-picker input[type=file]');picker.files=dt.files;picker.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>q('.crm-detail .crm-media-picker .crm-attachment'),'demo media preview missing');await click('Отправить в демо');await until(()=>q('.crm-detail .crm-message .crm-attachment a')?.textContent.includes('demo-note.txt'),'demo attachment missing');check(q('.crm-detail .crm-message .crm-attachment a').href.startsWith('blob:'),'demo attachment used remote storage');
 await click('← К сделкам');await until(()=>!q('.crm-detail'),'demo detail not closed')
 if(window.innerWidth<=820&&!btn('Настройки CRM'))await click('Другие разделы CRM');await click('Настройки CRM');await click('Хранилище');await until(()=>q('.crm-storage-file')&&q('.crm-storage-alert'),'demo storage missing');check(q('.crm-storage').textContent.includes('Демонстрационные файлы'),'demo storage boundary missing');check(q('.crm-storage').textContent.includes('demo-note.txt'),'demo upload missing from storage');check(q('.crm-storage-file input[disabled]'),'protected fixture missing');await click('Выбрать доступные');await click('Удалить выбранные');await until(()=>q('.crm-storage-confirm'),'demo delete confirmation missing');await click('Подтвердить удаление');await until(()=>q('.crm-storage').textContent.includes('Освобождено')&&!q('.crm-storage').textContent.includes('demo-note.txt'),'demo cleanup failed');check(document.querySelectorAll('.crm-storage-file').length===1,'protected fixture deleted');await until(()=>!q('.crm-storage-warning'),'demo storage warning not refreshed');await click('Сделки');await until(()=>q('.crm-stage-new .crm-lead'),'demo board missing after cleanup');q('.crm-stage-new .crm-lead').click();await until(()=>q('.crm-detail')?.textContent.includes('Вложение удалено'),'demo history lost deleted file');await click('← К сделкам');await until(()=>!q('.crm-detail'),'demo detail did not close');
 await click('Задачи')
 await until(()=>q('.crm-work [data-kind=waiting] .primary'),'demo waiting chat missing')
 const waitingName=q('.crm-work [data-kind=waiting] .crm-work-link').textContent.split(' · ')[0]
 q('.crm-work [data-kind=waiting] .primary').click()
 await until(()=>q('.crm-chat-header strong')?.textContent===waitingName,'reply opened wrong conversation')
 await change(q('.crm-chat-panel textarea'),'Ответ из списка задач')
 await click('Отправить в демо')
 await until(()=>q('.crm-chat-panel').textContent.includes('Ответ из списка задач'),'reply not sent from tasks')
 await click('Задачи')
 await until(()=>q('.crm-work [data-kind=waiting]'),'waiting list not restored')
 check(![...document.querySelectorAll('.crm-work [data-kind=waiting] .crm-work-link')].some(b=>b.textContent.startsWith(waitingName+' · ')),'answered chat still in queue')
 const contacts=()=>document.querySelectorAll('.crm-work [data-kind=contact]')
 const previousCount=contacts().length
 await click('Перенести')
 await change(inputFor('Новая дата'),'2099-11-12')
 await click('Сохранить')
 await until(()=>q('.crm-work').textContent.includes('12.11.2099'),'contact date was not persisted')
 await click('Связались')
 await until(()=>contacts().length===previousCount-1,'contact not cleared')
 await click('Сообщения');await until(()=>q('.crm-conversation'),'demo inbox empty')
 q('.crm-conversation').click();await until(()=>q('.crm-chat-panel .crm-message'),'demo inbox conversation missing')
 await click('Открыть сделку');await until(()=>q('.crm-detail .crm-message'),'inbox-to-deal missing')
 await click('← К переписке');check(q('.crm-chat-panel .crm-message')?.getClientRects().length,'demo thread lost')
 await click('Открыть сделку');await until(()=>q('.crm-detail .crm-message'),'demo deal did not reopen')
 await until(()=>btn('Создать заказ')?.disabled,'demo may not create a real order');await click('Клиенты');await until(()=>q('.crm-customers .crm-conversation'),'demo customers missing');q('.crm-customers .crm-conversation').click();await until(()=>q('.crm-customer-detail').textContent.includes('DEMO-'),'demo customer history missing');check(window.calls.length===beforeDemo,'demo leaked requests to actual API')
 document.documentElement.dataset.ordersTheme='dark';await wait(30)
 check(getComputedStyle(q('.crm-shell')).getPropertyValue('--crm-bg').trim()==='#151b23','dark theme not applied')
 check(document.documentElement.scrollWidth<=window.innerWidth+2,'demo mobile overflow')
 if(window.innerWidth<=820&&!btn('Выйти из демо'))await click('Другие разделы CRM');await click('Выйти из демо');await until(()=>q('.crm-shell[data-demo=false]')&&q('.crm-results-head button'),'real workspace not restored');if(window.innerWidth<=820)await click('Доска');await until(()=>q('.crm-stage-contacted .crm-lead'),'real board not restored')
 check(!q('.crm-demo-banner')&&document.querySelectorAll('.crm-lead').length===2,'demo data leaked into real view')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.error=e.message}})()
`
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script src="bundle.js"></script><script>'+checks+'</script>')
fs.writeFileSync(path.join(dir,'host.html'),`<!doctype html><meta charset="utf-8"><body><iframe style="border:0"></iframe><script>const frame=document.querySelector('iframe');frame.style.width=new URLSearchParams(location.search).get('width')+'px';frame.style.height='900px';frame.src='index.html';setInterval(()=>{const d=frame.contentDocument?.body?.dataset;if(d?.pass)document.body.dataset.pass=d.pass;if(d?.error)document.body.dataset.error=d.error},50)</script>`)
const server=spawn('python3',['-m','http.server','38981','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
try{for(const width of [360,390,430,768,1440]){const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=1500,950','--virtual-time-budget=35000','--dump-dom','http://127.0.0.1:38981/host.html?width='+width],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1500));assert.match(result.stdout,/data-pass="yes"/,width+' '+(result.stdout.match(/data-error="([^"]*)"/)?.[1]||result.stdout.slice(-3000)))}}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
console.log('CRM_BOARD_LIST_CREATE_EDIT_NOTES_TASKS_LIVE_INBOX_CUSTOMERS_MEDIA_STORAGE_MOBILE_DESKTOP_PASS')

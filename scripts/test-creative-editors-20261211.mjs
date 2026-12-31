import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
const table=fs.readFileSync('src/features/sections/OrdersTableSection.tsx','utf8'),editor=fs.readFileSync('src/features/sections/OrderEditorSection.tsx','utf8'),app=fs.readFileSync('src/App.tsx','utf8')
assert(table.includes("order.sales_channel!=='wholesale'&&extraActionsOrderId===order.id"))
assert(table.includes('Изменить крео</button>')&&table.includes('<OrderCreativeCorrectionModal'))
assert(editor.includes("selectedOrder.sales_channel!=='wholesale'&&<OrderCreativeCorrection"))
assert(editor.includes('||creativePending}'))
assert.match(app, /<OrderEditorSection ctx=\{\{[^}]*\baddEditorItem,\s*apiFetch,/, 'Full editor must receive creative API access')
assert(editor.indexOf('Имя клиента')<editor.indexOf('Телефон клиента'))
assert(editor.indexOf('Телефон клиента')<editor.indexOf('<OrderCreativeCorrection key='))
assert(editor.indexOf('<OrderCreativeCorrection key=')<editor.indexOf('<span>Город</span>'))
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'creative-editors-'))
const fixture=[
 "import React,{useState} from 'react'",
 "import {createRoot} from 'react-dom/client'",
 "import {OrderCreativeCorrection,OrderCreativeCorrectionModal} from './src/features/target/CreativePicker.tsx'",
 "window.writes=[];let choice='creative:1',rev=1;const options=[{id:1,name:'Архивное видео',archived:1},{id:2,name:'Новое видео',archived:0}];",
 "async function apiFetch(url,init={}){if(init.method==='PUT'){const body=JSON.parse(init.body);window.writes.push({url,body});if(body.revision!==rev)return Response.json({ok:false,message:'Источник изменился'},{status:409});choice=body.choice;rev++;return Response.json({ok:true,choice,revision:rev})}return Response.json({ok:true,choice,revision:rev,options:options.filter(o=>!o.archived||choice==='creative:'+o.id),readOnly:false})}",
 "function App(){const [mode,setMode]=useState('manager'),[pending,setPending]=useState(false);return <><button id='admin' onClick={()=>setMode('admin')}>Админ</button>{mode==='manager'&&<OrderCreativeCorrectionModal apiFetch={apiFetch} orderId={7} orderRef='O7' onClose={()=>setMode('closed')} onSaved={()=>setMode('closed')}/>} {mode==='admin'&&<><OrderCreativeCorrection apiFetch={apiFetch} orderId={7} inline onPendingChange={setPending}/><button id='full-save' disabled={pending}>Сохранить изменения</button></>}</>}",
 "createRoot(document.getElementById('root')).render(<App/>);"
].join('\n')
const bundle=await build({stdin:{contents:fixture,sourcefile:'creative-editors.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error'})
for(const file of bundle.outputFiles)if(file.path.endsWith('.js'))fs.writeFileSync(path.join(dir,'bundle.js'),file.contents)
const test=[
 "const pause=n=>new Promise(r=>setTimeout(r,n));const select=()=>document.querySelector('select[aria-label=\"Рекламный источник\"]');const btn=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);const choose=async value=>{const node=select();if(!node)throw Error('Missing creative select');node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));await pause(180)};",
 "(async()=>{try{await pause(500);if(!document.querySelector('dialog[open]')||select()?.value!=='creative:1')throw Error('Manager modal missing current archive');await choose('creative:2');btn('Сохранить крео').click();await pause(250);if(document.querySelector('dialog[open]')||window.writes.length!==1||window.writes[0].body.choice!=='creative:2'||window.writes[0].body.revision!==1)throw Error('Manager correction not saved');",
 "document.querySelector('#admin').click();await pause(250);if(select()?.value!=='creative:2'||document.querySelector('#full-save').disabled)throw Error('Editor did not load latest creative');await choose('unknown');if(!document.querySelector('#full-save').disabled)throw Error('Unsaved source could be lost');btn('Отменить выбор').click();await pause(150);if(select()?.value!=='creative:2'||document.querySelector('#full-save').disabled)throw Error('Cancel did not restore');await choose('organic');btn('Сохранить крео').click();await pause(250);if(window.writes.length!==2||window.writes[1].body.choice!=='organic'||window.writes[1].body.revision!==2||document.querySelector('#full-save').disabled)throw Error('Admin source correction failed');document.body.dataset.pass='yes'}catch(e){document.body.dataset.error=String(e.message)}})();"
].join('\n')
fs.writeFileSync(path.join(dir,'index.html'),'<html lang="ru"><meta charset="utf-8"><div id="root"></div><script src="bundle.js"></script><script>'+test+'</script></html>')
const server=spawn('python3',['-m','http.server','38957','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,700))
let run
try{run=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:38957/'],{encoding:'utf8',timeout:45000,maxBuffer:20*1024*1024})}finally{server.kill();fs.rmSync(dir,{recursive:true,force:true})}
assert.equal(run.status,0,String(run.stderr).slice(-1000))
assert.match(run.stdout,/data-pass="yes"/,run.stdout.match(/data-error="([^"]*)"/)?.[1]||'Creative editor browser failed')
console.log('CREATIVE_EDITORS_MANAGER_MODAL_ADMIN_INLINE_ARCHIVE_CAS_PASS')

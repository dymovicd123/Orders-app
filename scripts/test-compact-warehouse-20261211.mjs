import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import postcss from 'postcss'
import {ordersDarkPalette} from '../build/ordersDarkPalette.ts'

const app=readFileSync('src/App.tsx','utf8')
const inventory=readFileSync('src/features/sections/InventorySection.tsx','utf8')
assert.match(app,/\[mobileNavOpen, setMobileNavOpen\] = useState\(false\)/)
assert.match(app,/\[accountSettingsOpen, setAccountSettingsOpen\] = useState\(false\)/)
assert(app.includes('aria-controls="workspace-account-settings"') && app.includes('hidden={!accountSettingsOpen}'))
assert(!app.includes('desktop-workspace-menu-toggle'))
assert(app.includes('aria-controls="primary-workspace-navigation"'))
assert(app.includes("import './styles/197-compact-workspace.css'"))
assert(inventory.includes('data-cleanup-navigation="true"'))
const dir=mkdtempSync(path.join(tmpdir(),'orders-compact-warehouse-'))
const appStyles=[...app.matchAll(/import '\.\/styles\/([^']+\.css)'/g)].map(m=>"import './src/styles/"+m[1]+"'")
const inventoryStyles=[...inventory.matchAll(/import '\.\.\/\.\.\/styles\/([^']+\.css)'/g)].map(m=>"import './src/styles/"+m[1]+"'")
const fixture=[
 "import React,{useState} from 'react'",
 "import {createRoot} from 'react-dom/client'",
 "import './src/index.css'",
 "import './src/features/theme/theme.css'",
 ...appStyles,
 "import {renderInventoryOverviewPanel} from './src/features/inventory/views/renderInventoryOverviewPanel'",
 ...inventoryStyles,
 "const rows=[{variantId:1,size:'40',color:'МОЛОЧНЫЙ',gender:'ЖЕН',category:'adult',p:5,r:0},{variantId:2,size:'42',color:'МОЛОЧНЫЙ',gender:'ЖЕН',category:'adult',p:3,r:1},{variantId:3,size:'57',color:'ТЕМНО-СИНИЙ',gender:'МУЖ',category:'adult',p:1,r:1},{variantId:4,size:'58',color:'ТЕМНО-СИНИЙ',gender:'МУЖ',category:'adult',p:0,r:0}];",
 "function Fixture(){const [open,setOpen]=useState(false),[account,setAccount]=useState(false),[source,setSource]=useState('warehouse'),[query,setQuery]=useState('');const close=()=>setOpen(false);return <main className='erp-shell' data-sector='inventory'><aside className={'erp-sidebar '+(open?'is-mobile-open':'')}><div className='erp-sidebar-scroll'><div className='erp-brand'><div className='erp-brand-mark'>S</div><div className='erp-brand-title'>Система заказов</div></div><button id='workspace-menu-close' className='mobile-nav-toggle' aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Закрыть':'Разделы'}</button><div className='erp-sidebar-card access-role-card'><div className='access-role-control'><button className='account-settings-toggle' aria-expanded={account} aria-controls='workspace-account-settings' onClick={()=>setAccount(!account)}><span className='account-settings-identity'><strong>administrator</strong><small>Настройки аккаунта</small></span></button><div className='access-role-actions' id='workspace-account-settings' hidden={!account}>{['Тёмная тема','Хранилище','Аккаунты','Интеграции','Сменить пароль','Выйти'].map(x=><button className='secondary compact' key={x}>{x}</button>)}</div></div></div><nav className='erp-primary-nav' id='primary-workspace-navigation'><a href='#inventory' className='erp-primary-nav-button' onClick={close}>Склад</a></nav></div></aside><button className={'mobile-nav-backdrop '+(open?'is-visible':'')} onClick={close}/><div className='erp-main'><header className='erp-topbar'><div className='erp-page-context'><h2 className='erp-page-title'>Склад</h2></div><div className='erp-topbar-actions'><button className='primary'>Обновить</button></div></header><section className='card wide sector-inventory unified-inventory' id='inventory'><div className='inventory-compact-title'><div className='card-label'>Склад</div></div><div className='warehouse-w2-navigation' data-cleanup-navigation='true'><div className='warehouse-w2-primary'>{['Остатки','Товары','Штрихкоды','Операции','Приёмка товаров','Проверка','История','Статистика','Финансы склада'].map((t,i)=><button key={t} className={i===0?'is-active':''}><strong>{t}</strong></button>)}</div><div className='warehouse-w2-secondary'><button className='warehouse-w2-recovery'>Завершить учёт <b>1</b></button><button className='warehouse-w2-recovery'>Нужно уточнить <b>10</b></button></div></div>{renderInventoryOverviewPanel({inventoryPanelStyle:()=>({}),simpleStockSearch:query,setSimpleStockSearch:setQuery,simpleStockSource:source,setSimpleStockSource:setSource,sourceLabel:s=>s==='warehouse'?'Склад':'Бутик',simpleStockAvailabilityFilter:'withStock',simpleStockGroups:[{key:'p',productName:'АБАЙ ТАКИЯ',allRows:rows}],simpleStockStats:{warehouse:1487,warehousePhysical:1503,warehouseReserved:16,boutique:20,boutiquePhysical:24,boutiqueReserved:4},simpleStockOpenProductKey:'p',simpleStockPhysical:r=>r.p,simpleStockReserved:r=>r.r,simpleStockQuantity:r=>r.p-r.r,formatMoney:n=>Number(n).toLocaleString('ru-RU'),openSimpleStockRowsDetail:r=>window.clicked=r[0].variantId,openSimpleStockHistory:r=>window.historyClicked=r.variantId})}</section></div></main>}",
 "createRoot(document.getElementById('root')).render(<Fixture/>)"
].join('\n')
const bundle=await build({stdin:{contents:fixture,sourcefile:'compact-fixture.jsx',resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'browser',format:'iife',outdir:dir,write:false,target:'chrome120',jsx:'automatic',logLevel:'error',loader:{'.svg':'dataurl','.png':'dataurl','.woff2':'dataurl'}})
for(const file of bundle.outputFiles){if(file.path.endsWith('.js'))writeFileSync(path.join(dir,'bundle.js'),file.contents);if(file.path.endsWith('.css'))writeFileSync(path.join(dir,'bundle.css'),(await postcss([ordersDarkPalette()]).process(file.text,{from:path.resolve('src/styles/compact-fixture.css')})).css)}
const checks=`
const wait=n=>new Promise(r=>setTimeout(r,n));
const check=(v,m)=>{if(!v)throw Error(m+' @ '+innerWidth)};
const q=s=>document.querySelector(s), rect=s=>q(s).getBoundingClientRect();
(async()=>{try{
 await wait(180);
 const desktop=innerWidth>=821;
 const side=q('.erp-sidebar'),mobile=q('#workspace-menu-close'),toggle=q('.account-settings-toggle'),settings=q('#workspace-account-settings'),navlist=q('.erp-primary-nav');
 check(desktop ? navlist.getBoundingClientRect().height>0 : !navlist.getBoundingClientRect().height,'desktop navigation visible; mobile initially closed');
 if(desktop) check(parseFloat(getComputedStyle(q('.erp-shell')).paddingLeft)>0,'desktop sidebar retains its width');
 if(!desktop){mobile.click();await wait(100);check(side.classList.contains('is-mobile-open')&&navlist.getBoundingClientRect().height>0,'mobile menu opens')}
 check(settings.hidden&&getComputedStyle(settings).display==='none','account settings initially collapsed');
 const before=navlist.getBoundingClientRect().top;
 toggle.click();await wait(100);
 check(!settings.hidden&&settings.getBoundingClientRect().height>0&&toggle.getAttribute('aria-expanded')==='true','account expands');
 check(navlist.getBoundingClientRect().height>0,'navigation stays accessible');
 check(navlist.getBoundingClientRect().top>before,'only account settings expand');
 toggle.click();await wait(100);check(settings.hidden&&getComputedStyle(settings).display==='none','account collapses');
 if(!desktop){mobile.click();await wait(100);check(!side.classList.contains('is-mobile-open'),'mobile menu closes')}
 const metric=rect('.inventory-calm-summary > div'),variant=rect('.stock-v13-size-card'),nav=rect('.warehouse-w2-primary > button');
 check(metric.height<=90,'compact point summary '+metric.height);
 check(desktop?nav.height<=44:nav.height>=44,'navigation target '+nav.height);
 check(desktop?variant.height<=112&&variant.width<=215:variant.width<=innerWidth,'variant density '+variant.width+'x'+variant.height);
 check(rect('.inventory-calm-summary').right<=innerWidth+1&&rect('.stock-v13-browse').right<=innerWidth+1,'overview fits viewport: summary='+rect('.inventory-calm-summary').right+' browse='+rect('.stock-v13-browse').right+' client='+document.documentElement.clientWidth);
 check(document.documentElement.scrollWidth<=innerWidth+2,'no document horizontal overflow');
 check(q('.stock-v13-size-free b').textContent==='5','stock values retained');
 q('.stock-v13-size-main').click();q('.stock-v13-history').click();check(window.clicked===1&&window.historyClicked===1,'variant detail and history clicks');
 q('.stock-v13-zero-disclosure summary').click();check(q('.stock-v13-zero-disclosure').open,'zero variant disclosure');
 q('.stock-v16-source-switch button:nth-child(2)').click();await wait(100);
 check(q('.inventory-calm-summary > div strong').textContent==='20','source switch retains values');
 document.body.dataset.pass='yes';
}catch(e){document.body.dataset.error=e.message}})();
`
writeFileSync(path.join(dir,'fixture.html'),'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="bundle.css"><body><div id="root"></div><script>if(location.search.includes("dark"))document.documentElement.dataset.ordersTheme="dark"</script><script src="bundle.js"></script><script>'+checks+'</script></body></html>')
const sizes=[1440,1280,1024,768,390,360]
const frames=sizes.flatMap(w=>['light','dark'].map(theme=>'<iframe title="'+w+' '+theme+'" width="'+w+'" height="700" src="fixture.html?'+theme+'"></iframe>')).join('')
writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><body>'+frames+'<script>let timer=setInterval(()=>{const f=[...document.querySelectorAll("iframe")];const result=f.map(x=>({name:x.title,pass:x.contentDocument?.body?.dataset.pass,error:x.contentDocument?.body?.dataset.error}));if(result.every(x=>x.pass||x.error)){clearInterval(timer);document.body.dataset.pass=result.every(x=>x.pass)?"yes":"no";document.body.dataset.error=JSON.stringify(result.filter(x=>x.error))}},200)</script></body>')
const server=spawn('python3',['-m','http.server','38978','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,650))
try{const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=1600,900','--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:38978/'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1500));assert.match(result.stdout,/data-pass="yes"/,result.stdout.slice(-5000))}finally{server.kill();rmSync(dir,{recursive:true,force:true})}
console.log('COMPACT_WAREHOUSE_6_VIEWPORTS_2_THEMES_MENU_AND_STOCK_ACTIONS_PASS')

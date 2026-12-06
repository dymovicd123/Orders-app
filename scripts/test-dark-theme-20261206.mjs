import assert from 'node:assert/strict'
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import postcss from 'postcss'
import {build} from 'esbuild'
import {ordersDarkPalette} from '../build/ordersDarkPalette.ts'
const sample=':root{--surface:#fff;--text:#182235;--white:#fff}.card{background:var(--surface,#fff);color:var(--text,#182235);border:1px solid #dce4ef}.workspace{background:#eef4ff;color:#64748b}.muted{background:#f1f5f9;color:#64748b}.status-ok{background:#dcfce7;color:#166534}.status-bad{background:#fee2e2;color:#991b1b}.primary{background:#2563eb;color:white}.named{background:var(--white,white)}.paper{background:url("a#fff.png")} .sku-barcode-label-preview{background:#fff;color:#111}@media print{.card{background:white;color:black}}'
const transformed=(await postcss([ordersDarkPalette()]).process(sample,{from:path.resolve('src/test-theme.css')})).css
assert(transformed.includes('var(--white,'))
assert(transformed.includes('url("a#fff.png")'))
assert(transformed.includes('@media print{.card{background:white;color:black}}'))
assert(transformed.includes(':root[data-orders-theme="dark"]'))
const assets=path.resolve('dist/client/assets')
const compiled=readdirSync(assets).filter(f=>f.endsWith('.css')).map(f=>readFileSync(path.join(assets,f),'utf8')).join('\n')
assert(compiled.includes('--orders-tone-surface-'),'Dark palette missing from production bundle')
assert(compiled.includes('data-orders-theme'),'Theme selector missing from production bundle')
const dir=mkdtempSync(path.join(tmpdir(),'orders-dark-theme-'))
const entry=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {initializeTheme,ThemeToggle} from './src/features/theme/ThemeToggle'
initializeTheme()
createRoot(document.getElementById('mount')).render(<ThemeToggle/>)
`
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd(),sourcefile:'theme-test.jsx'},bundle:true,write:false,outdir:dir,format:'iife',platform:'browser',jsx:'automatic',logLevel:'error'})
writeFileSync(path.join(dir,'bundle.js'),bundle.outputFiles.find(f=>f.path.endsWith('.js')).text)
const run=`
const wait=n=>new Promise(r=>setTimeout(r,n))
function rgb(v){return v.match(/[\\d.]+/g).slice(0,3).map(Number)}
function luminance(v){return rgb(v).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)}
function contrast(el){const s=getComputedStyle(el),a=luminance(s.color),b=luminance(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)}
const check=(v,m)=>{if(!v)throw Error(m)}
;(async()=>{try{
 await wait(400)
 const btn=document.querySelector('button'),card=document.querySelector('.card')
 check(document.documentElement.dataset.ordersTheme==='light','light default')
 check(getComputedStyle(card).backgroundColor==='rgb(255, 255, 255)','original light surface')
 btn.click();await wait(100)
 check(document.documentElement.dataset.ordersTheme==='dark','dark toggled')
 check(localStorage.getItem('orders-app:theme')==='dark','choice saved')
 check(luminance(getComputedStyle(card).backgroundColor)<.08,'dark surface')
 for(const el of document.querySelectorAll('.workspace,.muted,.card')){const s=getComputedStyle(el),v=rgb(s.backgroundColor);check(Math.max(...v)-Math.min(...v)<=10,'neutral surface '+el.className);check(contrast(el)>=7,'reading contrast '+el.className+': '+contrast(el))}
 const border=rgb(getComputedStyle(card).borderTopColor);check(Math.max(...border)-Math.min(...border)<=10,'neutral border');
 for(const el of document.querySelectorAll('.card,.status-ok,.status-bad,.primary'))check(contrast(el)>=4.5,'contrast '+el.className+': '+contrast(el))
 check(getComputedStyle(document.querySelector('.sku-barcode-label-preview')).backgroundColor==='rgb(255, 255, 255)','barcode paper stays light')
 btn.click();await wait(100)
 check(document.documentElement.dataset.ordersTheme==='light','light restored')
 check(getComputedStyle(card).backgroundColor==='rgb(255, 255, 255)','light surface restored')
 document.body.dataset.pass='yes'
}catch(e){document.body.dataset.pass='no';document.body.dataset.error=e.message}})()
`
writeFileSync(path.join(dir,'index.html'),'<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+transformed+'</style><body><div id="mount"></div><div class="card">Карточка</div><div class="workspace">Рабочая область</div><div class="muted">Комментарий к заказу</div><div class="status-ok">Готово</div><div class="status-bad">Ошибка</div><div class="primary">Сохранить</div><div class="sku-barcode-label-preview">0123456</div><script src="bundle.js"></script><script>'+run+'</script></body></html>')
const server=spawn('python3',['-m','http.server','38968','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'})
await new Promise(r=>setTimeout(r,550))
try{const result=spawnSync(process.env.CHROME_BIN||'/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--window-size=1280,800','--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:38968/'],{encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});assert.equal(result.status,0,result.stderr?.slice(-1000));assert.match(result.stdout,/data-pass="yes"/,result.stdout.match(/data-error="([^"]*)"/)?.[1]||'Browser failed')}finally{server.kill();rmSync(dir,{recursive:true,force:true})}
console.log('ORDERS_DARK_THEME_BUILD_CONTRAST_TOGGLE_PRINT_PASS')

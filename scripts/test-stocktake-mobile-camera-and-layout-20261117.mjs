import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { skuBarcodeForVariantId, variantIdFromSkuBarcode } from '../shared/barcode-sku.ts'
import { encodeCode128B } from '../shared/barcode-code128.ts'
import { RGBLuminanceSource, HybridBinarizer, BinaryBitmap, Code128Reader } from '@zxing/library'

const photographed='OCS1-0001JD-Q4'
assert.equal(variantIdFromSkuBarcode(photographed),Number.parseInt('1JD',36),
  'The photographed OCS1 label checksum must be accepted by canonical SKU parser')
const examples=[photographed,skuBarcodeForVariantId(101),skuBarcodeForVariantId(999999)]
for (const code of examples) {
  const encoded=encodeCode128B(code)
  const scale=4,height=100,width=encoded.width*scale
  const luminance=new Uint8ClampedArray(width*height).fill(255)
  for (const bar of encoded.bars) {
    for (let x=bar.x*scale;x<(bar.x+bar.width)*scale;x++) {
      for (let y=0;y<height;y++) {
        luminance[y*width+x]=0
      }
    }
  }
  const reader=new Code128Reader()
  const image=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance,width,height)))
  assert.equal(reader.decode(image).getText(),code,'Actual ZXing must decode the label we print: '+code)
}
const scanner=readFileSync('src/features/inventory/views/StocktakeBarcodeScanner.tsx','utf8')
const camera=readFileSync('src/features/inventory/views/WarehouseBarcodeCamera.tsx','utf8')
const cameraCss=readFileSync('src/features/inventory/views/stocktakeBarcodeScanner.css','utf8')
const mobileCss=readFileSync('src/styles/196-mobile-warehouse-20261117.css','utf8')
const section=readFileSync('src/features/sections/InventorySection.tsx','utf8')

assert(camera.includes("width: { ideal: 1920 }")&&camera.includes("height: { ideal: 1080 }"),
  'Camera should request HD input to decode dense 1D bars from printed paper and displays')
assert(!camera.includes('decodeFromImageUrl(url)')&&!camera.includes('accept="image/*"'),
  'User-rejected photo import must not return to the stocktake scanner')
assert(scanner.includes("onRead={found=>enqueue(found,'camera')}") &&
  camera.includes('gate.confirmRepeat(visible.code')&&camera.includes("WarehouseCameraTrack"),
  'Decoded live camera frames enter the queued path with deliberate duplicate protection and optional zoom')
assert(camera.includes('gate.detected(found, now, () => processRef.current(found))'))
assert(camera.includes('cameraStopRef.current?.()')&&camera.includes('track.stop()'))
assert(camera.includes('Наведите')&&camera.includes('setCameraFeedback'),
  'Scanner must clearly show camera status')
assert(cameraCss.includes('position:fixed;inset:0')&&cameraCss.includes('object-fit:contain'),
  'On phones scanning must get a full-screen uncropped and closable preview')
assert(mobileCss.includes('.warehouse-w2-primary')&&mobileCss.includes('overflow-x:auto!important')&&
  mobileCss.includes('.stocktake-size-cell>input')&&mobileCss.includes('min-height:48px'),
  'Stocktake navigation and count fields must be touch usable on portrait and landscape phones')
assert(section.includes("import '../../styles/196-mobile-warehouse-20261117.css'"))
assert(section.includes('stocktakeFoundSkuPrintReceipt(stocktakeSession)'),
  'Mobile changes must not alter already tested post-stocktake label choices')
console.log('STOCKTAKE_PHONE_SCAN_PASS: photographed canonical SKU, real ZXing decoded printed Code128, 1080p live camera, no photo import, no automatic writes, touch layout')

// Real browser camera acceptance without any equipment or stock endpoint.
// Canvas.captureStream supplies real live frames; the component still opens a
// MediaStream through its normal getUserMedia + ZXing Browser reader path.
const { build } = await import('esbuild')
const { spawn } = await import('node:child_process')
const { createServer } = await import('node:http')
const { mkdtemp, rm } = await import('node:fs/promises')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')
const entry = String.raw`
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {InventoryUnifiedQuantityWorkspace} from './src/features/inventory/views/InventoryUnifiedQuantityWorkspace'
import {StocktakeBarcodeScanner} from './src/features/inventory/views/StocktakeBarcodeScanner'
import {WarehouseReceivingWorkspace} from './src/features/inventory/views/WarehouseReceivingWorkspace'
import {StockOverviewBarcodeFinder} from './src/features/inventory/views/StockOverviewBarcodeFinder'
import {WarehouseBarcodeCamera} from './src/features/inventory/views/WarehouseBarcodeCamera'
import {StocktakeCameraScanGate} from './src/features/inventory/stocktakeCameraScanGate'
import {skuBarcodeForVariantId} from './shared/barcode-sku'
import {encodeCode128B} from './shared/barcode-code128'

const root=createRoot(document.getElementById('mount'))
const gate=new StocktakeCameraScanGate()
const accepted=[]
const streams=[]
const first=skuBarcodeForVariantId(101), second=skuBarcodeForVariantId(102)
const canvas=document.createElement('canvas')
canvas.width=1280;canvas.height=720
const ctx=canvas.getContext('2d')
let showing=first
function draw(){
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  if(!showing)return
  const label=encodeCode128B(showing),scale=Math.min(6,Math.floor(1100/label.width))
  const left=Math.floor((canvas.width-label.width*scale)/2)
  ctx.fillStyle='black'
  for(const bar of label.bars)ctx.fillRect(left+bar.x*scale,210,bar.width*scale,300)
}
const clock=setInterval(draw,70)
draw()
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(check,message,timeout=10000){
  const end=performance.now()+timeout
  while(performance.now()<end){if(check())return;await sleep(70)}
  throw Error(message)
}
function check(value,message){if(!value)throw Error(message)}
function button(text){return [...document.querySelectorAll('button')].find(el=>el.textContent===text)}
function stop(){root.render(null)}
function typeScan(input,code,key='Enter'){
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
  // A keyboard-wedge scan ends in Enter or Tab; React must see input events.
  flushSync(()=>{set.call(input,code);input.dispatchEvent(new Event('input',{bubbles:true}))})
  flushSync(()=>input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})))
}
const row={variantId:101,productId:1,productName:'ШАПАН',gender:'МУЖ',color:'ХАКИ',size:'48',quantity:20,reservedQuantity:0,material:'СТАНДАРТ',length:'СТАНДАРТ'}
const groups=[{key:'P',productId:1,productName:'ШАПАН',rows:[row,{...row,variantId:102,size:'50'}]}]
let observedQuantity=0,saves=0
const noop=()=>{}
function OperationFixture({mode='writeoff'}){
  const [draft,setDraft]=useState([])
  observedQuantity=draft[0]?.quantity||0
  return React.createElement(InventoryUnifiedQuantityWorkspace,{
    mode,source:'warehouse',targetSource:'boutique',targetQuantity:()=>0,onSwap:noop,
    groups,draft,busy:false,loading:false,error:'',saveError:'',reason:'',isAdmin:true,
    blockedTransferSource:null,onOpenStocktake:noop,newVariantWorkspace:null,
    extraArrival:{rows:0,totalQuantity:0},colorSuggestions:[],sizeSuggestions:[],childAgeSuggestions:[],
    onInlineArrivalVariant:noop,onInlineCorrectionVariant:noop,onMode:noop,onSource:noop,onReason:noop,
    askActionConfirmation:async()=>true,onQuantity:(r,v)=>setDraft(old=>[...old.filter(a=>a.variantId!==r.variantId),...(v===''?[]:[{variantId:r.variantId,quantity:Number(v),touched:true}])]),
    onSave:async()=>{saves++},onClear:()=>setDraft([]),onRefresh:noop
  })
}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})}
async function exerciseQueues(){
  const realFetch=window.fetch
  try{
    let lookups=0,fail=false
    window.fetch=async(url,options)=>{
      check(String(url).startsWith('/api/barcodes/lookup?code=')&&options.method==='GET','Unexpected operation endpoint')
      lookups++
      await sleep(160)
      if(fail){fail=false;throw Error('Simulated network outage')}
      return json({ok:true,active:true,barcodeType:'sku',barcode:first,physicalUnit:false,variantId:101,productName:'ШАПАН'})
    }
    root.render(React.createElement(OperationFixture))
    await until(()=>document.querySelector('.operation-barcode-form input')||document.querySelector('.operation-scan-toggle'),'Operation scanner not mounted')
    if(!document.querySelector('.operation-barcode-form input'))document.querySelector('.operation-scan-toggle').click()
    await until(()=>document.querySelector('.operation-barcode-form input'),'Mobile operation scan panel did not expand')
    let input=document.querySelector('.operation-barcode-form input')
    for(let n=0;n<6;n++){typeScan(input,first,n%2?'Tab':'Enter');check(input.value==='','Accepted capture did not clear')}
    await until(()=>observedQuantity===6,'Rapid shared codes did not reach draft quantity 6')
    check(lookups===0&&saves===0,'A local capture contacted the server')
    fail=true
    for(let i=0;i<64;i++)typeScan(input,first)
    await until(()=>observedQuantity===70,'Offline burst did not reach 70')
    check(lookups===0&&saves===0,'Offline scans must stay local until review')
    typeScan(input,skuBarcodeForVariantId(9999))
    await until(()=>document.querySelector('.stocktake-barcode-error'),'Unknown variant was not reported')
    check(observedQuantity===70,'Unknown variant mutated draft')
    stop()
    await until(()=>!document.querySelector('.operation-barcode-form'),'Operation fixture did not unmount')

    showing=skuBarcodeForVariantId(9999);fail=true
    root.render(React.createElement(OperationFixture))
    await until(()=>button('Камера'),'Camera action missing')
    button('Камера').click()
    await until(()=>document.querySelector('.stocktake-camera-panel [role="alert"]'),'Camera failure hidden')
    check(!observedQuantity,'Unknown camera code affected total')
    showing=first
    await until(()=>observedQuantity===1,'A valid offline camera code must count exactly once')
    await sleep(650)
    check(observedQuantity===1&&lookups===0&&saves===0,'Offline camera frame repeated or wrote stock')
    button('Закрыть').click()
    await until(()=>!document.querySelector('video'),'Camera not released')
    stop()
    await until(()=>!document.querySelector('.operation-barcode-form'),'Camera fixture did not close')

    // Real components, two sizes, no forced focus back to the barcode input.
    window.fetch=async(url,opts)=>{
      check(opts.method==='GET'&&url.startsWith('/api/barcodes/lookup?code='),'Unexpected write')
      const code=new URL(url,location.origin).searchParams.get('code')
      return json({ok:true,active:true,barcodeType:'sku',barcode:code,physicalUnit:false,variantId:code===first?101:102,productName:'ШАПАН'})
    }
    function wedge(target,value,end){
      target.focus()
      for(const key of [...value,end]){
        const keyEvent=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})
        target.dispatchEvent(keyEvent)
        check(keyEvent.defaultPrevented,'HID character leaked into quantity or activated a button: '+key)
      }
    }
    for(const mode of ['writeoff','arrival','transfer','manual_set']){
      root.render(React.createElement(OperationFixture,{mode}))
      await until(()=>document.querySelector('.operation-barcode-form input'),'Scanner must be visible at entry')
      const codeField=document.querySelector('.operation-barcode-form input')
      typeScan(codeField,first)
      await until(()=>button('Отменить +1'),'Counting is not automatic: '+mode)
      const sizes=document.querySelectorAll('.stocktake-size-cell input')
      check(sizes[0].value==='1'&&sizes[1].value==='','First count used stock baseline: '+mode)
      button('Отменить +1').click()
      await until(()=>sizes[0].value==='','Undo must preserve blank, not set zero')
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
      flushSync(()=>{setter.call(sizes[0],'3');sizes[0].dispatchEvent(new Event('input',{bubbles:true}))})
      wedge(sizes[0],second,'Tab')
      await until(()=>sizes[1].value==='1','Second size not counted: '+mode)
      check(sizes[0].value==='3','Lost manual count when scanning the next size')
      check(document.querySelector('.wh-result').innerText.includes('Размер 50')&&document.querySelector('.wh-line').innerText.includes('4 шт.'),'Variant or total missing')
      wedge(sizes[0],first,'Enter')
      await until(()=>sizes[0].value==='4','Scan did not extend manual count')
      button('Отменить +1').click()
      await until(()=>sizes[0].value==='3','Undo must restore handwritten total')
      button('Показать позиции')?.click()
      const step=(size,sign)=>document.querySelector('.count-adjust button[aria-label^="'+sign+'"][aria-label*="Размер '+size+'"]')
      await until(()=>step('50','Минус'),'Missing batch adjustment')
      step('50','Минус').click()
      await until(()=>sizes[1].value===(mode==='manual_set'?'0':''),'Wrong zero handling: '+mode)
      if(mode==='manual_set'){
        button('Снять отметку').click()
        await until(()=>sizes[1].value==='','Clear should leave stock untouched')
      }
      step('48','Плюс').click()
      await until(()=>sizes[0].value==='4','Adjustment must update manual grid')
      check(saves===0,'Scanning, adjustment or undo committed stock')
      stop();await until(()=>!document.querySelector('.operation-barcode-form'),'Operation did not close')
    }

    window.fetch=async()=>json({ok:true,total:0})
    function RevisionFacts(){
      const [facts,change]=useState({'1':'1','2':''})
      return React.createElement(StocktakeBarcodeScanner,{
        sessionId:'REV-BATCH',source:'warehouse',disabled:false,items:[{...row,id:1,status:'counted'},{...row,id:2,size:'50'}],
        facts,correct:(id,v)=>change(old=>({...old,[id]:v})),onScanned:noop
      })
    }
    root.render(React.createElement(RevisionFacts))
    await until(()=>button('Показать позиции'),'Manual revision count missing')
    button('Показать позиции').click()
    await until(()=>document.querySelector('.count-adjust button'),'Revision adjustment missing')
    document.querySelector('.count-adjust button').click()
    await until(()=>button('Снять отметку')&&document.querySelector('.wh-line').innerText.includes('0 шт.'),'Revision zero not retained')
    button('Снять отметку').click()
    await until(()=>!document.querySelector('.count-batch'),'Cleared revision row retained')
    stop()
    await until(()=>!document.querySelector('.stocktake-barcode-form'),'Revision facts still mounted')

    const sent=[];const recorded=new Set();let unblock,reflected=0
    window.fetch=async(url,options)=>{
      check(String(url).startsWith('/api/inventory/stocktakes/REV-BROWSER/scans'),'Unexpected revision endpoint')
      if(options.method==='GET')return json({ok:true,total:recorded.size})
      const req=JSON.parse(options.body);sent.push(req.requestId)
      const duplicate=recorded.has(req.requestId)
      recorded.add(req.requestId)
      if(sent.length===1)return new Promise(resolve=>{unblock=()=>resolve(json({ok:true,duplicate:false,itemId:1,variantId:101,countedQuantity:1}))})
      return json({ok:true,duplicate,itemId:1,variantId:101,productName:'ШАПАН',countedQuantity:recorded.size,scanType:'sku'})
    }
    const mountStocktake=()=>root.render(React.createElement(StocktakeBarcodeScanner,{
      sessionId:'REV-BROWSER',source:'warehouse',disabled:false,onScanned:result=>{reflected=result.countedQuantity}
    }))
    mountStocktake()
    await until(()=>document.querySelector('.stocktake-barcode-form input'),'Revision scanner not mounted')
    input=document.querySelector('.stocktake-barcode-form input')
    typeScan(input,first)
    await until(()=>sent.length===1&&unblock,'First revision scan not sent')
    stop()
    await until(()=>!document.querySelector('.stocktake-barcode-form'),'Revision fixture did not unmount')
    mountStocktake()
    await until(()=>button('Повторить проверку'),'Pending scan not restored after remount')
    await sleep(250)
    check(sent.length===1,'Restored scan automatically replayed without operator approval')
    button('Повторить проверку').click()
    await until(()=>sent.length===2&&reflected===1&&!button('Повторить проверку'),'Recovered scan not reconciled')
    check(sent[0]===sent[1]&&recorded.size===1,'Lost result replay created a duplicate physical count')
    unblock();await sleep(250)
    check(!sessionStorage.getItem('orders:stocktake-scan:v1:REV-BROWSER:warehouse'),'Confirmed scan journal not removed')
    check(recorded.size===1&&sent.length===2&&reflected===1,'Late old response changed restored session')
    stop()
    await until(()=>!document.querySelector('.stocktake-barcode-form'),'Previous revision did not unmount')
    const requests=[];const decisions=[];const fences=new Set();const saved=new Set()
    let recordNext=true,loseResolution=false,observedSnapshot
    window.fetch=async(url,options)=>{
      check(String(url)==='/api/inventory/stocktakes/REV-RESOLVE/scans','Unexpected resolution endpoint')
      if(options.method==='GET')return json({ok:true,total:saved.size})
      const req=JSON.parse(options.body)
      if(req.action==='resolve'){
        decisions.push(req.requestId)
        if(saved.has(req.requestId))return json({ok:true,resolution:'recorded',duplicate:true,sessionActive:true,itemId:1,variantId:101,
          countedQuantity:1,addedItem:{id:1,sessionId:'REV-RESOLVE',variantId:101,countedQuantity:1,status:'recount_required'}})
        fences.add(req.requestId)
        if(loseResolution){loseResolution=false;throw Error('Resolution response lost')}
        return json({ok:true,resolution:'discarded',sessionActive:true})
      }
      requests.push(req.requestId)
      if(recordNext)saved.add(req.requestId)
      throw Error('Scan response lost')
    }
    root.render(React.createElement(StocktakeBarcodeScanner,{
      sessionId:'REV-RESOLVE',source:'warehouse',disabled:false,onScanned:result=>{observedSnapshot=result.addedItem}
    }))
    await until(()=>document.querySelector('.stocktake-barcode-form input'),'Resolution scanner not mounted')
    input=document.querySelector('.stocktake-barcode-form input')
    typeScan(input,first)
    await until(()=>button('Разрешить без повторного скана'),'Unknown scan has no resolution action')
    const recordedId=requests[0]
    check(requests.length===2&&requests[1]===recordedId,'Retry must preserve original recorded request ID')
    button('Разрешить без повторного скана').click()
    await until(()=>button('Проверить и завершить'),'Resolution confirmation missing')
    button('Проверить и завершить').click()
    await until(()=>observedSnapshot?.status==='recount_required'&&!button('Повторить проверку'),'Recorded response did not reconcile actual recount snapshot')
    check(saved.size===1&&requests.length===2&&decisions[0]===recordedId,'Resolution accidentally issued a new count')
    await until(()=>!document.querySelector('.stocktake-barcode-form input').disabled,'Recorded resolution left scanner disabled')
    recordNext=false;loseResolution=true
    typeScan(input,first)
    await until(()=>button('Разрешить без повторного скана'),'Second unknown scan has no resolution action')
    const rejectedId=requests[2]
    button('Разрешить без повторного скана').click()
    await until(()=>button('Проверить и завершить'),'Second confirmation missing')
    button('Проверить и завершить').click()
    await until(()=>fences.has(rejectedId)&&button('Разрешить без повторного скана')&&!button('Разрешить без повторного скана').disabled,'Lost resolution did not preserve retry path')
    check(sessionStorage.getItem('orders:stocktake-scan:v1:REV-RESOLVE:warehouse'),'Pending ID lost before resolution was confirmed')
    button('Разрешить без повторного скана').click()
    await until(()=>button('Проверить и завершить'),'Retry confirmation missing')
    button('Проверить и завершить').click()
    await until(()=>document.body.textContent.includes('не учтён и отменён')&&!button('Повторить проверку'),'Resolution did not release pending scan')
    check(saved.size===1&&requests.length===4&&decisions[1]===rejectedId&&decisions[2]===rejectedId,'Fenced scan repeated with a new identity')
    check(!sessionStorage.getItem('orders:stocktake-scan:v1:REV-RESOLVE:warehouse'),'Confirmed resolution journal not cleared')
    stop()
    await until(()=>!document.querySelector('.stocktake-barcode-form'),'Resolution fixture did not unmount')
    // The manual queue deliberately lacks this barcode. The filtered server
    // response contains orders outside the first page and another tab.
    const requestLog=[]
    let received=0
    const waiting={id:7,operationType:'order_return',status:'completed',externalId:'MANUAL-ONLY',
      items:[{id:71,productName:'ДРУГОЙ ТОВАР',quantity:1,physicalTracking:true,sourceType:'warehouse',currentVariantId:102}]}
    const late={id:80,operationType:'order_return',status:'completed',externalId:'OUTSIDE-FIRST-PAGE',
      items:[{id:801,productName:'ШАПАН',quantity:1,physicalTracking:true,sourceType:'warehouse',currentVariantId:101}]}
    window.fetch=async(url,options)=>{
      const u=new URL(url,location.origin);requestLog.push(u)
      check(options.method==='GET','Barcode receiving attempted a mutation')
      if(u.pathname==='/api/barcodes/lookup')return json({ok:true,active:true,barcodeType:'sku',barcode:first,physicalUnit:false,variantId:101,productName:'ШАПАН'})
      check(u.searchParams.get('pendingVariantId')==='101','Receiving search did not send canonical variant filter')
      if(u.pathname==='/api/returns'){
        const after=Number(u.searchParams.get('pendingAfterId'))
        return json({ok:true,hasMore:after===0,returns:after===0?[late]:[{...late,id:90,externalId:'NEXT-MATCH',items:[{...late.items[0],id:901}]}]})
      }
      if(u.pathname==='/api/exchanges')return json({ok:true,hasMore:false,exchanges:[]})
      throw Error('Unexpected receiving route')
    }
    function ReceivingFixture(){
      const [mode,setMode]=useState('return')
      return React.createElement(WarehouseReceivingWorkspace,{mode,onModeChange:setMode,
        returnInbox:{rows:[waiting],pendingQuantity:76,hasMore:true,busy:false,error:''},
        exchangeInbox:{rows:[],pendingQuantity:0,hasMore:false,busy:false,error:''},
        loadReturns:async()=>{},loadExchanges:async()=>{},receiveItem:async()=>{received++;return true}})
    }
    root.render(React.createElement(ReceivingFixture))
    await until(()=>document.body.textContent.includes('MANUAL-ONLY'),'Manual receiving list not available')
    check(document.querySelector('.warehouse-receiving-barcode-form input').getClientRects().length,'Receiving scan should be visible without another tap')
    const field=document.querySelector('.warehouse-receiving-barcode-form input')
    typeScan(field,first,'Tab')
    await until(()=>document.body.textContent.includes('OUTSIDE-FIRST-PAGE'),'SKU search did not reach server-filtered pending candidate')
    check(!document.body.textContent.includes('MANUAL-ONLY')&&received===0,'Search results polluted the manual list or confirmed receipt')
    button('Найти ещё').click()
    await until(()=>document.body.textContent.includes('NEXT-MATCH'),'Cursor page not loaded')
    check(requestLog.some(u=>u.searchParams.get('pendingAfterId')==='80'),'Second page did not use stable parent cursor')
    button('Показать все').click()
    await until(()=>document.body.textContent.includes('MANUAL-ONLY')&&!document.body.textContent.includes('NEXT-MATCH'),'Clearing search did not restore manual queue')
    check(received===0,'Read-only receiving search performed a physical receipt')
    stop()
    await until(()=>!document.querySelector('.warehouse-receiving'),'Receiving fixture did not unmount')
    // Overview finder does not rely on the cached list or current name search.
    let stockDetails=null,releaseOld,lookedUp=0
    const exactReads=[]
    window.fetch=async(url,options)=>{
      const u=new URL(url,location.origin)
      check(options.method==='GET','Stock search attempted a mutation')
      if(u.pathname==='/api/barcodes/lookup'){
        const code=u.searchParams.get('code');lookedUp++
        return json({ok:true,active:true,barcodeType:'sku',physicalUnit:false,barcode:code,variantId:code===first?101:102,
          productId:1,productName:code===first?'ШАПАН':'ДРУГАЯ МОДЕЛЬ',category:'adult',color:'ХАКИ',size:'48'})
      }
      check(u.pathname==='/api/inventory'&&u.searchParams.get('includeMovements')==='0','Expected exact read-only stock query')
      const variantId=Number(u.searchParams.get('variantId')),source=u.searchParams.get('source')
      exactReads.push([source,variantId])
      if(variantId===101&&source==='warehouse')return new Promise(resolve=>{releaseOld=()=>resolve(json({ok:true,source,count:1,pageInfo:{cursor:0,hasMore:false},items:[{variantId,productId:1,inventorySource:source,quantity:78,reservedQuantity:1,availableQuantity:77}]}))})
      return json({ok:true,source,count:1,pageInfo:{cursor:0,hasMore:false},items:[{variantId,productId:1,inventorySource:source,quantity:12,reservedQuantity:5,availableQuantity:7}]})
    }
    const finder=source=>root.render(React.createElement(StockOverviewBarcodeFinder,{key:source,source,onDetails:result=>{stockDetails=result}}))
    finder('warehouse')
    await until(()=>button('Сканировать штрихкод'),'Overview scanner entry missing')
    button('Сканировать штрихкод').click()
    await until(()=>document.querySelector('.stock-overview-scan-form input'),'Stock code field missing')
    typeScan(document.querySelector('.stock-overview-scan-form input'),first,'Enter')
    await until(()=>releaseOld,'Exact stock query not sent')
    typeScan(document.querySelector('.stock-overview-scan-form input'),second,'Tab')
    await until(()=>document.body.textContent.includes('ДРУГАЯ МОДЕЛЬ'),'New scan did not supersede stale lookup')
    releaseOld();await sleep(200)
    check(!document.body.textContent.includes('ШАПАН')&&lookedUp===2,'Stale delayed response replaced newer search')
    check(exactReads.some(([source,id])=>source==='warehouse'&&id===102),'Exact SKU query not scoped to current point')
    const balance=document.querySelector('.stock-overview-scan-balances')
    check(balance.textContent.includes('12')&&balance.textContent.includes('7'),'Exact queried stock not displayed')
    button('Подробнее о позиции').click()
    check(stockDetails?.variantId===102&&stockDetails?.free===7&&stockDetails?.source==='warehouse','Details must use exact source/variant counts')
    finder('boutique')
    await until(()=>button('Сканировать штрихкод'),'Switching location did not reset finder')
    check(!document.body.textContent.includes('ДРУГАЯ МОДЕЛЬ'),'Previous point result retained on location switch')
    button('Сканировать штрихкод').click()
    await until(()=>document.querySelector('.stock-overview-scan-form input'),'Boutique barcode field not available')
    typeScan(document.querySelector('.stock-overview-scan-form input'),first,'Tab')
    await until(()=>document.body.textContent.includes('ШАПАН')&&document.body.textContent.includes('Бутик'),'Exact boutique lookup not displayed')
    check(exactReads.some(([source,id])=>source==='boutique'&&id===101),'Boutique scan read the wrong point')
    button('Закрыть сканирование').click()
    await until(()=>!document.querySelector('.stock-overview-scan-form'),'Manual view cannot close barcode panel')
    stop()
  }finally{window.fetch=realFetch}
}
let deny=false
const cameraRequests=[],cameraSettingsList=[],cameraApplied=[]
let frontOnly=false
Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:5})
Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{configurable:true,value:async()=>[
  {kind:'videoinput',deviceId:'rear-main',label:'Основная задняя'},
  {kind:'videoinput',deviceId:'front',label:'camera 1, facing front'},
]})
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async constraints=>{
  if(deny)throw new DOMException('Mock permission denied','NotAllowedError')
  const deviceId=constraints.video.deviceId?.exact||'rear-main'
  cameraRequests.push(constraints)
  const stream=canvas.captureStream(15),track=stream.getVideoTracks()[0]
  const settings={deviceId,facingMode:frontOnly?'user':'environment',width:1280,height:720,zoom:1,torch:false,focusMode:'continuous',focusDistance:1}
  cameraSettingsList.push(settings)
  Object.defineProperty(track,'getSettings',{configurable:true,value:()=>({...settings})})
  Object.defineProperty(track,'getConstraints',{configurable:true,value:()=>constraints.video})
  Object.defineProperty(track,'getCapabilities',{configurable:true,value:()=>deviceId==='rear-main'
    ?{zoom:{min:1,max:3,step:.1},torch:true,focusMode:['continuous','single-shot','manual'],focusDistance:{min:0,max:5,step:.1}}
    :{}})
  Object.defineProperty(track,'applyConstraints',{configurable:true,value:async options=>{
    cameraApplied.push({deviceId,options})
    // The mock deliberately ignores the optional single-shot focus if
    // only advanced constraints are used; the exact-mode retry must work.
    for(const advanced of options.advanced||[]){
      for(const key of ['zoom','torch','focusDistance'])
        if(key in advanced)settings[key]=advanced[key]
      if(advanced.focusMode&&advanced.focusMode!=='single-shot')settings.focusMode=advanced.focusMode
    }
    if(options.focusMode?.exact)settings.focusMode=options.focusMode.exact
  }})
  streams.push(stream);return stream
}})
function slide(input,value){
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
  flushSync(()=>{set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))})
}
const mount=continuous=>root.render(React.createElement(WarehouseBarcodeCamera,{
  batch:continuous?React.createElement('div',{},'Позиции'):null,title:'Проверка',
  gate:continuous?gate:undefined,onRead:code=>{accepted.push(code);return true},onClose:stop
}))
;(async()=>{
 try {
  mount(true)
  await until(()=>accepted.length===1,'First live Code128 frame not decoded')
  await until(()=>button('Навести резкость')&&cameraApplied.some(a=>a.options.advanced?.some(c=>c.focusMode==='continuous')),'Initial supported autofocus was not confirmed')
  check(cameraRequests[0].video.facingMode.exact==='environment','Initial rear-facing selection lost')
  check(!document.querySelector('select')&&!document.querySelector('.stocktake-camera-manual').open,'No device list or expanded tuning by default')
  document.querySelector('.stocktake-camera-manual summary').click()
  slide(document.querySelector('input[aria-label="Увеличение камеры"]'),'2')
  await until(()=>cameraSettingsList[0].zoom===2,'Zoom change not accepted')
  button('Фонарик').click()
  await until(()=>cameraSettingsList[0].torch,'Torch change not accepted')
  button('Навести резкость').click()
  await until(()=>cameraApplied.some(a=>a.options.focusMode?.exact==='single-shot'),'Ignored advanced focus did not retry exact mode')
  await until(()=>button('Навести резкость')&&!button('Навести резкость').disabled&&cameraSettingsList[0].focusMode==='continuous','Autofocus not restored')
  check(cameraSettingsList[0].zoom===2&&cameraSettingsList[0].torch,'Focus reset zoom or torch')
  check(cameraApplied.some(a=>a.options.width?.ideal===1920),'Camera controls lost requested resolution')
  slide(document.querySelector('input[aria-label="Ручной фокус"]'),'2.5')
  await until(()=>cameraSettingsList[0].focusMode==='manual'&&cameraSettingsList[0].focusDistance===2.5,'Manual focus not applied')
  button('Навести резкость').click()
  await until(()=>cameraSettingsList[0].focusMode==='continuous'&&!button('Навести резкость')?.disabled,'Return from manual focus failed')
  await sleep(500)
  check(accepted[0]===first&&accepted.length===1,'Stationary label counted twice')
  const panel=document.querySelector('.stocktake-camera-panel')
  check(panel&&panel.getBoundingClientRect().width<=innerWidth+1,'Camera panel overflows mobile viewport')
  showing=null;await sleep(2500);showing=first;await sleep(850)
  check(accepted.length===1,'Blurred label was counted again')
  button('Показать позиции').click()
  await until(()=>document.querySelector('.count-dialog[open]'),'Review dialog missing')
  showing=second;await sleep(850)
  check(accepted.length===1,'Camera counted a label behind the review dialog')
  button('Продолжить сканирование').click()
  await until(()=>accepted.length===2,'Different live label not accepted')
  showing=first;await sleep(850);await until(()=>button('Учесть ещё 1'),'Explicit repeat action not shown')
  check(accepted.length===2,'Alternating two previously seen labels counted twice')
  button('Учесть ещё 1').click()
  await until(()=>accepted.length===3,'Explicit repeat did not accept the current code')
  check(accepted[2]===first,'Repeat accepted the wrong visible code')
  button('Перезапустить камеру').click()
  await until(()=>cameraRequests.length===2&&streams[0]?.getTracks().every(t=>t.readyState==='ended'),'Restart must release the old stream')
  await until(()=>button('Учесть ещё 1'),'Restart did not recognize the previous SKU')
  check(accepted.length===3,'Restart counted the previous item')
  button('Закрыть').click()
  await until(()=>!document.querySelector('video')&&streams[1]?.getTracks().every(t=>t.readyState==='ended'),'Close did not release the stream')
  mount(true)
  await until(()=>cameraRequests.length===3&&button('Учесть ещё 1'),'Reopen lost shared SKU history')
  check(accepted.length===3,'Reopen double counted the same label')
  showing=null
  await until(()=>!button('Учесть ещё 1'),'Old label remained actionable after removal')
  showing=first
  await until(()=>button('Учесть ещё 1'),'Repeated item not detected after temporary loss')
  button('Закрыть').click()
  await until(()=>streams[2]?.getTracks().every(track=>track.readyState==='ended'),'Camera not released on close')
  showing=second;mount(false)
  await until(()=>accepted.length===4,'Single-shot camera did not deliver code')
  await until(()=>streams[3]?.getTracks().every(track=>track.readyState==='ended'),'Single-shot camera did not close')
  check(accepted[3]===second,'Single-shot code mismatch')
  frontOnly=true;mount(false)
  await until(()=>document.body.textContent.includes('Задняя камера недоступна'),'A selfie stream must be rejected')
  check(accepted.length===4&&streams[4].getTracks().every(t=>t.readyState==='ended'),'Selfie stream retained or counted')
  button('Закрыть').click()
  await until(()=>!document.querySelector('video'),'Unable to close front-only error')
  frontOnly=false;deny=true;mount(false)
  await until(()=>document.body.textContent.includes('Разрешите доступ к камере'),'Camera denial did not show manual fallback')
  button('Закрыть').click()
  await until(()=>!document.querySelector('video'),'Camera denial could not be dismissed')
  deny=false
  await exerciseQueues()
  window.__warehouseCameraResult={ok:true}
 } catch(error){window.__warehouseCameraResult={ok:false,message:String(error?.message||error)}}
 finally{clearInterval(clock);stop();streams.forEach(s=>s.getTracks().forEach(t=>t.stop()))}
})()
`
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd(),sourcefile:'warehouse-camera-browser.tsx',loader:'tsx'},
  bundle:true,platform:'browser',jsx:'automatic',format:'iife',write:false,outdir:'camera-fixture'})
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js'))?.text
const css=bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.text||''
assert(script,'Browser bundle must contain camera component')
const server=createServer((request,response)=>{
  if(request.url==='/camera.js'){response.setHeader('Content-Type','text/javascript');response.end(script);return}
  response.setHeader('Content-Type','text/html; charset=utf-8')
  response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="mount"></div><script src="/camera.js"></script>')
})
const profile=await mkdtemp(join(tmpdir(),'warehouse-camera-chrome-'))
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome'
const reservation=createServer()
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve))
const port=reservation.address().port
await new Promise(resolve=>reservation.close(resolve))
const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',
  '--no-first-run','--no-default-browser-check','--disable-background-timer-throttling','--disable-renderer-backgrounding',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--remote-allow-origins=*',
  '--user-data-dir='+profile,'--window-size=390,844','http://127.0.0.1:'+server.address().port],{stdio:['ignore','ignore','pipe']})
let chromeError,chromeExit,chromeLog=''
child.on('error',error=>{chromeError=error})
child.on('exit',code=>{chromeExit=code})
child.stderr.on('data',chunk=>{chromeLog=(chromeLog+chunk).slice(-4000)})
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let socket
try{
  let tab
  for(let i=0;i<200&&!tab;i++){
    if(chromeError)throw chromeError
    if(chromeExit!==undefined)throw Error('Chrome exited: '+chromeExit+' '+chromeLog)
    try {
      const tabs=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)}).then(response=>response.json())
      tab=tabs.find(item=>item.type==='page'&&item.url.includes('127.0.0.1:'+server.address().port))
    }catch{}
    if(!tab)await sleep(150)
  }
  assert(tab,'Camera test browser page unavailable: '+chromeLog)
  socket=new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let id=0
  const pending=new Map()
  socket.addEventListener('message',event=>{
    const result=JSON.parse(event.data)
    const handler=pending.get(result.id)
    if(handler){pending.delete(result.id);handler(result)}
  })
  const send=(method,params)=>new Promise((resolve,reject)=>{const request=++id;const timer=setTimeout(()=>{pending.delete(request);reject(Error('Browser command timed out'))},5000);pending.set(request,result=>{clearTimeout(timer);resolve(result)});socket.send(JSON.stringify({id:request,method,params}))})
  let result
  for(let i=0;i<240&&!result;i++){
    const response=await send('Runtime.evaluate',{expression:'window.__warehouseCameraResult||null',returnByValue:true})
    result=response.result?.result?.value
    if(!result)await sleep(200)
  }
  assert(result?.ok,'Virtual live camera failed: '+(result?.message||'No acceptance result'))
  console.log('WAREHOUSE_VIRTUAL_CAMERA_PASS: actual browser media stream + ZXing, autofocus settings, exact-mode fallback, manual focus, rear-only, restart/reopen, blur, alternating codes, explicit repeat, one-shot closure, permission denial; rapid HID FIFO, retry, restored revision request ID, recorded/absent resolution and lost resolution response; whole receiving queue and exact stock lookup, stale response, location isolation')
}finally{
  socket?.close()
  child.kill()
  server.close()
  await rm(profile,{recursive:true,force:true}).catch(()=>{})
}

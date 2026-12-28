import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pendingReceivingVariantFilter } from '../worker/domains/pending-receiving-variant.ts'
import { loadReceivingBarcodePage, appendReceivingBarcodePage } from '../src/features/inventory/views/warehouseReceivingBarcodeClient.ts'
import { identifyReceivingBarcode, matchingReceivingItems, pendingReturnPhysicalItems, pendingExchangePhysicalItems } from '../src/features/inventory/views/warehouseReceivingModel.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { unitBarcodeFromEntropy } from '../shared/barcode-unit.ts'

const code=skuBarcodeForVariantId(315)
const sku={ok:true,active:true,barcodeType:'sku',physicalUnit:false,barcode:code,variantId:315,
  productName:'ШАПАН',gender:'МУЖ',color:'ХАКИ',material:'СТАНДАРТ',length:'СТАНДАРТ',size:'48'}
const variant=identifyReceivingBarcode(code.toLowerCase(),sku)
assert.equal(variant.variantId,315)
const unit=unitBarcodeFromEntropy(new Uint8Array([9,1,7,2,3,4,5,6]))
const individual={...sku,barcodeType:'unit',barcode:unit,physicalUnit:true,active:false,
  unitId:'unit-315',status:'not_stock',receivingIdentifiable:true}
assert.equal(identifyReceivingBarcode(unit,individual).kind,'unit',
  'Issued item can still identify a pending return even when not counted in current stock')
for(const invalid of [
  {...individual,receivingIdentifiable:false},
  {...individual,status:'revoked'},
  {...individual,status:'on_hand'},
  {...individual,status:'prepared'},
]) assert.throws(()=>identifyReceivingBarcode(unit,invalid))
assert.throws(()=>identifyReceivingBarcode(code,{...sku,barcode:skuBarcodeForVariantId(316)}))
assert.throws(()=>identifyReceivingBarcode(code,{...sku,active:false}))
assert.throws(()=>identifyReceivingBarcode(unit,{...individual,unitId:''}))
const item=(id,variantId,color='ХАКИ')=>({id,productName:'ШАПАН',quantity:1,
  currentVariantId:variantId,physicalTracking:true,physicalReceivedAt:null,sourceType:'warehouse',
  gender:'МУЖ',color,material:'СТАНДАРТ',length:'СТАНДАРТ',size:'48'})
const returns=[
 {id:11,operationType:'order_return',status:'completed',externalId:'ORD-11',items:[item(111,315)]},
 {id:12,operationType:'order_return',status:'completed',externalId:'ORD-12',items:[item(121,315)]},
 {id:13,operationType:'order_return',status:'completed',externalId:'ORD-13',items:[item(131,316)]},
 {id:14,operationType:'order_return',status:'completed',externalId:'ORD-14',items:[item(141,315,'БЕЖЕВЫЙ')]},
 {id:15,operationType:'order_return',status:'completed',externalId:'ORD-15',items:[{...item(151,315),lifecycleVariantId:317}]},
 {id:16,operationType:'order_return',status:'completed',externalId:'ORD-16',items:[{...item(161,null),currentVariantId:null}]},
 {id:17,operationType:'order_return',status:'cancelled',externalId:'ORD-17',items:[item(171,315)]},
 {id:18,operationType:'order_return',status:'completed',externalId:'ORD-18',items:[{...item(181,315),sourceType:'workshop'}]},
 {id:19,operationType:'order_return',status:'completed',externalId:'ORD-19',items:[{...item(191,315),physicalReceivedAt:'2026-11-17T00:00:00Z'}]},
]
const pendingReturns=pendingReturnPhysicalItems(returns)
assert.deepEqual(matchingReceivingItems(pendingReturns,variant).map(x=>x.key),['return:11:111','return:12:121'],
  'Two identical SKUs from different orders must remain separate choices, not automatically accept one')
assert.deepEqual(matchingReceivingItems(pendingReturns,{...variant,variantId:316}).map(x=>x.key),['return:13:131'],
  'Same product name must not select a different variant ID')
assert.deepEqual(matchingReceivingItems(pendingReturns,{...variant,variantId:999}),[],
  'Unrecognized variant IDs never select a pending order')
assert.equal(pendingReturns.find(x=>x.key==='return:16:161')?.currentVariantId,null)
const exchanges=[{id:40,status:'completed',externalId:'ORD-40',oldItems:[
 {...item(401,315),lifecycleVariantId:315},
 {...item(402,315),color:'БЕЖЕВЫЙ'},
 {...item(403,315),physicalReceivedAt:'2026-11-17T00:00:00Z'},
]}, {id:41,status:'completed',externalId:'ORD-41',oldItems:[],
 oldOperationItemId:411,oldPhysicalTracking:true,oldPhysicalReceivedAt:null,
 oldCurrentVariantId:315,oldLifecycleVariantId:315,
 oldProductName:'ШАПАН',oldQuantity:1,oldGender:'МУЖ',oldColor:'ХАКИ',oldMaterial:'СТАНДАРТ',oldLength:'СТАНДАРТ',oldSize:'48',
 oldSourceType:'warehouse'}]
const pendingExchanges=pendingExchangePhysicalItems(exchanges)
assert.deepEqual(matchingReceivingItems(pendingExchanges,variant).map(x=>x.key),['exchange:40:401','exchange:41:411'],
  'Both Set V2 and legacy old-item receipts remain discoverable without mixing orders')
const ui=readFileSync('src/features/inventory/views/WarehouseReceivingWorkspace.tsx','utf8')
const client=readFileSync('src/features/inventory/views/warehouseReceivingBarcodeClient.ts','utf8')
const unitDomain=readFileSync('worker/domains/barcode-unit-preparation.ts','utf8')
const types=readFileSync('src/app/types.ts','utf8')
assert(ui.includes('lookupReceivingBarcode(raw,controller.signal)') &&
  ui.includes("loadReceivingBarcodePage('return',match,0,controller.signal)") &&
  ui.includes("loadReceivingBarcodePage('exchange',match,0,controller.signal)"))
assert(ui.includes('onRead={scanFromCamera}') && ui.includes('void scan(found)'), 'Camera uses the same read-only receiving lookup as manual input')
assert(client.includes("method:'GET'") && client.includes('/api/barcodes/lookup?code='))
assert(!client.includes("method:'POST'") && !ui.includes("fetch("),
  'Scanning is GET-only and cannot bypass canonical idempotent receiving action')
assert(ui.includes('await receiveItem({') && ui.includes('onBarcodePreparationReady: details') &&
  ui.includes('clearBarcodeSearch()') && ui.includes('Показать все'))
assert(ui.includes('Сверьте номер заказа') && ui.includes('Найти ещё') && ui.includes('Поиск не завершён'))
assert(unitDomain.includes("receivingIdentifiable: row.label_state === 'active'") &&
  unitDomain.includes("const active = row.label_state === 'active'"),
  'Receiving identity is additive; existing on-hand eligibility remains unchanged')
assert(types.includes('oldCurrentVariantId?: number | null') &&
  types.includes('currentVariantId?: number | null'))
// Exercise the actual SQL filter, not a simplified reimplementation. Many
// irrelevant older rows precede the matching parent; latest lifecycle wins.
const db=new DatabaseSync(':memory:')
db.exec(`
 CREATE TABLE returns(id INTEGER PRIMARY KEY,status TEXT);
 CREATE TABLE exchanges(id INTEGER PRIMARY KEY,status TEXT);
 CREATE TABLE return_items(id INTEGER PRIMARY KEY,return_id INTEGER,order_item_id INTEGER,physical_tracking INTEGER,physical_received_at TEXT);
 CREATE TABLE exchange_items(id INTEGER PRIMARY KEY,exchange_id INTEGER,order_item_id INTEGER,role TEXT,physical_tracking INTEGER,physical_received_at TEXT);
 CREATE TABLE order_items(id INTEGER PRIMARY KEY,variant_id INTEGER,is_workshop INTEGER,source_type TEXT);
 CREATE TABLE inventory_lifecycle_events(id INTEGER PRIMARY KEY,operation_type TEXT,operation_id INTEGER,operation_item_id INTEGER,variant_id INTEGER);
 INSERT INTO order_items VALUES(1,316,0,'warehouse'),(2,315,0,'warehouse'),(3,NULL,0,'warehouse'),(4,315,1,'workshop');
`)
for(let n=1;n<=75;n++){
 db.prepare("INSERT INTO returns VALUES(?,'completed')").run(n)
 db.prepare("INSERT INTO exchanges VALUES(?,'completed')").run(n)
 db.prepare("INSERT INTO return_items VALUES(?,?,1,1,NULL)").run(n,n)
 db.prepare("INSERT INTO exchange_items VALUES(?,?,1,'old',1,NULL)").run(n,n)
}
for(const kind of ['return','exchange']){
 const t=kind==='return'?'returns':'exchanges',it=kind==='return'?'return_items':'exchange_items'
 for(let n=76;n<=84;n++){
   db.prepare(`INSERT INTO ${t} VALUES(?,?)`).run(n,n===83?'cancelled':'completed')
   const oi=n===77?3:n===82?4:2
   if(kind==='return')db.prepare("INSERT INTO return_items VALUES(?,?,?,?,?)").run(n,n,oi,n===81?0:1,n===80?'received':null)
   else db.prepare("INSERT INTO exchange_items VALUES(?,?,?,?,?,?)").run(n,n,oi,n===84?'new':'old',n===81?0:1,n===80?'received':null)
 }
 const offset=kind==='return'?100:200
 for(const [id,parent,variantId] of [[1,77,316],[2,77,315],[3,78,317]])
   db.prepare("INSERT INTO inventory_lifecycle_events VALUES(?,?,?,?,?)").run(offset+id,kind,parent,parent,variantId)
 const query=(after=0,limit=50)=>{
   const params=new URL('https://local.test/?pendingOnly=1&pendingVariantId=315&pendingAfterId='+after)
   const f=pendingReceivingVariantFilter(kind,params)
   const alias=kind==='return'?'r':'e'
   return db.prepare(`SELECT ${alias}.id FROM ${t} ${alias} WHERE ${alias}.status<>'cancelled' AND ${f.sql} ORDER BY ${alias}.id ASC LIMIT ?`).all(...f.bindings,limit).map(row=>row.id)
 }
 assert.deepEqual(query(),kind==='return'?[76,77,79,84]:[76,77,79],'Server search crosses the first 75 unrelated parents and rejects stale identities, nonphysical/workshop/cancelled/new rows')
 assert.deepEqual(query(0,1),[76])
 db.prepare(`UPDATE ${it} SET physical_received_at='received' WHERE id=76`).run()
 assert.equal(query(76,1)[0],77,'Keyset cursor still finds the next match when a preceding receipt disappears')
 assert.equal(pendingReceivingVariantFilter(kind,new URL('https://local.test/?pendingOnly=1')),null)
 assert.equal(pendingReceivingVariantFilter(kind,new URL('https://local.test/?pendingVariantId=315')).sql,'0=1')
}
db.close()

// Actual client transport uses server cursor and still verifies exact snapshots.
const oldFetch=globalThis.fetch
const requested=[]
try{
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url,'https://local.test')
  assert.equal(options.method,'GET')
  assert.equal(u.searchParams.get('pendingOnly'),'1')
  assert.equal(u.searchParams.get('pendingVariantId'),'315')
  const after=Number(u.searchParams.get('pendingAfterId'))
  requested.push({kind:u.pathname,after})
  let payload
  if(u.pathname==='/api/returns'){
    payload=after===0?{ok:true,hasMore:true,returns:[{...returns[0],id:80},{...returns[3],id:81}]}:
      {ok:true,hasMore:false,returns:[{...returns[1],id:90}]}
  }else payload={ok:true,hasMore:false,exchanges:[exchanges[0]]}
  return new Response(JSON.stringify(payload))
 }
 const first=await loadReceivingBarcodePage('return',variant)
 assert.equal(first.after,81);assert.equal(first.items.length,1,'Mismatched catalog snapshot must still be hidden')
 const more=await loadReceivingBarcodePage('return',variant,first.after)
 const combined=appendReceivingBarcodePage(first,more)
 assert.deepEqual(combined.items.map(x=>x.operationId),[80,90])
 assert.equal(combined.hasMore,false)
 assert.equal((await loadReceivingBarcodePage('exchange',variant)).items.length,1)
 assert.deepEqual(requested,[{kind:'/api/returns',after:0},{kind:'/api/returns',after:81},{kind:'/api/exchanges',after:0}])
}finally{globalThis.fetch=oldFetch}
const returnList=readFileSync('worker/domains/activity.ts','utf8'),exchangeList=readFileSync('worker/domains/order-exchange-list.ts','utf8')
assert(returnList.includes("pendingReceivingVariantFilter('return',url)")&&exchangeList.includes("pendingReceivingVariantFilter('exchange',url)"))
assert(returnList.includes("pendingBarcode ? 'r.id ASC'")&&exchangeList.includes("pendingBarcode ? 'e.id ASC'"))
console.log('RECEIVING_BARCODE_SERVER_PAGE_PASS: whole queue, canonical identity, latest event, keyset removal, read-only transport, manual fallback')
console.log('RECEIVING_BARCODE_MATCH_PASS: SKU/issued label identification, canonical ID/snapshot safety, multiple orders, manual fallback, no scan-side writes')

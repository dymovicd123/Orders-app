import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeCode128B } from '../shared/barcode-code128.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { normalizeWarehouseBarcodeInput, isScannerTestCode, SCANNER_TEST_CODE } from '../shared/barcode-hid.ts'
import { retryStocktakeScan, UnknownStocktakeScanOutcome } from '../src/features/inventory/stocktakeScanTransport.ts'
import { OperationBarcodeQueue } from '../src/features/inventory/operationBarcodeQueue.ts'
import { StocktakeScanJournal, STOCKTAKE_SCAN_LIMIT } from '../src/features/inventory/stocktakeScanJournal.ts'
import { isUnitBarcode, unitBarcodeFromEntropy } from '../shared/barcode-unit.ts'
import { loadStockBarcode } from '../src/features/inventory/views/warehouseStockBarcodeClient.ts'

const token = unitBarcodeFromEntropy(new Uint8Array([0,1,2,3,4,5,6,7]))
assert(isUnitBarcode(token), 'A deterministic individual token must be valid for keyboard simulation')
assert(!isUnitBarcode(token.slice(0,-1) + (token.endsWith('0') ? '1' : '0')),
  'A single-character transcription error must fail the token checksum')
const latin="QWERTYUIOP[]ASDFGHJKL;'ZXCVBNM,.`"
const russian='ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ'
const toRussian = code => Array.from(code, char => {
  const pos=latin.indexOf(char)
  return pos<0?char:russian[pos]
}).join('')
for (const barcode of [token,skuBarcodeForVariantId(12345),skuBarcodeForVariantId(1),skuBarcodeForVariantId(Number.MAX_SAFE_INTEGER)]) {
  assert.equal(normalizeWarehouseBarcodeInput(barcode),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(barcode.toLowerCase()+'\r\n'),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(toRussian(barcode)),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(toRussian(barcode).toLowerCase()),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(']C0'+barcode),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(toRussian(']C0'+barcode)),barcode)
  assert.equal(normalizeWarehouseBarcodeInput(barcode.slice(0,-1)+(barcode.endsWith('0')?'1':'0')),null)
  assert.equal(normalizeWarehouseBarcodeInput(barcode.replace('O','Щ')),null,'mixed alphabets rejected')
  assert.equal(normalizeWarehouseBarcodeInput(barcode+' '+barcode),null,'two scans cannot merge into one')
}
assert(isScannerTestCode(SCANNER_TEST_CODE))
assert(isScannerTestCode(toRussian(']C0'+SCANNER_TEST_CODE)))
assert(!isScannerTestCode(token))
assert.equal(normalizeWarehouseBarcodeInput(SCANNER_TEST_CODE),null,'test marks are never real warehouse codes')
assert.equal(normalizeWarehouseBarcodeInput('1234567890123'),null,'external barcode cannot accidentally count a SKU')
let calls=0
assert.equal(await retryStocktakeScan(async()=>{if(++calls===1)throw new UnknownStocktakeScanOutcome();return 'existing scan'}),'existing scan')
assert.equal(calls,2)
calls=0
await assert.rejects(retryStocktakeScan(async()=>{calls++;throw new Error('inactive SKU')}),/inactive SKU/)
assert.equal(calls,1,'known rejections do not trigger repeat requests')
calls=0
await assert.rejects(retryStocktakeScan(async()=>{calls++;throw new UnknownStocktakeScanOutcome()}),UnknownStocktakeScanOutcome)
assert.equal(calls,2,'unknown response is retried only once automatically')
await assert.rejects(retryStocktakeScan(async()=>{throw new Error('session status changed')},true),UnknownStocktakeScanOutcome)
const sku=skuBarcodeForVariantId(101)
const queue=new OperationBarcodeQueue(3)
assert.equal(queue.add(sku,'input'),'accepted')
const firstEntry=queue.first()
assert.equal(queue.add(sku,'input'),'accepted','Two physical units sharing a SKU must both enter the queue')
assert.equal(queue.add(toRussian(token),'input'),'accepted')
assert.equal(queue.add(sku,'input'),'full')
assert.equal(queue.add('garbage','input'),'invalid')
assert.equal(queue.size,3)
assert(queue.finish(firstEntry))
assert.equal(queue.first().code,sku)
assert(!queue.finish(firstEntry),'A stale completion cannot remove the following scan')
assert(queue.finish(queue.first()))
assert.equal(queue.first().code,token)
const stale=queue.first()
queue.clear()
assert.equal(queue.add(token,'input'),'accepted')
assert(!queue.finish(stale),'An aborted lookup cannot remove a new draft entry')
assert.equal(queue.size,1)
const backing=new Map()
const storage={getItem:key=>backing.get(key)??null,setItem:(key,value)=>backing.set(key,value),removeItem:key=>backing.delete(key)}
const journal=new StocktakeScanJournal(storage,'REV-1','warehouse')
const attempts=[{code:sku,requestId:'00000000-0000-4000-8000-000000000001',origin:'usb'},
  {code:sku,requestId:'00000000-0000-4000-8000-000000000002',origin:'usb'}]
assert(journal.write(attempts,attempts[0].requestId))
const restored=new StocktakeScanJournal(storage,'REV-1','warehouse').read()
assert.equal(restored.warning,false)
assert.deepEqual(restored.attempts.map(a=>a.requestId),attempts.map(a=>a.requestId),'Reload preserves both identical shared codes and original IDs')
assert.equal(restored.attempts[0].previouslyUnknown,true)
assert.equal(restored.attempts[1].previouslyUnknown,false)
assert.equal(new StocktakeScanJournal(storage,'REV-1','boutique').read().attempts.length,0)
assert.equal(new StocktakeScanJournal(storage,'REV-2','warehouse').read().attempts.length,0)
assert(!journal.write(Array(STOCKTAKE_SCAN_LIMIT+1).fill(attempts[0])))
assert(journal.write([]))
assert.equal(journal.read().attempts.length,0)
assert.equal(new StocktakeScanJournal(null,'REV-1','warehouse').read().warning,true)
assert(!new StocktakeScanJournal(null,'REV-1','warehouse').write(attempts))
storage.setItem(journal.key,'malformed')
assert.equal(journal.read().warning,true)
console.log('BARCODE_QUEUE_JOURNAL_PASS: bounded FIFO, shared SKU repeats, stale completions, original IDs, location/session isolation and storage failure')

const encoded = encodeCode128B(token)
assert(encoded.bars.length > token.length * 2, 'Code128 artwork must have enough bars for each character')
assert(encoded.width > 100 && encoded.bars[0].x > 0, 'Printed Code128 needs quiet margins')
assert(encoded.bars.every(b => Number.isInteger(b.x) && Number.isInteger(b.width) && b.width > 0),
  'All printed bars must have valid dimensions')

const labels = readFileSync('src/features/inventory/views/UnitBarcodePreparation.tsx','utf8')
const lookup = readFileSync('src/features/inventory/views/SkuBarcodeLookup.tsx','utf8')
const stocktake = readFileSync('src/features/inventory/views/StocktakeBarcodeScanner.tsx','utf8')
const operations = readFileSync('src/features/inventory/views/InventoryUnifiedQuantityWorkspace.tsx','utf8')
const domain = readFileSync('worker/domains/barcode-unit-preparation.ts','utf8')
assert(labels.includes('Проверить без сканера и принтера') &&
  labels.includes('batch.labels.map(entry =>') &&
  labels.includes('navigator.clipboard.writeText(token)'),
  'Users must be able to copy real prepared tokens for manual HID-like input without a scanner')
assert(labels.includes('renderBatch(windowToPrint') && labels.includes('window.print()'),
  'Users must be able to preview label artwork and save as PDF without a printer')
assert(labels.includes('Не подтверждайте списание, перемещение') &&
  labels.includes('или ревизию реальных вещей только ради теста') &&
  labels.includes('аннулируйте партию после проверки'),
  'Software-only check must not invite fictitious inventory writes')
assert(lookup.includes("onSubmit={event => { event.preventDefault(); void lookup() }}") &&
  lookup.includes("method: 'GET'"), 'Read-only lookup must accept keyboard Enter')
assert(stocktake.includes('onSubmit={event => { event.preventDefault(); submitInput(inputRef.current?.value ?? code) }}') &&
  stocktake.includes("event.key === 'Enter'"),
  'Stocktake scanner must accept keyboard Enter / USB HID suffix')
assert(operations.includes('onSubmit={event=>{event.preventDefault();submitScanInput(scanInputRef.current?.value??scanCode)}}'),
  'Transfer/writeoff scanner must accept keyboard Enter')
assert(domain.includes("purpose='existing_stock'"), 'Prepared tokens are tied to existing stock, not a new receipt')
const check=readFileSync('src/features/inventory/views/BarcodeScannerCheck.tsx','utf8')
assert(!check.includes('fetch(')&&!check.includes('/api/'),'hardware diagnostic never writes physical stock')
assert(stocktake.includes('queueRef.current[0]={...attempt, previouslyUnknown:true}')&&
  stocktake.includes('retryStocktakeScan(send, attempt.previouslyUnknown)'),'unknown request keeps original ID')
// Exact stock lookup must use canonical ID + selected location, read-only,
// and must not turn missing, truncated or conflicting response data into zero stock.
const savedFetch=globalThis.fetch
try{
  let calls=[],failure='',foundCode=sku
  globalThis.fetch=async(url,options)=>{
    const parsed=new URL(url,'https://test.local')
    assert.equal(options.method,'GET')
    calls.push(parsed)
    if(parsed.pathname==='/api/barcodes/lookup'){
      const code=parsed.searchParams.get('code');assert.equal(code,foundCode)
      return Response.json({ok:true,active:failure!=='retired',barcode:code,barcodeType:code===sku?'sku':'unit',
        physicalUnit:code!==sku,productId:7,variantId:101,productName:'ШАПАН',category:'adult',
        source:code!==sku?'warehouse':undefined,verified:code!==sku})
    }
    assert.equal(parsed.pathname,'/api/inventory')
    assert.equal(parsed.searchParams.get('variantId'),'101')
    assert.equal(parsed.searchParams.get('includeMovements'),'0')
    assert.equal(parsed.searchParams.get('source'),'boutique')
    if(failure==='network')throw new Error('Offline')
    if(failure==='invalid-json')return new Response('<html>Gateway error</html>',{status:502})
    const items=failure==='zero'?[]:[{inventorySource:failure==='wrong-source'?'warehouse':'boutique',productId:7,variantId:failure==='wrong-id'?102:101,quantity:-2,reservedQuantity:3,availableQuantity:-5}]
    return Response.json({ok:true,source:'boutique',count:items.length,pageInfo:{cursor:0,hasMore:failure==='partial'},items})
  }
  const signal=new AbortController().signal
  const found=await loadStockBarcode(sku,'boutique',signal)
  assert.equal(found.physical,-2);assert.equal(found.reserved,3);assert.equal(found.free,-5)
  assert.equal(calls.length,2)
  foundCode=token; const unit=await loadStockBarcode(token,'boutique',signal)
  assert.equal(unit.unitSource,'warehouse');assert.equal(unit.source,'boutique')
  failure='zero';const zero=await loadStockBarcode(token,'boutique',signal);assert.equal(zero.free,0)
  for(const f of ['partial','wrong-source','wrong-id','retired']){
    failure=f;await assert.rejects(loadStockBarcode(token,'boutique',signal))
  }
  failure='network';await assert.rejects(loadStockBarcode(token,'boutique',signal),/Нет связи с системой/)
  failure='invalid-json';await assert.rejects(loadStockBarcode(token,'boutique',signal),/Не удалось получить данные/)
  const totalCalls=calls.length
  await assert.rejects(loadStockBarcode(SCANNER_TEST_CODE,'boutique',signal),/не распознан/)
  assert.equal(calls.length,totalCalls,'Invalid codes must not reach the API')
}finally{globalThis.fetch=savedFetch}
console.log('STOCK_OVERVIEW_BARCODE_PASS: exact variant and point, negative and absent stock, retired, malformed, failure, read-only')
console.log('BARCODE_NO_HARDWARE_PASS: deterministic label, token checksum, print artwork, copy, manual Enter, no fake movements')

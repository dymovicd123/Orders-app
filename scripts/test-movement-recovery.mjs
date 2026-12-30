import assert from 'node:assert/strict'
import { serializeMovement, readMovement, hasInput } from '../src/features/inventory/movementBackup.ts'
import { normalizeWarehouseBarcodeInput, printableSku } from '../shared/barcode-hid.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { nextCountedOperationQuantity, nextSharedSkuDraftQuantity } from '../src/features/inventory/operationBarcodeSelection.ts'
const sku=skuBarcodeForVariantId(412)
globalThis.location={hostname:'orders-app-branch2.orders-clothes.workers.dev'}
const code=printableSku(sku)
assert.equal(code.slice(0,5),'OCT1-')
assert.equal(normalizeWarehouseBarcodeInput(code),sku)
assert.equal(normalizeWarehouseBarcodeInput(sku),sku)
globalThis.location={hostname:'orders-app.orders-clothes.workers.dev'}
assert.equal(normalizeWarehouseBarcodeInput(code),null)
assert.equal(printableSku(sku),sku)
delete globalThis.location
for(const mode of ['arrival','manual_set','transfer','writeoff']){
 const base={variantId:'12',productName:'Товар',quantity:mode==='manual_set'?0:6,touched:mode==='manual_set'}
 const draft={source:'warehouse',targetSource:'boutique',movementType:mode,items:[base],comment:''}
 const saved={draft,parked:{},manual:'inventory-manual-abc',transfer:'inventory-transfer-def',sending:true,arrivals:[]}
 const restore=()=>readMovement(serializeMovement(saved),true)
 assert.deepEqual(restore(),saved)
 assert.equal(mode==='manual_set'||mode==='arrival'?nextCountedOperationQuantity(mode,base):nextSharedSkuDraftQuantity(mode,base.quantity),base.quantity+1)
 if(mode==='arrival')assert.equal(readMovement(serializeMovement(saved),false),null)
 draft.targetSource='warehouse'
 assert.equal(restore(),null)
 draft.targetSource='boutique'
 draft.items=[]
 assert(!hasInput(draft))
 assert.equal(serializeMovement(saved),null)
 saved.parked[mode+':boutique']={items:[base],comment:'Бутик'}
 assert.deepEqual(restore(),saved)
 saved.parked={}
 if(mode==='arrival'){
   saved.arrivals=[{id:'a',productName:'Новый',sizes:[{id:'x',size:'48',quantity:2}]}]
   assert.deepEqual(restore(),saved)
 }
}
assert.equal(readMovement('{',true),null)
console.log('MOVEMENT_RECOVERY_PASS')

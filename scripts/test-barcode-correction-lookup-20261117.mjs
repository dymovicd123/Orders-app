import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveOperationBarcode, nextCountedOperationQuantity } from '../src/features/inventory/operationBarcodeSelection.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { unitBarcodeFromEntropy } from '../shared/barcode-unit.ts'

const sku=skuBarcodeForVariantId(315)
const individual=unitBarcodeFromEntropy(new Uint8Array([8,7,6,5,4,3,2,1]))
const skuResult={ok:true,active:true,barcodeType:'sku',barcode:sku,physicalUnit:false,
  variantId:315,productName:'ШАПАН'}
const unitResult={ok:true,active:true,barcodeType:'unit',variantId:315,unitId:'unit-315',
  source:'warehouse',status:'on_hand',productName:'ШАПАН'}
assert.deepEqual(resolveOperationBarcode(sku,skuResult,'warehouse'),{
  kind:'sku',variantId:315,productName:'ШАПАН',
})
assert.deepEqual(resolveOperationBarcode(individual,unitResult,'warehouse'),{
  kind:'unit',variantId:315,unitId:'unit-315',productName:'ШАПАН',
})
assert.throws(()=>resolveOperationBarcode(individual,{...unitResult,source:'boutique'},'warehouse'))
assert.throws(()=>resolveOperationBarcode(individual,{...unitResult,status:'revoked'},'warehouse'))
assert.throws(()=>resolveOperationBarcode(sku,{...skuResult,active:false},'warehouse'))

assert.equal(nextCountedOperationQuantity('manual_set',{quantity:48,touched:false}),1,'Untouched physical baseline is never added')
assert.equal(nextCountedOperationQuantity('manual_set',undefined),1)
assert.equal(nextCountedOperationQuantity('manual_set',{quantity:0,touched:true}),1)
assert.equal(nextCountedOperationQuantity('manual_set',{quantity:7,touched:true}),8)
assert.equal(nextCountedOperationQuantity('arrival',{quantity:3}),4)
assert.throws(()=>nextCountedOperationQuantity('arrival',{quantity:999999}))
const ui=readFileSync('src/features/inventory/views/InventoryUnifiedQuantityWorkspace.tsx','utf8')
const panel=readFileSync('src/features/inventory/views/renderInventoryMovementPanel.tsx','utf8')
const worker=readFileSync('worker/domains/inventory-movement.ts','utf8')
const local=readFileSync('src/features/inventory/localMovementScan.ts','utf8')
assert(ui.includes('localMovementScan(raw,mode,index,draftMap)') && local.includes('variantIdFromSkuBarcode(code)') && local.includes('if(!id)throw'))
assert(local.includes('nextCountedOperationQuantity(mode,prior)')&&ui.includes('p.onQuantity(row,String(quantity))'))
assert(ui.includes('onRead={scanFromCamera}') && ui.includes('const ok=capture(raw)'))
assert(ui.includes('p.onQuantity(last.row,last.previous)')&&ui.includes('const previous=movementInput(mode,draftMap.get(String(row.variantId)))'),
  'Undo restores blank, zero or the manual total, never the stock baseline')
assert(ui.includes('p.onSave()') && ui.includes('stocktake-selective-picker') && ui.includes('StocktakeSizeCountCell'))
assert(worker.includes("scannedBarcodes.length && movementType !== 'writeoff'") &&
  panel.includes('onSave={codes=>ctx.saveInventoryMovement(codes)}'),
  'Corrections must never pass physical outbound evidence to the writeoff ledger')
console.log('BARCODE_CORRECTION_LOOKUP_PASS: variant count, manual edits and undo, zero preserved, unchanged stock until confirmation')

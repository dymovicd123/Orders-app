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
assert(ui.includes("(mode==='transfer'||mode==='writeoff'||mode==='manual_set'||mode==='arrival')"),
  'Stock corrections must retain barcode lookup alongside transfer, writeoff and optional arrival lookup')
assert(ui.includes("const match=resolveOperationBarcode(code,data,source)"),
  'All barcode lookups must verify active variant and physical source')
const locate=ui.slice(ui.indexOf("if (mode==='manual_set') {",ui.indexOf("async function scanOperationUnit(")),
  ui.indexOf("if (scansRef.current.some",ui.indexOf("async function scanOperationUnit(")))
const findOnly=locate.slice(locate.indexOf('// Individual labels'))
assert(findOnly.includes('setMatchedSkuId(match.variantId)') &&
  findOnly.includes("setStage('quantities')") &&
  !findOnly.includes('p.onQuantity(') &&
  !locate.includes('setScannedUnits('),
  'An individual scan may select a correction row but must never increment or create physical-unit evidence')
const skuLocate=ui.slice(ui.indexOf("if (match.kind==='sku')"),ui.indexOf("if (mode==='manual_set') {",ui.indexOf("async function scanOperationUnit(")))
assert(skuLocate.includes("if (mode==='writeoff'||mode==='transfer')") &&
  skuLocate.includes('p.onQuantity(row,String(nextQuantity))'),
  'Only writeoff/transfer may increment a draft on a shared-SKU scan')
assert(skuLocate.includes("if (countScans && (mode==='arrival'||mode==='manual_set'))") && skuLocate.includes('nextCountedOperationQuantity(mode,draftMapRef.current.get'), 'Counting in arrival/correction requires explicit opt-in and uses draft quantity')
assert(locate.includes('correctionUnitsRef.current.has(match.unitId)') && !locate.includes('setScannedUnits('),'Correction individual scans are deduplicated locally, never passed to outbound ledger')
const lookupOnly=skuLocate.slice(skuLocate.indexOf('setMatchedSkuId(match.variantId)'))
assert(lookupOnly.includes('setMatchedSkuId(match.variantId)')&&
  !lookupOnly.includes('p.onQuantity('),
  'Arrival/correction shared SKU must remain lookup-only without any count mutation')
assert(ui.includes("mode==='manual_set'?'Фактический остаток'") &&
  ui.includes("mode==='manual_set' && existingDraft?.touched") &&
  ui.includes("Фактический остаток '+quantity+' шт. внесён в черновик"),
  'Operator must explicitly submit final stock, including zero or a previously touched zero')
assert(ui.includes('onRead={scanFromCamera}') && ui.includes("return queueScan(found,'camera')"), 'Camera must use the same operation lookup as manual input')
assert(ui.includes('p.onQuantity(matchedSkuRow,String(quantity))') &&
  ui.includes('p.onSave(scannedUnits.map(unit=>unit.code))') &&
  ui.includes('stocktake-selective-picker') &&
  ui.includes('StocktakeSizeCountCell'),
  'Original manual selection and explicit final-review save must remain intact')
assert(worker.includes("scannedBarcodes.length && movementType !== 'writeoff'") &&
  panel.includes('onSave={codes=>ctx.saveInventoryMovement(codes)}'),
  'Corrections must never pass physical outbound evidence to the writeoff ledger')
console.log('BARCODE_CORRECTION_LOOKUP_PASS: shared/individual lookup, explicit final count, zero preserved, unchanged stock until confirmation')

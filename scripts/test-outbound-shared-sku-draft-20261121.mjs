import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {skuBarcodeForVariantId} from '../shared/barcode-sku.ts'
import {resolveOperationBarcode,nextSharedSkuDraftQuantity} from
  '../src/features/inventory/operationBarcodeSelection.ts'

const code=skuBarcodeForVariantId(101)
const lookup={ok:true,active:true,barcodeType:'sku',barcode:code,
  physicalUnit:false,variantId:101,productName:'ШАПАН'}
const found=resolveOperationBarcode(code.toLowerCase(),lookup,'warehouse')
assert.equal(found.kind,'sku')
assert.equal(found.variantId,101)
assert.throws(()=>resolveOperationBarcode(code,{...lookup,active:false},'warehouse'),
  /Код не найден/)
assert.throws(()=>resolveOperationBarcode(code,{...lookup,barcode:skuBarcodeForVariantId(102)},'warehouse'),
  /Общий код/)

let drafted=0
drafted=nextSharedSkuDraftQuantity('writeoff',drafted)
assert.equal(drafted,1,'One scanned SKU means exactly one in the draft')
drafted=nextSharedSkuDraftQuantity('writeoff',drafted)
assert.equal(drafted,2,'Second explicit scan of the same SKU adds another draft piece')
drafted=5 // Operator manually corrected the quantity
drafted=nextSharedSkuDraftQuantity('writeoff',drafted)
assert.equal(drafted,6,'Manual changes remain editable, next scan continues from them')
assert.equal(nextSharedSkuDraftQuantity('transfer',0),1)
assert.equal(nextSharedSkuDraftQuantity('transfer',99),100)
assert.equal(nextSharedSkuDraftQuantity('arrival',8),null,
  'Arrival uses nextCountedOperationQuantity')
assert.equal(nextSharedSkuDraftQuantity('manual_set',0),null,
  'Correction uses nextCountedOperationQuantity')
assert.throws(()=>nextSharedSkuDraftQuantity('writeoff',999999),/999999/)
assert.throws(()=>nextSharedSkuDraftQuantity('transfer',-1),/999999/)
assert.throws(()=>nextSharedSkuDraftQuantity('transfer',Number.NaN),/999999/)

const ui=readFileSync('src/features/inventory/views/InventoryUnifiedQuantityWorkspace.tsx','utf8')
const outbound=readFileSync('worker/domains/inventory-outbound-barcode.ts','utf8')
const local=readFileSync('src/features/inventory/localMovementScan.ts','utf8')
assert(local.includes("mode==='transfer'||mode==='writeoff'") && local.includes('nextSharedSkuDraftQuantity(mode,prior?.quantity??0)'))
assert(local.includes('nextCountedOperationQuantity(mode,prior)') && ui.includes('p.onQuantity(row,String(quantity))'))
assert(local.includes('variantIdFromSkuBarcode(code)') && local.includes('if(!id)throw') && !ui.includes('scannedUnits.map'))
const scanFunction=ui.slice(ui.indexOf('function capture('),ui.indexOf('function scanFromCamera('))
assert(ui.includes("setStage('review')")&&ui.includes("names[mode].action")&&
 scanFunction.includes('localMovementScan(raw,mode,index,draftMap)')&&!scanFunction.includes('fetch(')&&!local.includes('fetch(')&&!scanFunction.includes('p.onSave(')&&
 ui.includes('p.onSave()'),
 'Scan must only update draft; review and final confirmation are unchanged')
assert(outbound.includes('prepareOutboundBarcodeStatements')&&
 outbound.includes('row.inventory_source !== fromSource')&&
 outbound.includes("['unverified','on_hand'].includes(row.unit_status)"),
 'Existing worker-side barcode source/identity guards must be retained')
console.log('OUTBOUND_SHARED_SKU_DRAFT_PASS: OCS1 +1 per explicit scan in writeoff/transfer, manually editable, other modes lookup-only, OCU1 unique, no scan-side stock mutations')
